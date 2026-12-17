import type { FigureEntry } from "../../engine/src/core/content-types.js";
import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { figureFrameHtml, figureSizeStyle } from "../../engine/src/core/figure-frame.js";
import type { readWithVisibleRetry } from "./visible-read.js";

export const INLINE_FIGURE_LIMIT = 100_000;

export const deferredFigureHtml = (fig: FigureEntry, cls = "fig-frame", label?: string): string => {
    if (!fig.deferred && fig.markup.length <= INLINE_FIGURE_LIMIT)
        return figureFrameHtml(fig, cls, label);
    if (cls.includes("figpop-frame")) return escapeHtml(fig.title ?? fig.file);
    const url = `/api/figure-preview?file=${encodeURIComponent(fig.file)}${label === undefined ? "" : `&label=${encodeURIComponent(label)}`}`;
    const style = figureSizeStyle(fig);
    const size = style ? ` data-figure-size="${fig.kind}" style="${style}"` : "";
    return `<div class="figure-placeholder" data-figure-preview="${escapeHtml(url)}"${size}><span>${escapeHtml(label || fig.title || fig.file)}</span><span role="status"></span></div>`;
};

/** Load visible figures automatically, including previews inserted by navigation or HMR. */
export function mountFigurePreviews(
    readVisible: typeof readWithVisibleRetry,
    request: (url: string, init?: RequestInit, workspace?: string) => Promise<Response> = fetch,
): void {
    const root = document.querySelector("main") ?? document.body;
    const watched = new Map<HTMLElement, AbortController>();
    const load = async (host: HTMLElement): Promise<void> => {
        const url = host.dataset.figurePreview;
        const status = host.querySelector<HTMLElement>('[role="status"]');
        const controller = watched.get(host);
        if (!url || !status || !controller) return;
        const translate = (key: string) =>
            (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(
                key,
            ) ?? key;
        const workspace = host.closest<HTMLElement>("[data-workspace]")?.dataset.workspace;
        const { signal } = controller;
        host.setAttribute("aria-busy", "true");
        status.textContent = "";
        const content = await readVisible(
            host,
            signal,
            async () => {
                const response = await request(url, { signal }, workspace);
                if (!response.ok) throw new Error(String(response.status));
                const content = document.createElement("div");
                content.innerHTML = await response.text();
                const image = content.firstElementChild;
                if (image instanceof HTMLImageElement) await image.decode();
                return content;
            },
            () => {
                status.textContent = translate("Preview unavailable");
            },
        );
        if (content && !signal.aborted && root.contains(host))
            host.replaceWith(...content.childNodes);
    };
    const visibility = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting || !root.contains(entry.target)) continue;
                visibility.unobserve(entry.target);
                void load(entry.target as HTMLElement);
            }
        },
        // rootMargin stops at a nested scroll container, where the preview scrolls.
        { rootMargin: "200px", scrollMargin: "200px" } as IntersectionObserverInit,
    );
    const watch = () => {
        for (const [host, controller] of watched)
            if (!root.contains(host) || !host.dataset.figurePreview) {
                controller.abort();
                visibility.unobserve(host);
                watched.delete(host);
            }
        for (const host of root.querySelectorAll<HTMLElement>("[data-figure-preview]"))
            if (!watched.has(host)) {
                watched.set(host, new AbortController());
                visibility.observe(host);
            }
    };
    new MutationObserver(watch).observe(root, { childList: true, subtree: true });
    watch();
}
