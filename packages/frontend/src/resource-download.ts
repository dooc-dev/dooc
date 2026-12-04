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

/** Self-contained because published readers embed this handler. */
export const mountResourceDownloads = (
    request: (url: string, init?: RequestInit, workspace?: string) => Promise<Response> = fetch,
    fonts: readonly ProjectFont[] = [],
): ((link: HTMLAnchorElement) => (() => void) | undefined) => {
    const shared = document.getElementById("reader-style") as
        | HTMLStyleElement
        | HTMLLinkElement
        | null;
    const pageArticle = (link: HTMLAnchorElement) =>
        link.closest(".preview-pane, main")?.querySelector("article");
    const unfinishedDiagrams = '[data-mermaid="pending"], [data-mermaid="rendering"]';
    const finishDiagrams = async (link: HTMLAnchorElement) => {
        const article = pageArticle(link);
        const diagrams = article?.querySelectorAll<HTMLElement>(unfinishedDiagrams);
        if (!article || !diagrams?.length) return;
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
                await import(graph?.src ?? `${host.__doocClientBase ?? ""}/assets/graph.js`);
        }
        await Promise.all(
            Array.from(diagrams, (diagram) =>
                host.docsSchemaGraph?.renderMermaid(article, diagram),
            ),
        );
    };
    const dataHtml = (link: HTMLAnchorElement): string => {
        const data = Uint8Array.from(atob(link.href.slice(link.href.indexOf(",") + 1)), (c) =>
            c.charCodeAt(0),
        );
        return new TextDecoder().decode(data);
    };
    const currentFont = (link: HTMLAnchorElement) => {
        const reader = getComputedStyle(link).getPropertyValue("--reader-font").trim();
        return fonts.find(({ family }) => reader.startsWith(`"${family}"`));
    };
    const pageFile = (
        link: HTMLAnchorElement,
        html: string,
        sharedCss = shared?.textContent,
        fontSource?: string,
    ): Blob => {
        const saved = new DOMParser().parseFromString(html, "text/html");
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
            saved.documentElement.style.setProperty(
                "--reader-font",
                getComputedStyle(link).getPropertyValue("--reader-font").trim(),
            );
            style.append(
                `\n@font-face {font-family:"${font.family}";src:${fontSource ?? font.source}}`,
            );
        }
        const article = pageArticle(link);
        const code = article?.querySelectorAll(".codeblk pre code");
        saved.querySelectorAll(".codeblk pre code").forEach((block, index) => {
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
        const diagrams = article?.querySelectorAll("[data-mermaid]");
        saved.querySelectorAll("[data-mermaid]").forEach((block, index) => {
            const svg = diagrams?.[index]?.querySelector("svg");
            if (!svg) return;
            const image = saved.createElement("img");
            image.alt = block.getAttribute("aria-label") ?? "";
            image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
            image.style.maxWidth = "100%";
            block.replaceChildren(image);
        });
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
    const splitPageFile = async (link: HTMLAnchorElement, html: string, sheet: HTMLLinkElement) => {
        const response = await fetch(sheet.href);
        if (!response.ok) throw new Error("Could not load the reader stylesheet.");
        const font = currentFont(link);
        const [css, source] = await Promise.all([
            inlineAssets(await response.text(), sheet.href),
            font && inlineAssets(font.source, document.baseURI),
        ]);
        return pageFile(link, html, css, source);
    };
    document.addEventListener("click", async (event) => {
        const link =
            event.target instanceof Element
                ? event.target.closest<HTMLAnchorElement>("a[data-resource-download]")
                : null;
        if (!link) return;
        const closeFormats = () =>
            link.closest(".page-download")?.dispatchEvent(new Event("docs:downloaded"));
        const pageHtml = link.hasAttribute("data-page-html");
        const splitSheet = pageHtml && shared instanceof HTMLLinkElement ? shared : null;
        if (!/^https?:/.test(link.href) && !(pageHtml && link.protocol === "data:")) {
            // Keep the prepared URL on the link until the native download has started.
            if (pageHtml) setTimeout(closeFormats, 0);
            else closeFormats();
            return;
        }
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
            const response =
                link.protocol === "data:"
                    ? new Response(dataHtml(link))
                    : await request(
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
            if (pageHtml) await finishDiagrams(link);
            const blob = splitSheet
                ? await splitPageFile(link, await response.text(), splitSheet)
                : pageHtml
                  ? pageFile(link, await response.text())
                  : await response.blob();
            const url = URL.createObjectURL(blob);
            const download = document.createElement("a");
            download.href = url;
            download.download = link.download;
            document.body.append(download);
            download.click();
            download.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            status.textContent = "";
            closeFormats();
        } catch {
            status.textContent = translate("Download failed. Retry.");
        } finally {
            link.removeAttribute("aria-busy");
        }
    });
    return (link) => {
        if (
            link.protocol !== "data:" ||
            shared instanceof HTMLLinkElement ||
            pageArticle(link)?.querySelector(unfinishedDiagrams)
        )
            return;
        const source = link.href;
        const url = URL.createObjectURL(pageFile(link, dataHtml(link)));
        link.href = url;
        return () => {
            link.href = source;
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        };
    };
};

/**
 * Expanded view with pointer, keyboard and touch zoom and pan controls.
 * Self-contained (stringified with toString and embedded in the page).
 */
export const mountResourceExpand = (): void => {
    const zoomButtons =
        '<button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="reset" aria-label="Reset zoom">100%</button><button type="button" data-zoom="in" aria-label="Zoom in">+</button>';
    const zoomStep = (current: number, direction?: string) =>
        direction === "reset"
            ? 1
            : Math.min(16, Math.max(0.25, current * (direction === "in" ? 1.25 : 0.8)));
    window.addEventListener("message", (event) => {
        if (event.data !== "dooc:close-figure") return;
        const preview = document.querySelector<HTMLElement>(".resource-modal:popover-open");
        const frame = preview?.querySelector<HTMLIFrameElement>(
            'iframe[data-doc-figure-frame="html"]',
        );
        if (frame && event.source === frame.contentWindow) preview?.hidePopover();
    });
    document.addEventListener("click", async (event) => {
        const translate = (key: string): string =>
            (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(
                key,
            ) ?? key;
        const trigger =
            event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-resource-expand]")
                : null;
        const block = trigger?.closest<HTMLElement>(".codeblk-head")?.parentElement;
        if (trigger && block?.classList.contains("codeblk")) {
            if (block.matches(":popover-open")) {
                block.hidePopover();
                return;
            }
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
                if (!block.isConnected || block.hasAttribute("popover")) return;
            }
            const pre = block.querySelector(":scope > pre");
            const sourcePosition = [pre?.scrollLeft ?? 0, pre?.scrollTop ?? 0] as const;
            const spacer = document.createElement("div");
            spacer.style.height = `${block.getBoundingClientRect().height}px`;
            spacer.style.marginBlock = getComputedStyle(block).marginBlock;
            block.before(spacer);
            const controls = document.createElement("span");
            controls.className = "code-zoom";
            controls.innerHTML = zoomButtons;
            let zoom = 1;
            for (const button of controls.querySelectorAll("button")) {
                button.title = translate(button.getAttribute("aria-label") ?? "");
                button.setAttribute("aria-label", button.title);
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
            trigger.before(controls);
            const original = trigger.getAttribute("aria-label") ?? "Expand";
            const close = translate("Close");
            trigger.title = close;
            trigger.setAttribute("aria-label", close);
            trigger.setAttribute("aria-expanded", "true");
            const restore = () => {
                if (block.matches(":popover-open")) return;
                block.removeEventListener("toggle", restore);
                block.removeAttribute("popover");
                block.style.removeProperty("--code-zoom");
                controls.remove();
                spacer.remove();
                pre?.scrollTo(...sourcePosition);
                api?.postMessage("dooc:restore-scroll", "*");
                trigger.title = original;
                trigger.setAttribute("aria-label", original);
                trigger.setAttribute("aria-expanded", "false");
                trigger.focus({ preventScroll: true });
            };
            block.popover = "auto";
            block.addEventListener("toggle", restore);
            block.showPopover();
            trigger.focus({ preventScroll: true });
            return;
        }
        const source = trigger?.dataset.resourceExpand
            ? document.getElementById(trigger.dataset.resourceExpand)
            : trigger?.closest<HTMLElement>(".downloadable-resource");
        if (!source || !trigger || source.hasAttribute("popover")) return;
        const bar = document.createElement("div");
        bar.className = "resource-modal-bar";
        bar.innerHTML = `<output>100%</output>${zoomButtons}<button data-close type="button" class="resource-download resource-expand" aria-label="Close"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg></button>`;
        for (const control of bar.querySelectorAll<HTMLElement>("[aria-label]")) {
            control.title = translate(control.getAttribute("aria-label") ?? "");
            control.setAttribute("aria-label", control.title);
        }
        let zoom = 1;
        const showZoom = () => {
            (bar.firstElementChild as HTMLOutputElement).value = `${Math.round(zoom * 100)}%`;
        };
        if (
            source.hasAttribute("data-resource-interactive") ||
            source.querySelector(
                "iframe:not([data-doc-figure-frame=svg]), object, embed, canvas, details, .external-embed :is(a, button, input, select)",
            )
        ) {
            // Promoting the original resource keeps the iframe's browsing context and widget listeners alive.
            const thumbnail = source.closest<HTMLElement>(".format-list-preview[inert]");
            const spacer = document.createElement("div");
            spacer.style.height = `${source.getBoundingClientRect().height}px`;
            source.before(spacer);
            if (thumbnail) thumbnail.inert = false;
            source.classList.add("resource-modal");
            source.popover = "auto";
            source.setAttribute("role", "dialog");
            source.setAttribute(
                "aria-label",
                source.querySelector("iframe")?.title || translate("Preview"),
            );
            source.prepend(bar);
            bar.onclick = (click) => {
                const button = (click.target as Element).closest<HTMLButtonElement>("button");
                if (!button) return;
                if (button.hasAttribute("data-close")) return source.hidePopover();
                zoom = zoomStep(zoom, button.dataset.zoom);
                source.style.setProperty("--resource-zoom", String(zoom));
                showZoom();
            };
            const restore = () => {
                if (source.matches(":popover-open")) return;
                source.removeEventListener("toggle", restore);
                source.removeAttribute("popover");
                source.removeAttribute("role");
                source.removeAttribute("aria-label");
                source.classList.remove("resource-modal");
                source.style.removeProperty("--resource-zoom");
                spacer.remove();
                bar.remove();
                if (thumbnail) thumbnail.inert = true;
                trigger.focus({ preventScroll: true });
            };
            source.addEventListener("toggle", restore);
            source.showPopover();
            bar.querySelector<HTMLElement>("[data-close]")?.focus({ preventScroll: true });
            return;
        }
        const dialog = document.createElement("dialog");
        dialog.className = "resource-modal";
        dialog.innerHTML =
            '<div class="resource-stage"></div><div class="resource-surface" tabindex="0" role="region"></div>';
        const [stage, surface] = dialog.children as unknown as HTMLElement[];
        if (!stage || !surface) return;
        surface.title = translate("Image preview");
        surface.setAttribute("aria-label", surface.title);
        dialog.append(bar);
        surface.hidden = !!source.querySelector("video, audio");
        // The copy keeps the inline layout width; 100% is that layout scaled to fit the dialog.
        stage.style.width = `${surface.hidden || source.closest(".format-list-preview") ? Math.min(960, innerWidth - 96) : source.getBoundingClientRect().width}px`;
        for (const node of source.children)
            if (!node.classList.contains("resource-download-tools"))
                stage.append(node.cloneNode(true));
        let x = 0;
        let y = 0;
        const points = new Map<number, { x: number; y: number }>();
        const apply = (): void => {
            const fit = Math.min(
                (dialog.clientWidth - 48) / stage.offsetWidth,
                (dialog.clientHeight - 48) / stage.offsetHeight,
                surface.hidden ? 1 : 4,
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
                let next = zoom * (wheel.deltaY < 0 ? 1.1 : 1 / 1.1);
                if (Math.abs(next - 1) < 0.04) next = 1;
                const box = surface.getBoundingClientRect();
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
                dialog.close();
                return;
            }
            stop();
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
        dialog.addEventListener("close", () => {
            stop();
            window.removeEventListener("blur", stop);
            window.removeEventListener("pointerup", endPointer);
            document.removeEventListener("visibilitychange", visibility);
            resize.disconnect();
            dialog.remove();
        });
        const resize = new ResizeObserver(apply);
        // Inside the block so the copy inherits its pane's theme; a modal dialog still fills the viewport.
        source.append(dialog);
        dialog.showModal();
        resize.observe(stage);
        resize.observe(dialog);
    });
};
