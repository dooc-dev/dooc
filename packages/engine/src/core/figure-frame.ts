// HTML figures run authored scripts in an opaque-origin iframe and exchange height and theme
// messages with the reader. Script-free SVG frames use their viewBox ratio for sizing.
import type { FigureEntry } from "./content-types.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";

const esc = (s: string): string =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const BASE_STYLE =
    "<style>html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}" +
    'html{color-scheme:light dark}html[data-doc-theme="light"]{color-scheme:light}html[data-doc-theme="dark"]{color-scheme:dark}' +
    'body{font:14px/1.6 system-ui,-apple-system,"Segoe UI","Noto Sans JP",sans-serif}' +
    "body>svg{display:block;width:100%;height:100%}</style>";
// The auto-sized root includes body margins. Body scroll height also covers overflowing content.
const FRAME_SCRIPT =
    '<script>(()=>{const root=document.documentElement;const s=()=>parent.postMessage({docFigureThemeApplied:root.dataset.docTheme,docFigureHeight:Math.ceil(Math.max(document.body.scrollHeight,root.getBoundingClientRect().height))},"*");' +
    'addEventListener("message",e=>{const t=e.data?.docFigureTheme;if(e.source===parent&&(t==="light"||t==="dark")){root.dataset.docTheme=t;s()}});' +
    'addEventListener("keydown",e=>{if(e.key==="Escape"&&!e.defaultPrevented&&!e.isComposing)parent.postMessage("dooc:close-figure","*")});' +
    'document.documentElement.style.height="auto";document.body.style.height="auto";' +
    "const observer=new ResizeObserver(s);observer.observe(document.body);observer.observe(document.documentElement);s();})()</script>";

export type FigureTheme = "auto" | "light" | "dark";

export const figureSrcdoc = (fig: FigureEntry, theme: FigureTheme = "auto"): string =>
    `<!doctype html><html data-doc-theme="${theme}"><head><meta charset="utf-8">${BASE_STYLE}${fig.kind === "html" ? `<style>${SCROLLBAR_CSS}</style>` : ""}</head><body>${fig.markup}${fig.kind === "html" ? FRAME_SCRIPT : ""}</body></html>`;

/**
 * Display width of the svg root (width attribute, or the viewBox width if absent) and its aspect
 * ratio. undefined if they can't be read.
 */
const svgBox = (markup: string): { width: number; w: number; h: number } | undefined => {
    const root = /<svg\b[^>]*>/i.exec(markup)?.[0] ?? "";
    const attr = (n: string): string | undefined =>
        new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
    const vb = attr("viewBox")
        ?.trim()
        .split(/[\s,]+/)
        .map(Number);
    const [w, h] =
        vb && vb.length === 4
            ? [vb[2], vb[3]]
            : [Number.parseFloat(attr("width") ?? ""), Number.parseFloat(attr("height") ?? "")];
    if (!w || !h || !(w > 0) || !(h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) {
        return undefined;
    }
    const px = Number.parseFloat(attr("width") ?? "");
    return {
        width: Number.isFinite(px) && px > 0 && !/%/.test(attr("width") ?? "") ? px : w,
        w,
        h,
    };
};

export const PDF_VIEWPORT = "width:100%;height:640px;max-height:80vh;min-height:320px";

/** Match the displayed frame before the reader has fetched the full preview. */
export const figureSizeStyle = (fig: FigureEntry): string | undefined => {
    if (fig.kind === "pdf") return PDF_VIEWPORT;
    if (fig.kind === "svg") {
        const box = svgBox(fig.markup);
        return box
            ? `width:${box.width}px;aspect-ratio:${box.w} / ${box.h}`
            : "width:100%;height:240px";
    }
    if (fig.kind === "image" && fig.dimensions) {
        const { width, height } = fig.dimensions;
        return `width:${width}px;aspect-ratio:${width} / ${height}`;
    }
    return undefined;
};

/** One figure → an isolated iframe (rasters stay as <img>). */
export const figureFrameHtml = (fig: FigureEntry, cls = "fig-frame", label?: string): string => {
    if (fig.kind === "video" || fig.kind === "pdf")
        return label
            ? fig.markup.replace(/\baria-label="[^"]*"/, () => `aria-label="${esc(label)}"`)
            : fig.markup;
    if (fig.kind === "image") {
        return label === undefined
            ? fig.markup
            : fig.markup.replace(/\balt="[^"]*"/, () => `alt="${esc(label)}"`);
    }
    const style = figureSizeStyle(fig) ?? "width:100%;height:120px";
    return `<iframe class="${cls}" data-doc-figure-frame="${fig.kind}" sandbox="${fig.kind === "html" ? "allow-scripts" : ""}" scrolling="no" loading="lazy" title="${esc(label || fig.title || `Fig.${fig.name}`)}" style="${style}" srcdoc="${esc(figureSrcdoc(fig))}"></iframe>`;
};

/**
 * Synchronize the theme and height of current and newly inserted figures.
 * This function is embedded in standalone pages via toString and must be self-contained.
 */
export function mountFigureFrames(doc: Document): void {
    const SEL = "iframe[data-doc-figure-frame]";
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const watched = new WeakSet<Element>();
    const loaded = new WeakSet<Element>();
    const theme = (element: Element): string => {
        const t =
            element.closest<HTMLElement>("[data-theme]")?.dataset.theme ??
            doc.documentElement.dataset.theme;
        return t === "light" || t === "dark" ? t : media.matches ? "dark" : "light";
    };
    const apply = (f: HTMLIFrameElement): void => {
        if (!watched.has(f)) {
            watched.add(f);
            f.removeAttribute("data-theme-ready");
            f.addEventListener("load", () => {
                loaded.add(f);
                apply(f);
            });
        }
        // Rewriting srcdoc during its initial load can leave the frame without layout.
        if (!loaded.has(f)) return;
        if (f.dataset.docFigureFrame === "html") {
            f.contentWindow?.postMessage({ docFigureTheme: theme(f) }, "*");
            return;
        }
        const src = f.getAttribute("srcdoc") ?? "";
        const next = src.replace(
            /^(<!doctype html><html data-doc-theme=")[a-z]+"/,
            `$1${theme(f)}"`,
        );
        if (next !== src) {
            loaded.delete(f);
            f.removeAttribute("data-theme-ready");
            f.setAttribute("srcdoc", next);
        } else f.setAttribute("data-theme-ready", "true");
    };
    const all = (): void => {
        for (const f of doc.querySelectorAll<HTMLIFrameElement>(SEL)) apply(f);
    };
    new MutationObserver((records) => {
        for (const r of records) {
            if (r.type === "attributes") {
                all();
                return;
            }
            for (const n of r.addedNodes) {
                if (!(n instanceof Element)) continue;
                if (n instanceof HTMLIFrameElement && n.matches(SEL)) apply(n);
                for (const f of n.querySelectorAll<HTMLIFrameElement>(SEL)) apply(f);
            }
        }
    }).observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
        childList: true,
        subtree: true,
    });
    media.addEventListener("change", all);
    window.addEventListener("message", (ev: MessageEvent) => {
        const { docFigureHeight: h, docFigureThemeApplied: applied } = ev.data ?? {};
        if (typeof h !== "number" && !applied) return;
        for (const f of doc.querySelectorAll<HTMLIFrameElement>(
            `${SEL}[data-doc-figure-frame="html"]`,
        )) {
            if (!ev.source || f.contentWindow !== ev.source) continue;
            // The first load can still have the system palette until the frame handles our message.
            if (applied === theme(f)) f.setAttribute("data-theme-ready", "true");
            if (typeof h === "number" && Number.isFinite(h) && h > 0) f.style.height = `${h}px`;
            return;
        }
    });
    all();
}
