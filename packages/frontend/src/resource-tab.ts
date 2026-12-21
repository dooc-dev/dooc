import { mountFigureFrames } from "../../engine/src/core/figure-frame.js";
import { workspaceId } from "../../workspace/src/connection.js";
import { mountFileViewers } from "./file-viewer-host.js";
import { mountDownloadBlock } from "./resource-download.js";
import { mountTables } from "./table-ui.js";

/** A detached preview has its own component registry and keeps the source workspace. */
function openFileTab(source: HTMLElement, file: string) {
    const tab = window.open("", "_blank");
    if (!tab) return;
    tab.opener = null;
    const page = tab.document;
    page.title = file.split("/").pop() ?? file;
    page.documentElement.lang = document.documentElement.lang;
    const theme = source.closest<HTMLElement>("[data-theme]")?.dataset.theme ?? "auto";
    page.documentElement.dataset.theme = theme;
    const workspace =
        source.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
    page.body.dataset.workspace = workspace;
    page.body.dataset.viewerScope =
        source.closest<HTMLElement>("[data-viewer-scope]")?.dataset.viewerScope ?? "";
    page.body.dataset.viewerRecords = document.body.dataset.viewerRecords ?? "";
    page.body.toggleAttribute("data-minimum", !!source.closest("[data-minimum]"));

    const viewport = page.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    const style = page.createElement("style");
    style.textContent = `
        body { display: block; overflow: auto; background: var(--doc-bg); color: var(--doc-fg); }
        body > article { max-width: none; padding: 20px; }
        body > article:has(> dooc-file-view > * > :is(img, video, iframe, object)) { padding: 0; }
        body > article:has(> dooc-file-view > * > :is(img, video)) { display: grid; place-items: center; min-height: 100dvh; }
        body > article > dooc-file-view > * > :is(img, video) { display: block; max-width: 100%; max-height: 100dvh; object-fit: contain; }
        body > article > dooc-file-view > * > :is(iframe, object) { display: block; width: 100% !important; min-height: 100dvh; border: 0; }
        body > article > dooc-file-view > * > object + a, .resource-download-tools, .codeblk-head button { display: none; }
    `;
    page.head.append(
        viewport,
        ...Array.from(document.head.querySelectorAll("style"), (node) => node.cloneNode(true)),
        style,
    );
    const script = page.createElement("script");
    script.textContent = `var __name = (f) => f;
        (${mountFigureFrames.toString()})(document);
        (${mountTables.toString()})(document);
        ${document.body.dataset.download === "block" ? `(${mountDownloadBlock.toString()})();` : ""}`;
    page.head.append(script);

    const lifetime = new AbortController();
    const { signal } = lifetime;
    const stop = () => lifetime.abort();
    tab.addEventListener("pagehide", stop, { signal });
    window.addEventListener("pagehide", stop, { signal });
    document.addEventListener(
        "dooc:workspace-closed",
        (event) => {
            if ((event as CustomEvent<string>).detail === workspace) stop();
        },
        { signal },
    );
    mountFileViewers(page, signal);
    const article = page.createElement("article");
    article.className = "res-page";
    const view = page.createElement("dooc-file-view");
    view.dataset.file = file;
    const origin = source.closest<HTMLElement>("[data-origin]")?.dataset.origin;
    if (origin) view.dataset.origin = origin;
    for (const name of ["data-label", "data-source", "data-inline", "data-record", "data-header"]) {
        const value = source.getAttribute(name);
        if (value !== null) view.setAttribute(name, value);
    }
    if (source.dataset.label) article.ariaLabel = source.dataset.label;
    article.append(view);
    page.body.append(article);
}

export function mountLiveResourceTabs(): void {
    document.addEventListener("click", (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button[data-resource-open-tab]")
                : null;
        if (!button) return;
        const id = button.getAttribute("aria-controls");
        const source = id
            ? document.getElementById(id)
            : button.closest(".downloadable-resource, .subformat-card");
        const view =
            source?.querySelector<HTMLElement>("dooc-file-view") ??
            source?.closest<HTMLElement>("dooc-file-view");
        if (view?.dataset.viewerFile) openFileTab(view, view.dataset.viewerFile);
    });
}

/** Also embedded in standalone readers. The new browsing context inherits the resource base URL. */
export function mountResourceTabs(doc: Document, blockDownloads?: () => void): void {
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
        page.title = button.dataset.resourceOpenTab?.split("/").pop() ?? doc.title;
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
            frame.title = media.title;
            frame.sandbox.value = media.sandbox.contains("allow-scripts") ? "allow-scripts" : "";
            frame.referrerPolicy = "no-referrer";
            const figure = new DOMParser().parseFromString(media.srcdoc, "text/html");
            const paneTheme = media.closest<HTMLElement>("[data-theme]")?.dataset.theme;
            figure.documentElement.dataset.docTheme =
                paneTheme === "dark" || paneTheme === "light"
                    ? paneTheme
                    : matchMedia("(prefers-color-scheme: dark)").matches
                      ? "dark"
                      : "light";
            figure.documentElement.style.overflow = "auto";
            figure.body.style.overflow = "visible";
            frame.srcdoc = `<!doctype html>${figure.documentElement.outerHTML}`;
            page.body.append(frame);
        } else if (media instanceof HTMLImageElement) {
            const image = page.createElement("img");
            image.alt = media.alt;
            image.src = media.currentSrc || media.src;
            page.body.append(image);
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
