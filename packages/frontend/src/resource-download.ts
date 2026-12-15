import type { ProjectFont } from "../../engine/src/compiler/fonts.js";

// shortcut: browser-owned PDF and remote frame controls need host policy for stronger restrictions.
export function mountDownloadBlock(): void {
    const style = document.createElement("style");
    style.textContent =
        'html { -webkit-touch-callout: none; } a[download], a[data-resource-download], a[href^="data:"], a[href^="blob:"] { display: none !important; } @media print { body { display: none !important; } }';
    document.head.append(style);
    const stopDownload = (event: MouseEvent): void => {
        if (
            !(event.target instanceof Element) ||
            !event.target.closest(
                'a[download], a[data-resource-download], a[href^="data:"], a[href^="blob:"]',
            )
        )
            return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    document.addEventListener("click", stopDownload, true);
    document.addEventListener("auxclick", stopDownload, true);
    document.addEventListener(
        "keydown",
        (event) => {
            if ((event.ctrlKey || event.metaKey) && ["s", "p"].includes(event.key.toLowerCase())) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        },
        true,
    );
    document.addEventListener("contextmenu", (event) => event.preventDefault(), true);
    document.addEventListener(
        "dragstart",
        (event) => {
            if (
                event.target instanceof Element &&
                event.target.closest("img, video, audio, object, a[download]")
            )
                event.preventDefault();
        },
        true,
    );
    const restrictMedia = (): void => {
        for (const media of document.querySelectorAll("video, audio")) {
            const controls = new Set(
                (media.getAttribute("controlslist") ?? "").split(/\s+/).filter(Boolean),
            );
            controls.add("nodownload");
            media.setAttribute("controlslist", [...controls].join(" "));
        }
        for (const pdf of document.querySelectorAll<HTMLObjectElement>(
            'object[type="application/pdf"]',
        )) {
            if (!/[#&]toolbar=0(?:&|$)/.test(pdf.data))
                pdf.data += `${pdf.data.includes("#") ? "&" : "#"}toolbar=0`;
        }
        for (const frame of document.querySelectorAll("iframe")) {
            if (!frame.hasAttribute("sandbox")) frame.setAttribute("sandbox", "allow-scripts");
            frame.sandbox.remove("allow-downloads");
            if (!frame.srcdoc) continue;
            if (!frame.sandbox.contains("allow-scripts")) {
                // Script-free SVG frames cannot intercept their own context menu.
                frame.style.pointerEvents = "none";
            } else if (!frame.srcdoc.includes("<script data-dooc-download-block>")) {
                const script =
                    `var __name = (f) => f; (${mountDownloadBlock.toString()})();`.replace(
                        /<\/(script)/gi,
                        "<\\/$1",
                    );
                frame.srcdoc += `<script data-dooc-download-block>${script}</script>`;
            }
        }
    };
    new MutationObserver(restrictMedia).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["srcdoc"],
    });
    restrictMedia();
}

/** Apply the originating pane's reading appearance to a standalone document. */
export const prepareDocumentHtml = async (
    trigger: HTMLElement,
    saved: Document,
    fonts: readonly ProjectFont[],
    currentArticle?: HTMLElement | null,
): Promise<Blob> => {
    const shared = document.getElementById("reader-style") as
        | HTMLStyleElement
        | HTMLLinkElement
        | null;
    const roots: ParentNode[] = [
        saved,
        ...[...saved.querySelectorAll<HTMLTemplateElement>("template[data-route]")].map(
            (template) => template.content,
        ),
    ];
    const unfinishedDiagrams = '[data-mermaid="pending"], [data-mermaid="rendering"]';
    const finishDiagrams = async () => {
        const diagrams = roots.flatMap((root) => [
            ...root.querySelectorAll<HTMLElement>(unfinishedDiagrams),
        ]);
        if (!diagrams.length) return;
        const host = window as Window & {
            __doocClientBase?: string;
            docsSchemaGraph?: {
                renderMermaid(root: HTMLElement, diagram: HTMLElement): Promise<void> | undefined;
            };
        };
        if (!host.docsSchemaGraph) {
            const graph = document.querySelector<HTMLScriptElement>(
                'script[type="module"][src$="/schema-graph-global.js"]',
            );
            if (graph || !shared)
                await import(
                    graph?.src ??
                        globalThis.__doocClientAssets?.["/assets/graph.js"] ??
                        `${host.__doocClientBase ?? ""}/assets/graph.js`
                );
        }
        if (!host.docsSchemaGraph) return;
        const stage = document.createElement("div");
        stage.inert = true;
        stage.style.cssText = "position:fixed;left:-10000px;top:0;visibility:hidden;width:800px";
        (trigger.closest(".preview-pane, main") ?? document.body).append(stage);
        try {
            for (const block of diagrams) {
                const copy = block.cloneNode(true) as HTMLElement;
                stage.append(copy);
                await host.docsSchemaGraph.renderMermaid(stage, copy);
                const svg = copy.querySelector("svg");
                if (svg) {
                    const image = saved.createElement("img");
                    image.alt = block.getAttribute("aria-label") ?? "";
                    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
                    image.style.maxWidth = "100%";
                    block.replaceChildren(image);
                    block.dataset.mermaid = "ready";
                }
                copy.remove();
            }
        } finally {
            stage.remove();
        }
    };
    const currentFont = (link: HTMLElement) => {
        const reader = getComputedStyle(link).getPropertyValue("--reader-font").trim();
        return fonts.find(({ family }) => reader.startsWith(`"${family}"`));
    };
    const pageFile = (
        link: HTMLElement,
        sharedCss = shared?.textContent,
        fontSource?: string,
    ): Blob => {
        const style = saved.getElementById("reader-style");
        if (!style) throw new Error("Missing reader stylesheet");
        // Easy-download builds share one stylesheet across every page.
        if (!style.textContent) {
            if (!sharedCss) throw new Error("Missing reader stylesheet");
            style.textContent = sharedCss;
        }
        const theme = link.closest<HTMLElement>("[data-theme]")?.dataset.theme;
        if (theme === "light" || theme === "dark" || theme === "auto")
            saved.documentElement.dataset.theme = theme;
        const font = currentFont(link);
        if (font) {
            const family = getComputedStyle(link).getPropertyValue("--reader-font").trim();
            saved.documentElement.style.setProperty("--reader-font", family);
            style.append(
                `\n@font-face {font-family:"${font.family}";src:${fontSource ?? font.source}}\n:root {--reader-font:${family}}`,
            );
        }
        const article = currentArticle;
        const exported = roots
            .map((root) => root.querySelector("article[data-download-current]"))
            .find(Boolean);
        const code = article?.querySelectorAll(".codeblk pre code");
        exported?.querySelectorAll(".codeblk pre code").forEach((block, index) => {
            const live = code?.[index];
            if (!live?.querySelector(".code-line") || live.textContent !== block.textContent)
                return;
            const copy = live.cloneNode(true) as HTMLElement;
            for (const button of copy.querySelectorAll("button")) button.remove();
            for (const line of copy.querySelectorAll<HTMLElement>(".code-line")) {
                line.hidden = false;
                line.classList.remove("code-line-folded");
            }
            block.replaceWith(copy);
        });
        exported?.removeAttribute("data-download-current");
        return new Blob(["<!doctype html>\n", saved.documentElement.outerHTML], {
            type: "text/html;charset=utf-8",
        });
    };
    // Split output rewrites binary CSS resources to content-addressed siblings.
    const inlineAssets = async (css: string, base: string): Promise<string> => {
        const urls = new Set(
            Array.from(
                css.matchAll(/url\(["']?((?:\.\/dooc-assets\/)?[a-f0-9]{64}\.\w+)["']?\)/g),
                ([, path]) => path,
            ),
        );
        for (const path of urls) {
            if (!path) continue;
            const response = await fetch(new URL(path, base));
            if (!response.ok) throw new Error("Could not load a reader asset.");
            const blob = await response.blob();
            const data = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
            css = css.replaceAll(path, data);
        }
        return css;
    };
    await finishDiagrams();
    if (shared instanceof HTMLLinkElement) {
        const response = await fetch(shared.href);
        if (!response.ok) throw new Error("Could not load the reader stylesheet.");
        const font = currentFont(trigger);
        const [css, source] = await Promise.all([
            inlineAssets(await response.text(), shared.href),
            font && inlineAssets(font.source, document.baseURI),
        ]);
        return pageFile(trigger, css, source);
    }
    return pageFile(trigger);
};

/** Self-contained because published readers embed this handler. */
export const mountResourceDownloads = (
    request: (url: string, init?: RequestInit, workspace?: string) => Promise<Response> = fetch,
): void => {
    document.addEventListener("click", async (event) => {
        const link =
            event.target instanceof Element
                ? event.target.closest<HTMLAnchorElement>("a[data-resource-download]")
                : null;
        if (!link) return;
        if (!/^https?:/.test(link.href)) return;
        event.preventDefault();
        if (link.getAttribute("aria-busy") === "true") return;
        const translate = (key: string): string =>
            (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(
                key,
            ) ?? key;
        const status =
            link.parentElement?.querySelector(".resource-download-status") ??
            document.createElement("span");
        status.classList.add("resource-download-status");
        status.setAttribute("role", "status");
        status.textContent = translate("Downloading…");
        link.after(status);
        link.setAttribute("aria-busy", "true");
        try {
            const response = await request(
                link.href,
                {
                    credentials: "omit",
                    referrerPolicy: "no-referrer",
                    signal: AbortSignal.timeout(30000),
                },
                link.closest<HTMLElement>("[data-workspace]")?.dataset.workspace,
            );
            if (!response.ok) {
                status.textContent = translate(
                    response.status === 401 || response.status === 403
                        ? "Access denied."
                        : response.status === 404
                          ? "File unavailable."
                          : "Download failed. Retry.",
                );
                return;
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const download = document.createElement("a");
            download.href = url;
            download.download = link.download;
            document.body.append(download);
            download.click();
            download.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            status.textContent = "";
        } catch {
            status.textContent = translate("Download failed. Retry.");
        } finally {
            link.removeAttribute("aria-busy");
        }
    });
};

/**
 * Expanded view with pointer, keyboard and touch zoom and pan controls.
 * Self-contained (stringified with toString and embedded in the page).
 */
export const mountResourceExpand = (): void => {
    const zoomButtons =
        '<button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="reset" aria-label="Reset zoom"><output>100%</output></button><button type="button" data-zoom="in" aria-label="Zoom in">+</button>';
    const zoomStep = (current: number, direction?: string) =>
        direction === "reset"
            ? 1
            : Math.min(16, Math.max(0.25, current * (direction === "in" ? 1.25 : 0.8)));
    const translate = (key: string): string =>
        (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    const labelControl = (control: HTMLElement, key: string) => {
        control.dataset.i18nTitle = control.dataset.i18nAriaLabel = key;
        control.title = control.ariaLabel = translate(key);
    };
    let active:
        | { preview: HTMLElement; trigger: HTMLElement; close: (focus?: boolean) => void }
        | undefined;
    let request = 0;
    const openPreview = (
        preview: HTMLElement,
        trigger: HTMLElement,
        label: string,
        restore: () => void,
    ) => {
        const spacer = preview.matches(".codeblk, .downloadable-resource")
            ? document.createElement("div")
            : undefined;
        if (spacer) {
            spacer.style.height = `${preview.getBoundingClientRect().height}px`;
            spacer.style.marginBlock = getComputedStyle(preview).marginBlock;
            preview.before(spacer);
        }
        const grip = document.createElement("button");
        grip.type = "button";
        grip.className = "resource-preview-resize";
        labelControl(grip, "Resize preview");
        grip.innerHTML =
            '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 13 10-10m-5 10 5-5"/></svg>';
        preview.append(grip);
        const move = preview.querySelector<HTMLElement>(".resource-preview-move");
        for (const handle of move ? [move, grip] : [grip]) {
            const adjust = (rect: DOMRect, dx: number, dy: number) => {
                const resize = handle === grip;
                preview.style.setProperty(
                    "--preview-x",
                    `${resize ? rect.left : rect.left + dx}px`,
                );
                preview.style.setProperty("--preview-y", `${resize ? rect.top : rect.top + dy}px`);
                if (resize) {
                    preview.style.setProperty(
                        "--preview-width",
                        `${Math.min(innerWidth - rect.left - 8, rect.width + dx)}px`,
                    );
                    preview.style.setProperty(
                        "--preview-height",
                        `${Math.min(innerHeight - rect.top - 8, rect.height + dy)}px`,
                    );
                }
            };
            let drag: { id: number; rect: DOMRect; x: number; y: number } | undefined;
            handle.onpointerdown = (event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                event.preventDefault();
                handle.focus({ preventScroll: true });
                drag = {
                    id: event.pointerId,
                    rect: preview.getBoundingClientRect(),
                    x: event.clientX,
                    y: event.clientY,
                };
                handle.setPointerCapture(event.pointerId);
            };
            handle.onpointermove = (event) => {
                if (drag && event.pointerId === drag.id)
                    adjust(drag.rect, event.clientX - drag.x, event.clientY - drag.y);
            };
            handle.onlostpointercapture = () => {
                drag = undefined;
            };
            handle.onkeydown = (event) => {
                const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
                const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
                if (!dx && !dy) return;
                event.preventDefault();
                event.stopPropagation();
                const step = event.shiftKey ? 40 : 10;
                adjust(preview.getBoundingClientRect(), step * dx, step * dy);
            };
        }
        const originalRole = preview.getAttribute("role");
        const originalLabel = preview.getAttribute("aria-label");
        const listeners = new AbortController();
        const close = (focus = preview.contains(document.activeElement)) => {
            if (active?.preview !== preview) return;
            active = undefined;
            listeners.abort();
            observer.disconnect();
            if (preview.matches(":popover-open")) preview.hidePopover();
            preview.removeAttribute("popover");
            if (originalRole === null) preview.removeAttribute("role");
            else preview.setAttribute("role", originalRole);
            if (originalLabel === null) preview.removeAttribute("aria-label");
            else preview.setAttribute("aria-label", originalLabel);
            preview.style.removeProperty("--preview-width");
            preview.style.removeProperty("--preview-height");
            preview.style.removeProperty("--preview-x");
            preview.style.removeProperty("--preview-y");
            grip.remove();
            spacer?.remove();
            restore();
            trigger.setAttribute("aria-expanded", "false");
            if (focus && trigger.isConnected) trigger.focus({ preventScroll: true });
        };
        // A live edit can reconcile the article's children, and navigation can remove it entirely.
        const observer = new MutationObserver(() => {
            if (!preview.isConnected || !trigger.isConnected) close(false);
            else if (spacer && preview.previousElementSibling !== spacer) preview.before(spacer);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        active = { preview, trigger, close };
        preview.setAttribute("role", "dialog");
        preview.setAttribute("aria-label", label);
        preview.popover = "manual";
        preview.addEventListener(
            "keydown",
            (event) => {
                if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                close(true);
            },
            { signal: listeners.signal },
        );
        preview.addEventListener(
            "toggle",
            () => {
                if (!preview.matches(":popover-open")) close();
            },
            { signal: listeners.signal },
        );
        trigger.setAttribute("aria-expanded", "true");
        preview.showPopover();
    };
    window.addEventListener("message", (event) => {
        if (event.data !== "dooc:close-figure" || !active) return;
        const frames = active.preview.querySelectorAll<HTMLIFrameElement>(
            'iframe[data-doc-figure-frame="html"], iframe.openapi-frame',
        );
        if ([...frames].some((frame) => event.source === frame.contentWindow)) active.close(true);
    });
    document.addEventListener("click", async (event) => {
        const trigger =
            event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-resource-expand]")
                : null;
        if (!trigger) return;
        const opening = ++request;
        if (active?.trigger === trigger) return active.close(true);
        active?.close(false);
        const block = trigger.closest<HTMLElement>(".codeblk-head")?.parentElement;
        if (block?.classList.contains("codeblk")) {
            block.querySelector<HTMLButtonElement>(".codefold[aria-expanded=false]")?.click();
            const api = block.querySelector<HTMLIFrameElement>(
                ":scope > .openapi-frame:not([hidden])",
            )?.contentWindow;
            if (api) {
                // The opaque frame remembers its scroll before resizing can clamp it.
                await new Promise<void>((resolve) => {
                    const { port1, port2 } = new MessageChannel();
                    const finish = () => {
                        clearTimeout(timer);
                        port1.close();
                        resolve();
                    };
                    const timer = setTimeout(finish, 200);
                    port1.onmessage = finish;
                    api.postMessage("dooc:remember-scroll", "*", [port2]);
                });
                if (!block.isConnected || opening !== request) return;
            }
            const pre = block.querySelector(":scope > pre");
            const sourcePosition = [pre?.scrollLeft ?? 0, pre?.scrollTop ?? 0] as const;
            const controls = document.createElement("span");
            controls.className = "code-zoom";
            controls.innerHTML = zoomButtons;
            let zoom = 1;
            for (const button of controls.querySelectorAll("button")) {
                labelControl(button, button.ariaLabel ?? "");
                button.onclick = () => {
                    zoom = zoomStep(zoom, button.dataset.zoom);
                    block.style.setProperty("--code-zoom", String(zoom));
                    const reset = controls.querySelector<HTMLButtonElement>('[data-zoom="reset"]');
                    if (reset) {
                        reset.textContent = `${Math.round(zoom * 100)}%`;
                        reset.setAttribute("aria-label", `${reset.title} (${reset.textContent})`);
                    }
                };
            }
            block.append(controls);
            const original = trigger.dataset.i18nAriaLabel ?? "Expand code block";
            block.dataset.i18nAriaLabel = original;
            labelControl(trigger, "Close");
            openPreview(block, trigger, translate(original), () => {
                delete block.dataset.i18nAriaLabel;
                block.style.removeProperty("--code-zoom");
                controls.remove();
                pre?.scrollTo(...sourcePosition);
                api?.postMessage("dooc:restore-scroll", "*");
                labelControl(trigger, original);
            });
            trigger.focus({ preventScroll: true });
            return;
        }
        const source = trigger.dataset.resourceExpand
            ? document.getElementById(trigger.dataset.resourceExpand)
            : trigger.closest<HTMLElement>(".downloadable-resource");
        if (!source) return;
        const image = source.querySelector<HTMLImageElement | HTMLIFrameElement>(
            'img, iframe[data-doc-figure-frame="svg"]',
        );
        const caption =
            (image instanceof HTMLImageElement && image.alt) ||
            source.querySelector("iframe")?.title ||
            source.querySelector<HTMLElement>("dooc-file-view[data-file]")?.dataset.file ||
            source.querySelector<HTMLElement>("[data-resource-open-tab]")?.dataset.resourceOpenTab;
        const fallback = image ? "Image preview" : "Preview";
        const label = caption || translate(fallback);
        const bar = document.createElement("div");
        bar.className = "resource-modal-bar";
        bar.innerHTML = `<div class="resource-preview-header"><button type="button" class="resource-preview-move" aria-label="Move preview"></button><button data-close type="button" class="resource-download resource-expand" aria-label="Close"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg></button></div><div class="resource-zoom-controls">${zoomButtons}</div>`;
        const move = bar.querySelector<HTMLElement>(".resource-preview-move") as HTMLElement;
        move.textContent = label;
        if (!caption) move.dataset.i18n = fallback;
        for (const control of bar.querySelectorAll<HTMLElement>("[aria-label]"))
            labelControl(control, control.ariaLabel ?? "");
        let zoom = 1;
        const percent = bar.querySelector("output") as HTMLOutputElement;
        const showZoom = () => {
            const value = `${Math.round(zoom * 100)}%`;
            if (percent.value !== value) percent.value = value;
        };
        if (
            source.hasAttribute("data-resource-interactive") ||
            source.querySelector(
                "iframe:not([data-doc-figure-frame=svg]), object, embed, canvas, details, .external-embed :is(a, button, input, select)",
            )
        ) {
            // Promoting the original resource keeps the iframe's browsing context and widget listeners alive.
            const thumbnail = source.closest<HTMLElement>(".format-list-preview[inert]");
            if (thumbnail) thumbnail.inert = false;
            source.classList.add("resource-modal");
            source.prepend(bar);
            if (!caption) source.dataset.i18nAriaLabel = fallback;
            bar.onclick = (click) => {
                const button = (click.target as Element).closest<HTMLButtonElement>("button");
                if (!button) return;
                if (button.hasAttribute("data-close")) return active?.close(true);
                if (!button.dataset.zoom) return;
                zoom = zoomStep(zoom, button.dataset.zoom);
                source.style.setProperty("--resource-zoom", String(zoom));
                showZoom();
            };
            openPreview(source, trigger, label, () => {
                if (!caption) delete source.dataset.i18nAriaLabel;
                source.classList.remove("resource-modal");
                source.style.removeProperty("--resource-zoom");
                bar.remove();
                if (thumbnail) thumbnail.inert = true;
            });
            bar.querySelector<HTMLElement>("[data-close]")?.focus({ preventScroll: true });
            return;
        }
        const dialog = document.createElement("div");
        dialog.className = "resource-modal";
        if (!caption) dialog.dataset.i18nAriaLabel = fallback;
        dialog.innerHTML =
            '<div class="resource-viewport"><div class="resource-stage"></div><div class="resource-surface" tabindex="0" role="region"></div></div>';
        const viewport = dialog.firstElementChild as HTMLElement;
        const [stage, surface] = viewport.children as unknown as [HTMLElement, HTMLElement];
        labelControl(surface, "Image preview");
        dialog.append(bar);
        surface.hidden = !!source.querySelector("video, audio");
        if (image) {
            dialog.classList.add("resource-image-preview");
            const copy = image.cloneNode(false) as HTMLImageElement | HTMLIFrameElement;
            copy.loading = "eager";
            stage.append(copy);
        } else {
            stage.style.width = `${surface.hidden || source.closest(".format-list-preview") ? Math.min(960, innerWidth - 16) : source.getBoundingClientRect().width}px`;
            for (const node of source.children)
                if (!node.classList.contains("resource-download-tools"))
                    stage.append(node.cloneNode(true));
        }
        let x = 0;
        let y = 0;
        const points = new Map<number, { x: number; y: number }>();
        const apply = (): void => {
            if (!stage.offsetWidth || !stage.offsetHeight) return;
            const fit = Math.min(
                viewport.clientWidth / stage.offsetWidth,
                viewport.clientHeight / stage.offsetHeight,
                surface.hidden ? 1 : Infinity,
            );
            stage.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${fit * zoom})`;
            surface.style.cursor = points.size ? "grabbing" : zoom === 1 ? "" : "grab";
            showZoom();
        };
        const setZoom = (value: number, cx = 0, cy = 0): void => {
            const next = Math.min(16, Math.max(0.25, value));
            x = next === 1 ? 0 : cx - ((cx - x) * next) / zoom;
            y = next === 1 ? 0 : cy - ((cy - y) * next) / zoom;
            zoom = next;
        };
        surface.addEventListener(
            "wheel",
            (wheel) => {
                wheel.preventDefault();
                if (!wheel.deltaY) return;
                const unit =
                    wheel.deltaMode === 1 ? 16 : wheel.deltaMode === 2 ? surface.clientHeight : 1;
                let next = zoom * Math.exp(-wheel.deltaY * unit * 0.002);
                if ((zoom - 1) * (next - 1) < 0) next = 1;
                const box = surface.getBoundingClientRect();
                stage.classList.add("resource-smooth");
                setZoom(
                    next,
                    wheel.clientX - box.left - box.width / 2,
                    wheel.clientY - box.top - box.height / 2,
                );
                apply();
            },
            { passive: false },
        );
        for (const type of ["mousedown", "auxclick"])
            surface.addEventListener(type, (event) => {
                if ((event as MouseEvent).button === 1) event.preventDefault();
            });
        const release = (id: number): void => {
            points.delete(id);
            if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
            apply();
        };
        const stop = (): void => {
            for (const id of [...points.keys()]) release(id);
        };
        surface.addEventListener("pointerdown", (down) => {
            if (
                points.size >= 2 ||
                (down.pointerType !== "touch" && (points.size || zoom === 1 || down.button !== 1))
            )
                return;
            down.preventDefault();
            stage.classList.remove("resource-smooth");
            points.set(down.pointerId, { x: down.clientX, y: down.clientY });
            surface.setPointerCapture(down.pointerId);
            apply();
        });
        surface.addEventListener("pointermove", (drag) => {
            const previous = points.get(drag.pointerId);
            if (!previous) return;
            if (drag.pointerType !== "touch" && !(drag.buttons & 4)) return release(drag.pointerId);
            const other = [...points.entries()].find(([id]) => id !== drag.pointerId)?.[1];
            if (other) {
                const before = Math.hypot(previous.x - other.x, previous.y - other.y);
                const after = Math.hypot(drag.clientX - other.x, drag.clientY - other.y);
                if (before > 0 && after > 0) {
                    const box = surface.getBoundingClientRect();
                    setZoom(
                        (zoom * after) / before,
                        (previous.x + other.x) / 2 - box.left - box.width / 2,
                        (previous.y + other.y) / 2 - box.top - box.height / 2,
                    );
                    x += (drag.clientX - previous.x) / 2;
                    y += (drag.clientY - previous.y) / 2;
                }
            } else if (zoom !== 1) {
                x += drag.clientX - previous.x;
                y += drag.clientY - previous.y;
            }
            points.set(drag.pointerId, { x: drag.clientX, y: drag.clientY });
            apply();
        });
        const endPointer = (event: Event): void => {
            const id = (event as PointerEvent).pointerId;
            if (points.has(id)) release(id);
        };
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
            surface.addEventListener(type, endPointer);
        window.addEventListener("pointerup", endPointer);
        surface.addEventListener("mouseup", (up) => {
            if (up.button === 1) stop();
        });
        window.addEventListener("blur", stop);
        const visibility = () => {
            if (document.hidden) stop();
        };
        document.addEventListener("visibilitychange", visibility);
        bar.addEventListener("click", (event) => {
            const button = (event.target as Element).closest<HTMLButtonElement>("button");
            if (!button) return;
            if (button.hasAttribute("data-close")) {
                active?.close(true);
                return;
            }
            if (!button.dataset.zoom) return;
            stop();
            stage.classList.add("resource-smooth");
            setZoom(zoomStep(zoom, button.dataset.zoom));
            apply();
        });
        dialog.addEventListener("keydown", (event) => {
            if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
            if (
                event.target instanceof Element &&
                event.target.closest("input, select, video, audio")
            )
                return;
            if (["+", "=", "-", "0", "Home"].includes(event.key)) {
                stage.classList.add("resource-smooth");
                setZoom(
                    event.key === "0" || event.key === "Home"
                        ? 1
                        : zoom * (event.key === "-" ? 0.8 : 1.25),
                );
            } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
                const step = event.shiftKey ? 120 : 40;
                x += event.key === "ArrowLeft" ? step : event.key === "ArrowRight" ? -step : 0;
                y += event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0;
            } else return;
            event.preventDefault();
            event.stopPropagation();
            apply();
        });
        dialog.addEventListener("click", (click) => click.stopPropagation());
        const resize = new ResizeObserver(() => {
            stage.classList.remove("resource-smooth");
            const media = stage.firstElementChild;
            if (
                image &&
                (!(media instanceof HTMLImageElement) || media.naturalWidth) &&
                stage.offsetWidth &&
                stage.offsetHeight &&
                !dialog.style.getPropertyValue("--preview-width")
            ) {
                const headerHeight = viewport.offsetTop;
                const width = stage.offsetWidth;
                const height = stage.offsetHeight;
                const scale = Math.min(
                    (Math.min(innerWidth - 16, 960) - 2) / width,
                    (Math.min(innerHeight * 0.76, 720) - headerHeight - 2) / height,
                    image instanceof HTMLImageElement ? 1 : 4,
                );
                dialog.style.setProperty("--preview-width", `${Math.ceil(width * scale) + 2}px`);
                dialog.style.setProperty(
                    "--preview-height",
                    `${Math.ceil(height * scale) + headerHeight + 2}px`,
                );
            }
            apply();
        });
        // Keep the pane theme, but place a list preview outside its inert thumbnail.
        (source.closest(".format-list-preview")?.parentElement ?? source).append(dialog);
        openPreview(dialog, trigger, label, () => {
            stop();
            window.removeEventListener("blur", stop);
            window.removeEventListener("pointerup", endPointer);
            document.removeEventListener("visibilitychange", visibility);
            resize.disconnect();
            dialog.remove();
        });
        (surface.hidden ? bar.querySelector<HTMLElement>("[data-close]") : surface)?.focus({
            preventScroll: true,
        });
        resize.observe(stage);
        resize.observe(dialog);
    });
};
