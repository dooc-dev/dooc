import type { createApiReference } from "@scalar/api-reference";
import { publishedInlineScript, selectInlineView } from "./published-viewer.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";
import { DARK_C, LIGHT_C } from "./theme-picker.js";

export const OPENAPI_BUTTON = 'data-inline-rule="openapi"';
export const INLINE_RULE_CSS = `
.codeblk-head:has(> .inline-source) > .codeblk-lang { display: none; }
.codeblk-head:has(> .inline-source) > .codeblk-filename { flex: 1 1 0; max-width: max-content; }
.codeblk-head > .inline-source { flex-shrink: 0; }
.inline-rule-label { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 12em; height: 22px; padding: 2px 6px; border: 0; border-radius: 4px; background: var(--doc-bg); color: var(--doc-fg-2); cursor: pointer; white-space: nowrap; font: inherit; font-size: 12px; }
.inline-rule-label:is(:hover, :focus-visible, [aria-pressed="true"]) { color: var(--doc-accent); background: var(--doc-panel); }
.inline-rule-label:focus-visible { outline: 1px solid currentColor; }
.inline-rule-icon { width: 15px; height: 15px; background: currentColor; -webkit-mask: var(--inline-rule-icon) center / contain no-repeat; mask: var(--inline-rule-icon) center / contain no-repeat; }
@media (forced-colors: active) { .inline-rule-icon { forced-color-adjust: none; background: ButtonText; } }
.resource-download-tools .inline-rule-label { height: 24px; background: none; }
.inline-rule-label > :is(svg, .inline-rule-icon) { flex: none; }
.inline-rule-label > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.inline-view { min-width: 0; }
.inline-view .subformat-card-meta dt { font-weight: 600; }
.inline-view .subformat-card-meta dd { margin-inline-start: 0; white-space: normal; overflow-wrap: anywhere; }
.codeblk > .inline-view:not(iframe) { max-height: min(70vh, 720px); padding: 12px; overflow: auto; }
.codeblk > .openapi-frame { display: block; width: 100%; height: min(70vh, 720px); margin: 0; padding-top: 12px; box-sizing: border-box; border: 0; }
.inline-view[hidden], .codeblk.collapsed > .inline-view, .codeblk:has(> .inline-view:not([hidden])) > pre, .resource-modal:has(> .inline-view:not([hidden])) > dooc-file-view { display: none; }
@media screen {
  /* Use the available choices to size both views, even while the source is visible. */
  .codeblk[data-json-viewer="map"], .codeblk:has(> .codeblk-head > :is([data-inline-rule="map"], [data-inline-rule="openapi"])) { --inline-height: clamp(360px, 70vh, 720px); }
  .codeblk[data-json-viewer="lottie"], .codeblk:has(> .codeblk-head > [data-inline-rule="lottie"]) { --inline-height: clamp(512px, 70vh, 720px); }
  /* Bound long JSON before the viewer module has registered its buttons. */
  .codeblk[data-json-viewer]:not(:popover-open) > pre { max-height: var(--inline-height); }
  .inline-view > [data-preview-loading="inline"], .inline-view > [data-preview-loading="inline"] > span { height:100%; }
  /* Reserve the lower half of the toolbar outside the scrollable content. */
  .codeblk:not(:popover-open, .collapsed):is(:has(> .codeblk-head > .inline-rule), :has(> .inline-view > [data-preview-loading])) {
    --inline-inset: 16px; padding-top: var(--inline-inset);
  }
  .codeblk:not(:popover-open):is(:has(> .codeblk-head > .inline-rule), :has(> .inline-view > [data-preview-loading])) > :is(pre, .inline-view) {
    box-sizing: border-box; height: calc(var(--inline-height, clamp(160px, 28vh, 264px)) - var(--inline-inset));
    max-height: none; padding-top: 0; overflow: auto;
  }
  .codeblk > .inline-view > :is(dooc-viewer-map, dooc-viewer-lottie) { height: 100%; container: inline-preview / size; }
  /* Keep the main viewer in layout so a different renderer cannot shift the page. */
  .downloadable-resource:not(:popover-open):has(> .resource-download-tools > .inline-rule) {
    display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(160px, auto);
  }
  .downloadable-resource:not(:popover-open) > .resource-download-tools:has(> .inline-rule) {
    position: static; justify-self: end; max-width: 100%; margin-bottom: 4px;
  }
  .downloadable-resource:not(:popover-open) > .inline-view { position: absolute; grid-area: 2 / 1; inset: 0; overflow: auto; }
  .downloadable-resource:has(> .inline-view:not([hidden])) > dooc-file-view { visibility: hidden; }
}
@media print {
  .downloadable-resource:has(> .inline-view:not([hidden])) > dooc-file-view { display: none; }
}
.inline-view-error { margin: 0; padding: 4px 12px; color: var(--doc-danger); }
`;

type ViewerAsset = { js: string } | { url: string };

/** Serialized into the page so a standalone export can open its bundled viewer offline. */
export function mountOpenApiViewer(
    asset: ViewerAsset,
    scrollbars: string,
    select: typeof selectInlineView,
): void {
    let pending: Promise<string> | undefined;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const dark = (element: Element) => {
        const scheme = getComputedStyle(element).colorScheme;
        return scheme === "dark" || (scheme !== "light" && media.matches);
    };
    // The sandboxed frame cannot read its parent pane's palette.
    const syncTheme = () => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe.openapi-frame")) {
            frame.contentWindow?.postMessage({ doocApiDark: dark(frame) }, "*");
        }
    };
    new MutationObserver(syncTheme).observe(document.documentElement, {
        attributeFilter: ["data-theme", "data-editor-theme"],
        subtree: true,
    });
    media.addEventListener("change", syncTheme);
    const toggle = async (event: Event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button[data-inline-rule='openapi']")
                : null;
        const block = button?.closest(".codeblk");
        const code = block?.querySelector(":scope > pre > code");
        if (!button?.parentElement || !block || !code) return;
        const tools = button.parentElement;
        block.querySelector(":scope > .inline-view-error")?.remove();
        if (event.type === "click" && block.classList.contains("collapsed"))
            block.querySelector<HTMLButtonElement>(".codefold")?.click();
        // Installed rules share the block, so opening one view closes any other.
        const previous = block.querySelector(":scope > .inline-view");
        const active = previous?.classList.contains("openapi-frame");
        previous?.remove();
        select(tools, active ? undefined : button);
        if (active) return;
        const frame = document.createElement("iframe");
        frame.className = "inline-view openapi-frame";
        frame.title = "Scalar API Reference";
        frame.setAttribute("sandbox", "allow-scripts");
        frame.referrerPolicy = "no-referrer";
        frame.hidden = true;
        block.append(frame);
        button.setAttribute("aria-busy", "true");
        try {
            if ("url" in asset && !pending) {
                const url =
                    globalThis.__doocClientAssets?.[asset.url] ??
                    (asset.url.startsWith("/assets/")
                        ? (globalThis.__doocClientBase ?? "") + asset.url
                        : asset.url);
                pending = fetch(url)
                    .then((response) => {
                        if (!response.ok) throw new Error(String(response.status));
                        return response.text();
                    })
                    .catch((error) => {
                        pending = undefined;
                        throw error;
                    });
            }
            const js = "js" in asset ? asset.js : await pending;
            if (!frame.isConnected) return;
            if (!js) {
                pending = undefined;
                throw new Error("Empty Scalar bundle");
            }
            const config = {
                content: code.textContent ?? "",
                layout: "classic",
                showSidebar: false,
                urlRouting: false,
                withDefaultFonts: false,
                customCss: scrollbars,
                darkMode: dark(block),
                hideClientButton: true,
                hideTestRequestButton: true,
                showDeveloperTools: "never",
                documentDownloadType: "none",
                agent: { disabled: true },
                telemetry: false,
            } satisfies Parameters<typeof createApiReference>[1];
            const options = JSON.stringify(config).replace(/</g, "\\u003c");
            // Scalar reads storage at startup. Keep its preferences inside this sandboxed frame.
            frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<style>:root{color-scheme:${config.darkMode ? "dark" : "light"};background:var(--c-bg0,Canvas)}body{margin:0}</style><div id="api"></div>
<script>{
    const values = new Map();
    Object.defineProperty(window, "localStorage", {value: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key)
    }});
    let inlinePosition;
    addEventListener("keydown", event => {
        if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing)
            parent.postMessage("dooc:close-figure", "*");
    });
    addEventListener("message", event => {
        if (event.source !== parent) return;
        if (typeof event.data?.doocApiDark === "boolean") {
            document.body.classList.toggle("dark-mode", event.data.doocApiDark);
            document.body.classList.toggle("light-mode", !event.data.doocApiDark);
        }
        if (event.data === "dooc:remember-scroll" && event.ports[0]) {
            inlinePosition = [scrollX, scrollY];
            event.ports[0].postMessage(true);
        }
        if (event.data === "dooc:restore-scroll" && inlinePosition) {
            scrollTo({left:inlinePosition[0], top:inlinePosition[1], behavior:"instant"});
            inlinePosition = undefined;
        }
    });
}</script>
<script>${js.replace(/<\/(script)/gi, "<\\/$1")}\n;Scalar.createApiReference("#api",${options});</script>`;
            frame.addEventListener("load", syncTheme, { once: true });
            frame.hidden = false;
        } catch {
            if (!frame.isConnected) return;
            frame.remove();
            select(tools);
            const status = document.createElement("p");
            status.className = "inline-view-error";
            status.setAttribute("role", "status");
            const key = "Could not load the OpenAPI viewer. Try again.";
            status.dataset.i18n = key;
            status.textContent =
                (
                    window as Window & { __docsTranslate?: (key: string) => string }
                ).__docsTranslate?.(key) ?? key;
            block.append(status);
        } finally {
            if (!block.querySelector(".openapi-frame[hidden]")) button.removeAttribute("aria-busy");
        }
    };
    document.addEventListener("click", toggle);
    document.addEventListener("dooc:inline-default", toggle);
}

const frameScrollbars = `
:root { ${LIGHT_C} --doc-fg-2:var(--c-fg-muted); }
:root:has(> body.dark-mode) { ${DARK_C} }
${SCROLLBAR_CSS}`;

export const openApiScript = (asset: ViewerAsset, published = true): string =>
    `(${mountOpenApiViewer.toString()})(${JSON.stringify(asset).replace(/</g, "\\u003c")},${JSON.stringify(frameScrollbars)},${selectInlineView.toString()});` +
    (published ? publishedInlineScript("openapi") : "");
