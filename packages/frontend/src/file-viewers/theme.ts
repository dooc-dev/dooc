import { CHECKBOX_CSS } from "../form-controls.js";
import { PREVIEW_LOADING_CSS } from "../preview-loading.js";
import { SCROLLBAR_CSS } from "../scrollbars.js";

// The page stylesheet cannot reach scroll containers or native controls inside a shadow root.
export const viewerTheme = `
  :host{color-scheme:inherit;color:var(--doc-fg,inherit);accent-color:var(--doc-accent,auto)}
  option,optgroup{color:var(--doc-fg,CanvasText);background:var(--doc-panel,Canvas)}
  @media (forced-colors:none){
    ::selection{color:var(--doc-fg,CanvasText);background:color-mix(in srgb,var(--doc-accent,LinkText) 25%,var(--doc-bg,Canvas))}
  }
  ${CHECKBOX_CSS}
  input[type=checkbox]{--c-accent:var(--doc-accent,Highlight);--c-fg-muted:var(--doc-fg-2,GrayText)}
  input[type=checkbox]:checked:indeterminate::after{height:0;border-width:2px 0 0;transform:none}
  ${PREVIEW_LOADING_CSS}
  ${SCROLLBAR_CSS}
`;

/** Repaint canvas UI when its own pane changes theme, keeping the viewer mounted. */
export function watchViewerTheme(
    element: HTMLElement,
    signal: AbortSignal,
    update: (dark: boolean) => void,
) {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const refresh = () => {
        const scheme = getComputedStyle(element).colorScheme;
        update(scheme === "dark" || (scheme !== "light" && media.matches));
    };
    const observer = new MutationObserver(refresh);
    let node: Element | null = element;
    while (node) {
        observer.observe(node, {
            attributes: true,
            attributeFilter: ["data-theme", "data-editor-theme", "data-preview-theme", "style"],
        });
        const parent = node.getRootNode();
        node = node.parentElement ?? (parent instanceof ShadowRoot ? parent.host : null);
    }
    media.addEventListener("change", refresh, { signal });
    matchMedia("(forced-colors: active)").addEventListener("change", refresh, { signal });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    refresh();
}
