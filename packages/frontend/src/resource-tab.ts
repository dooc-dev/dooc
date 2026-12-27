import { mountFigureFrames } from "../../engine/src/core/figure-frame.js";
import { workspaceId } from "../../workspace/src/connection.js";
import { mountFileViewers } from "./file-viewer-host.js";
import { MEDIA_CONTROLS_CSS } from "./media-controls.js";
import { PREVIEW_LOADING_CSS } from "./preview-loading.js";
import { DOC_FROM_C } from "./reader-parts.js";
import { mountDownloadBlock } from "./resource-download.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";
import { mountTables } from "./table-ui.js";
import { DARK_C, LIGHT_C } from "./theme-picker.js";
import { videoScript } from "./video-ui.js";

const tabVideoCss = `
    body .video-player { width:100%; max-width:100vw; font: 13px/1.5 system-ui, sans-serif; }
    body .video-player > video:not(:fullscreen) { max-height:calc(100dvh - 40px); object-fit:contain; }
    .video-controls { padding-inline:8px; }`;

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
    page.documentElement.style.setProperty(
        "--project-accent",
        getComputedStyle(source).getPropertyValue("--project-accent"),
    );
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
        ${tabVideoCss}
        body > article:has(> dooc-file-view > * > :is(img, video, .video-player, iframe, object)) { padding: 0; }
        body > article:has(> dooc-file-view > * > :is(img, video, .video-player)) { display: grid; place-items: center; min-height: 100dvh; }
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
        ${videoScript()}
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

/** Keep the palette and OS preference in a detached tab without copying the full reader. */
export function resourceTabsScript(blockDownloads = false, includeVideo = true): string {
    const css = `
        :root { ${DARK_C} ${DOC_FROM_C} background:var(--doc-bg);color:var(--doc-fg) }
        @media (prefers-color-scheme:light) { :root:not([data-theme=dark]) { ${LIGHT_C} } }
        :root[data-theme=light] { ${LIGHT_C} }
        ${SCROLLBAR_CSS}
        ${PREVIEW_LOADING_CSS}
        ${includeVideo ? MEDIA_CONTROLS_CSS + tabVideoCss : ""}`;
    const startVideo = includeVideo ? `function(){${videoScript()}}` : "undefined";
    return `(${mountResourceTabs.toString()})(document,${JSON.stringify(css)},${startVideo}${blockDownloads ? `, ${mountDownloadBlock.toString()}` : ""});`;
}

/** Serialized into standalone readers. The new browsing context inherits the resource base URL. */
function mountResourceTabs(
    doc: Document,
    themeCss: string,
    startVideo?: () => void,
    blockDownloads?: () => void,
): void {
    // Use the same initializer for the reader and any separate video tabs.
    startVideo?.();
    doc.addEventListener("click", (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button[data-resource-open-tab]")
                : null;
        if (!button) return;
        const id = button.getAttribute("aria-controls");
        const source = id ? doc.getElementById(id) : button.closest(".downloadable-resource");
        const media = source?.querySelector(
            "[data-published-viewer], iframe[data-doc-figure-frame], img, video, object[type='application/pdf']",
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
        const paneTheme = media.closest<HTMLElement>("[data-theme]")?.dataset.theme ?? "auto";
        page.documentElement.dataset.theme = paneTheme;
        page.documentElement.style.setProperty(
            "--project-accent",
            getComputedStyle(media).getPropertyValue("--project-accent"),
        );
        const style = page.createElement("style");
        style.textContent =
            themeCss +
            "body{margin:0;min-height:100dvh;display:grid;place-items:center}img,video{display:block;max-width:100%;max-height:100dvh}iframe,object{display:block;width:100%;height:100dvh;border:0}";
        page.head.append(viewport, style);
        if (media instanceof HTMLElement && media.dataset.publishedViewer) {
            const id = media.dataset.publishedViewer;
            const module = doc.querySelector<HTMLScriptElement>(
                `script[data-viewer-module="${CSS.escape(id)}"]`,
            );
            if (!module) return;
            const script = page.createElement("script");
            script.type = "module";
            if (module.src) script.src = module.src;
            else script.textContent = module.textContent;
            const preview = page.importNode(media, false);
            preview.style.cssText = "display:block;width:100%;max-width:100vw";
            const loading = page.createElement("span");
            loading.dataset.previewLoading = id;
            const message = page.createElement("span");
            message.setAttribute("role", "status");
            message.textContent = "Loading…";
            loading.append(message);
            preview.append(loading);
            page.body.append(preview, script);
        } else if (media instanceof HTMLIFrameElement) {
            const frame = page.createElement("iframe");
            frame.title = media.title;
            frame.sandbox.value = media.sandbox.contains("allow-scripts") ? "allow-scripts" : "";
            frame.referrerPolicy = "no-referrer";
            const figure = new DOMParser().parseFromString(media.srcdoc, "text/html");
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
            video.dataset.doocVideo = "";
            video.playsInline = true;
            video.src = media.currentSrc || media.src;
            page.body.append(video);
            if (startVideo) {
                const script = page.createElement("script");
                script.textContent = `var __name = (f) => f; (${startVideo.toString()})();`;
                page.body.append(script);
            }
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
