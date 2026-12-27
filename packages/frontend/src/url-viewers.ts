import type { FileViewerElement } from "../../../plugins/src/index.js";
import { domainViewer, type viewerRegistry, viewerTag } from "./file-viewer-registry.js";

/** One domain has one viewer. Service plugins skip a host while `data-url-viewer` is present. */
export const mountUrlViewers = (
    registry: ReturnType<typeof viewerRegistry>,
    scopeOf: (element: Element) => string,
) => {
    const state = new WeakMap<HTMLElement, string>();
    const labels = new WeakMap<HTMLElement, string>();
    const link = (host: HTMLElement, url: string) => {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.textContent = labels.get(host) || url;
        return anchor;
    };
    const update = async (host: HTMLElement) => {
        const source = host.dataset.embedUrl ?? "";
        let url: URL;
        try {
            url = new URL(source);
        } catch {
            return;
        }
        const viewer =
            url.protocol === "https:" && !url.port
                ? domainViewer(scopeOf(host), url.hostname)
                : undefined;
        const key = viewer ? JSON.stringify([source, viewer.name, viewer.release.hash]) : "";
        if ((state.get(host) ?? "") === key) return;
        const claimed = host.hasAttribute("data-url-viewer");
        state.set(host, key);
        if (!viewer) {
            host.removeAttribute("data-url-viewer");
            if (claimed) host.replaceChildren(link(host, source));
            return;
        }
        if (!claimed) labels.set(host, host.querySelector("a[href]")?.textContent ?? "");
        host.dataset.urlViewer = viewer.name;
        try {
            const tag = await viewerTag(registry, viewer, false);
            if (state.get(host) !== key || !host.isConnected) return;
            const element = document.createElement(tag) as FileViewerElement;
            element.url = url;
            host.removeAttribute("title");
            host.replaceChildren(element);
        } catch (error) {
            if (state.get(host) !== key) return;
            host.replaceChildren(link(host, source));
            host.title = error instanceof Error ? error.message : String(error);
        }
    };
    const refresh = () => {
        for (const host of document.querySelectorAll<HTMLElement>("main [data-embed-url]"))
            void update(host);
    };
    new MutationObserver(refresh).observe(document.querySelector("main") ?? document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-embed-url"],
    });
    document.addEventListener("dooc:file-viewers", refresh);
    document.addEventListener("dooc:workspace-changed", refresh);
};
