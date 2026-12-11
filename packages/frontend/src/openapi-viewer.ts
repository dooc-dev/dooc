import type { createApiReference } from "@scalar/api-reference";
import { SCROLLBAR_CSS } from "./scrollbars.js";
import { DARK_C, LIGHT_C } from "./theme-picker.js";

export const OPENAPI_BUTTON = 'class="code-openapi"';
export const OPENAPI_CSS = `
.codeblk .code-openapi { display: inline-grid; place-items: center; flex: none; width: 22px; height: 22px; padding: 2px; border: 0; border-radius: 4px; background: var(--doc-bg); color: var(--doc-fg-2); cursor: pointer; }
.codeblk .code-openapi:is(:hover, :focus-visible, [aria-pressed="true"]) { color: var(--doc-accent); background: var(--doc-panel); }
.codeblk .code-openapi:focus-visible { outline: 1px solid currentColor; }
.codeblk > .openapi-frame { display: block; width: 100%; height: min(70vh, 720px); margin: 0; padding-top: 12px; box-sizing: border-box; border: 0; }
.codeblk > .openapi-frame[hidden], .codeblk.collapsed > .openapi-frame, .codeblk:has(> .openapi-frame:not([hidden])) > pre { display: none; }
.openapi-error { margin: 0; padding: 4px 12px; color: var(--doc-danger); }
`;

type ViewerAsset = { js: string } | { url: string };

/** Serialized into the page so a standalone export can open its bundled viewer offline. */
export function mountOpenApiViewer(asset: ViewerAsset, scrollbars: string): void {
    let pending: Promise<string> | undefined;
    document.addEventListener("click", async (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button.code-openapi")
                : null;
        const block = button?.closest(".codeblk");
        const code = block?.querySelector(":scope > pre > code");
        if (!button || !block || !code) return;
        block.querySelector(".openapi-error")?.remove();
        if (block.classList.contains("collapsed"))
            block.querySelector<HTMLButtonElement>(".codefold")?.click();
        const previous = block.querySelector(":scope > .openapi-frame");
        button.setAttribute("aria-pressed", String(!previous));
        if (previous) {
            previous.remove();
            button.removeAttribute("aria-busy");
            return;
        }
        const frame = document.createElement("iframe");
        frame.className = "openapi-frame";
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
            const theme = getComputedStyle(block).colorScheme;
            const config = {
                content: code.textContent ?? "",
                layout: "classic",
                showSidebar: false,
                urlRouting: false,
                withDefaultFonts: false,
                customCss: scrollbars,
                darkMode:
                    theme === "dark" ||
                    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches),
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
<style>body{margin:0}</style><div id="api"></div>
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
            frame.hidden = false;
        } catch {
            if (!frame.isConnected) return;
            frame.remove();
            button.setAttribute("aria-pressed", "false");
            const status = document.createElement("p");
            status.className = "openapi-error";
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
    });
}

const frameScrollbars = `
:root { ${LIGHT_C} --doc-fg-2:var(--c-fg-muted); }
:root:has(> body.dark-mode) { ${DARK_C} }
${SCROLLBAR_CSS}`;

export const openApiScript = (asset: ViewerAsset): string =>
    `(${mountOpenApiViewer.toString()})(${JSON.stringify(asset).replace(/</g, "\\u003c")},${JSON.stringify(frameScrollbars)});`;
