import { watchWorkspaceFile } from "../../workspace/src/client.js";
import { workspaceFetch, workspaceId } from "../../workspace/src/connection.js";
import { mountDownloadBlock } from "./resource-download.js";

type WatchImageTab = (
    tab: Window,
    file: string,
    media: HTMLImageElement | HTMLIFrameElement,
    show: (source: string) => void,
) => void;

const watchImageTab: WatchImageTab = (tab, file, media, show) => {
    // Keep following the original file even if the pane navigates or changes workspace.
    const id = media.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
    const raster = media instanceof HTMLImageElement;
    const url = `/api/figure-preview?file=${encodeURIComponent(file)}`;
    const lifetime = new AbortController();
    let pending: AbortController | undefined;
    const refresh = async () => {
        pending?.abort();
        pending = new AbortController();
        const { signal } = pending;
        try {
            const response = await workspaceFetch(url, { signal }, id);
            if (!response.ok || signal.aborted) return;
            const content = document.createElement("div");
            content.innerHTML = await response.text();
            const next = content.firstElementChild;
            if (raster && next instanceof HTMLImageElement) {
                await next.decode();
                if (!signal.aborted) show(next.src);
            } else if (
                !raster &&
                next instanceof HTMLIFrameElement &&
                next.dataset.docFigureFrame === "svg" &&
                !signal.aborted
            ) {
                show(next.srcdoc);
            }
        } catch {
            // Keep the last good image if a save is interrupted or superseded.
        }
    };
    const stop = () => {
        lifetime.abort();
        pending?.abort();
    };
    const { signal } = lifetime;
    watchWorkspaceFile(id, file, refresh, signal);
    tab.addEventListener("pagehide", stop, { signal });
    window.addEventListener("pagehide", stop, { signal });
    document.addEventListener(
        "dooc:workspace-closed",
        (event) => {
            if ((event as CustomEvent<string>).detail === id) stop();
        },
        { signal },
    );
};

export function mountLiveResourceTabs(): void {
    mountResourceTabs(
        document,
        document.body.dataset.download === "block" ? mountDownloadBlock : undefined,
        watchImageTab,
    );
}

/** Also embedded in standalone readers. The new browsing context inherits the resource base URL. */
export function mountResourceTabs(
    doc: Document,
    blockDownloads?: () => void,
    watchImage?: WatchImageTab,
): void {
    doc.addEventListener("click", (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button[data-resource-open-tab]")
                : null;
        if (!button) return;
        const id = button.getAttribute("aria-controls");
        const source = id ? doc.getElementById(id) : button.closest(".downloadable-resource");
        const media = source?.querySelector(
            "iframe[data-doc-figure-frame], img, video, object[type='application/pdf']",
        );
        if (!media) return;
        const tab = window.open("", "_blank");
        if (!tab) return;
        tab.opener = null;
        const page = tab.document;
        const file = button.dataset.resourceOpenTab;
        page.title = file?.split("/").pop() ?? doc.title;
        page.documentElement.lang = doc.documentElement.lang;
        const viewport = page.createElement("meta");
        viewport.name = "viewport";
        viewport.content = "width=device-width, initial-scale=1";
        const theme = getComputedStyle(media);
        page.documentElement.style.colorScheme = theme.colorScheme;
        page.documentElement.style.background = theme.getPropertyValue("--doc-bg");
        const style = page.createElement("style");
        style.textContent =
            "body{margin:0;min-height:100dvh;display:grid;place-items:center}img,video{display:block;max-width:100%;max-height:100dvh}iframe,object{display:block;width:100%;height:100dvh;border:0}";
        page.head.append(viewport, style);
        if (media instanceof HTMLIFrameElement) {
            const frame = page.createElement("iframe");
            const svg = media.dataset.docFigureFrame === "svg";
            frame.title = media.title;
            frame.sandbox.value = media.sandbox.contains("allow-scripts") ? "allow-scripts" : "";
            frame.referrerPolicy = "no-referrer";
            const paneTheme = media.closest<HTMLElement>("[data-theme]")?.dataset.theme;
            const docTheme =
                paneTheme === "dark" || paneTheme === "light"
                    ? paneTheme
                    : matchMedia("(prefers-color-scheme: dark)").matches
                      ? "dark"
                      : "light";
            const show = (source: string) => {
                const figure = new DOMParser().parseFromString(source, "text/html");
                if (svg && !figure.querySelector("svg")) return;
                figure.documentElement.dataset.docTheme = docTheme;
                figure.documentElement.style.overflow = "auto";
                figure.body.style.overflow = "visible";
                const next = `<!doctype html>${figure.documentElement.outerHTML}`;
                if (frame.srcdoc !== next) frame.srcdoc = next;
            };
            show(media.srcdoc);
            page.body.append(frame);
            if (file && svg) watchImage?.(tab, file, media, show);
        } else if (media instanceof HTMLImageElement) {
            const image = page.createElement("img");
            image.alt = media.alt;
            image.src = media.currentSrc || media.src;
            page.body.append(image);
            if (file)
                watchImage?.(tab, file, media, (src) => {
                    if (image.src !== src) image.src = src;
                });
        } else if (media instanceof HTMLVideoElement) {
            const video = page.createElement("video");
            video.controls = true;
            video.playsInline = true;
            video.src = media.currentSrc || media.src;
            page.body.append(video);
        } else if (media instanceof HTMLObjectElement) {
            const pdf = page.createElement("object");
            pdf.type = "application/pdf";
            pdf.data = media.data;
            pdf.ariaLabel = media.ariaLabel;
            page.body.append(pdf);
        }
        if (blockDownloads) {
            const script = page.createElement("script");
            script.textContent = `var __name = (f) => f; (${blockDownloads.toString()})();`;
            page.body.append(script);
        }
    });
}
