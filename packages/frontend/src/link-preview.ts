import { SCROLLBAR_CSS } from "./scrollbars.js";

/** Self-contained so workspace readers and standalone documents share previews. */
export function mountLinkPreviews(
    request: (url: string, init?: RequestInit, workspace?: string) => Promise<Response> = fetch,
    network = true,
    scrollbars = SCROLLBAR_CSS,
): void {
    const t = (key: string) =>
        (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    let active: HTMLElement | undefined;
    let popup: HTMLDivElement | HTMLDialogElement | undefined;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    let title: string | null = null;
    let description: string | null = null;
    let press: { id: number; x: number; y: number } | undefined;
    let hoverPoint: { x: number; y: number } | undefined;
    let suppressClick = false;
    let restoringFocus = false;
    document.body.dataset.linkPreviews = "";
    const close = () => {
        clearTimeout(timer);
        clearTimeout(closeTimer);
        controller?.abort();
        const origin = active;
        const host = popup;
        const modal = host instanceof HTMLDialogElement;
        if (active && title !== null) active.setAttribute("title", title);
        if (active && popup) {
            if (description === null) active.removeAttribute("aria-describedby");
            else active.setAttribute("aria-describedby", description);
        }
        active?.removeAttribute("data-link-preview-press");
        active = popup = undefined;
        press = hoverPoint = undefined;
        title = null;
        restoringFocus = true;
        if (modal) host.close();
        host?.remove();
        if (modal && origin?.isConnected) origin.focus({ preventScroll: true });
        restoringFocus = false;
    };
    const position = () => {
        if (!active || !popup || popup instanceof HTMLDialogElement) return;
        const rect = active.getBoundingClientRect();
        const below = innerHeight - rect.bottom;
        popup.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - popup.offsetWidth - 12))}px`;
        popup.style.top = `${Math.max(12, Math.min(innerHeight - popup.offsetHeight - 12, below >= popup.offsetHeight + 12 ? rect.bottom + 8 : rect.top - popup.offsetHeight - 8))}px`;
    };
    const show = async (target: HTMLElement, overlay = false) => {
        if (
            active !== target ||
            !target.isConnected ||
            window.getSelection()?.isCollapsed === false
        )
            return;
        const control = new AbortController();
        controller = control;
        const signal = control.signal;
        const templates = [
            ...document.querySelectorAll<HTMLTemplateElement>("template[data-route]"),
        ];
        const file =
            target.dataset.resourceSource ??
            target.closest<HTMLElement>("[data-record-file]")?.dataset.recordFile;
        const href =
            target.dataset.jumpUrl ??
            target.getAttribute("href") ??
            (file ? `${templates.length ? "#" : ""}/_files/file/${encodeURIComponent(file)}` : "");
        if (!href) return;
        let url: URL;
        try {
            url = new URL(href, globalThis.__doocAppNavigation?.page ?? location.href);
        } catch {
            return;
        }
        if (!["http:", "https:", "file:"].includes(url.protocol) || url.username || url.password)
            return;
        const host = document.createElement(overlay ? "dialog" : "div");
        popup = host;
        host.className = "link-preview";
        host.id = "dooc-link-preview";
        description = target.getAttribute("aria-describedby");
        if (!overlay) {
            host.popover = "manual";
            host.setAttribute("role", "tooltip");
            target.setAttribute(
                "aria-describedby",
                [description, host.id].filter(Boolean).join(" "),
            );
        }
        const heading = document.createElement("strong");
        heading.id = `${host.id}-title`;
        heading.textContent =
            target.getAttribute("aria-label") ||
            title ||
            target.firstChild?.textContent?.trim() ||
            file ||
            url.hostname;
        const source = document.createElement("div");
        source.className = "link-preview-source";
        source.textContent = file || href;
        const status = document.createElement("p");
        status.textContent = t("Loading…");
        status.setAttribute("role", "status");
        host.append(heading, source, status);
        if (host instanceof HTMLDialogElement) {
            host.setAttribute("aria-labelledby", heading.id);
            const actions = document.createElement("div");
            actions.className = "link-preview-actions";
            const dismiss = document.createElement("button");
            dismiss.type = "button";
            dismiss.textContent = t("Close");
            dismiss.autofocus = true;
            dismiss.addEventListener("click", close);
            const open = document.createElement("button");
            open.type = "button";
            open.textContent = t("Open link");
            open.addEventListener("click", () => {
                close();
                target.click();
            });
            actions.append(dismiss, open);
            host.append(actions);
            host.addEventListener("cancel", (event) => {
                event.preventDefault();
                close();
            });
            host.addEventListener("click", (event) => {
                const rect = host.getBoundingClientRect();
                if (
                    event.target === host &&
                    (event.clientX < rect.left ||
                        event.clientX > rect.right ||
                        event.clientY < rect.top ||
                        event.clientY > rect.bottom)
                )
                    close();
            });
        }
        (target.closest("[data-theme], main") ?? document.body).append(host);
        if (host instanceof HTMLDialogElement) {
            suppressClick = true;
            host.showModal();
        } else host.showPopover();
        position();
        const frame = document.createElement("iframe");
        frame.title = heading.textContent || t("Preview");
        frame.sandbox.value = "";
        frame.referrerPolicy = "no-referrer";
        // Keep keyboard focus on the dialog controls instead of entering a sandboxed frame.
        frame.tabIndex = -1;
        const present = (html: string) => {
            if (signal.aborted || popup !== host) return;
            const theme = getComputedStyle(target);
            const palette = [
                "--doc-fg",
                "--doc-fg-2",
                "--doc-bg",
                "--doc-border",
                "--doc-accent",
                "--doc-accent-2",
                "--font-sans",
                "--doc-mono",
            ]
                .map((name) => `${name}:${theme.getPropertyValue(name)};`)
                .join("");
            frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>:root{${palette}color-scheme:${theme.colorScheme}}*{box-sizing:border-box}${scrollbars}html{overscroll-behavior:contain}body{margin:0;padding:12px;font:${overlay ? "15px" : "13px"}/1.6 var(--font-sans,system-ui);color:var(--doc-fg,CanvasText);background:var(--doc-bg,Canvas);overflow-wrap:anywhere}::selection{background:color-mix(in srgb,var(--doc-accent) 24%,transparent)}a{color:var(--doc-accent-2);text-underline-offset:2px}img,video,object,iframe{display:block;max-width:100%;max-height:240px;object-fit:contain}iframe{width:100%!important;border:0}pre{white-space:pre-wrap;font:12px/1.5 var(--doc-mono,monospace)}h1,h2,h3{margin:0 0 8px;font-size:16px}figure{margin:0}button,a[download],[data-resource-download],.pbtn,.doc-title,.resource-download-tools,.page-actions,.pane-actions,.subformat-card-tools,.codeblk-head,.res-crumbs{display:none}table{border-collapse:collapse}td,th{padding:4px 8px;overflow-wrap:break-word;border-bottom:1px solid var(--doc-border)}</style>${html}`;
            status.replaceWith(frame);
            position();
        };
        if (customElements.get("dooc-file-view") && url.origin === location.origin) {
            const path = /\/_files\/file\/(.+)$/.exec(url.pathname)?.[1];
            let previewFile = file;
            if (!previewFile && path) {
                try {
                    previewFile = decodeURIComponent(path);
                } catch {}
            }
            if (previewFile && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(previewFile)) {
                const view = document.createElement("dooc-file-view");
                view.dataset.file = previewFile;
                view.dataset.label = heading.textContent ?? "";
                const record = target
                    .closest<HTMLElement>("[data-record-file]")
                    ?.querySelector<HTMLElement>("dooc-file-view[data-record]");
                if (record?.dataset.source !== undefined && record.dataset.file === previewFile) {
                    view.dataset.source = record.dataset.source;
                    view.dataset.record = "";
                }
                status.replaceWith(view);
                position();
                return;
            }
        }
        const nearby =
            target.querySelector(".figpop, .dictpop") ??
            (target.matches(".subformat-card-open")
                ? target.closest(".subformat-card")?.querySelector(".format-preview")
                : null);
        if (nearby) {
            present(nearby.innerHTML);
            return;
        }
        const internal =
            url.origin === location.origin &&
            (url.protocol !== "file:" ||
                !!globalThis.__doocAppNavigation ||
                url.pathname === location.pathname);
        try {
            if (internal) {
                const routeHash = href.startsWith("#/");
                const route = routeHash ? new URL(href.slice(1), url) : url;
                const base =
                    (window as Window & { __doocClientBase?: string }).__doocClientBase?.replace(
                        /\/$/,
                        "",
                    ) ?? "";
                const path =
                    !routeHash && base && route.pathname.startsWith(`${base}/`)
                        ? route.pathname.slice(base.length)
                        : route.pathname;
                const template = templates.find(
                    (item) => item.dataset.route === path.replace(/^\/+|\/$/g, "").split("?")[0],
                );
                if (template && !template.dataset.src) {
                    present(template.innerHTML);
                    return;
                }
                if (href.startsWith("#") && !routeHash) {
                    const anchor = document.getElementById(decodeURIComponent(href.slice(1)));
                    if (anchor) {
                        present((anchor.closest("section") ?? anchor).outerHTML);
                        return;
                    }
                }
                if (!network && !template?.dataset.src)
                    throw new Error("Offline preview unavailable");
                const workspace =
                    target.closest<HTMLElement>("[data-workspace]")?.dataset.workspace;
                const query = new URLSearchParams(route.search);
                query.set("route", path);
                const endpoint =
                    template?.dataset.src ??
                    (document.body.classList.contains("edit")
                        ? `/api/page?${query}`
                        : `${path}${route.search}`);
                const response = await request(endpoint, { signal }, workspace);
                if (!response.ok) throw new Error(`Preview unavailable: ${response.status}`);
                if (response.headers.get("content-type")?.includes("application/json")) {
                    const data = await response.json();
                    if (typeof data.html !== "string") throw new Error("Preview unavailable");
                    present(data.html);
                } else {
                    const parsed = new DOMParser().parseFromString(
                        await response.text(),
                        "text/html",
                    );
                    present(
                        (parsed.querySelector(".preview-content, main") ?? parsed.body).innerHTML,
                    );
                }
            } else if (network && /^https?:$/.test(url.protocol)) {
                // shortcut: Some sites hide frame denials; retain the source label as a fallback.
                frame.sandbox.add("allow-scripts");
                frame.src = url.href;
                frame.onerror = () => {
                    if (!signal.aborted) {
                        frame.replaceWith(status);
                        status.textContent = t("Preview unavailable");
                    }
                };
                status.replaceWith(frame);
                position();
            } else throw new Error("Offline preview unavailable");
        } catch {
            if (!signal.aborted && popup === host) {
                status.textContent = t("Preview unavailable");
                position();
            }
        }
    };
    const previewTarget = (event: Event) => {
        const target =
            event.target instanceof Element
                ? event.target.closest<HTMLElement>(
                      "a[href], .subformat-card-open, [data-subformat-record], [data-resource-source]",
                  )
                : null;
        if (
            !target?.closest("main") ||
            target.closest(
                ".link-preview, .lg-node, dialog, .pane-actions, .page-actions, .resource-toolbar, .res-crumbs, .codeblk-head, .cm-editor, #file-editor, [contenteditable]:not([contenteditable=false])",
            ) ||
            target.matches("[download], [data-resource-download], .resource-open-tab")
        )
            return;
        return target;
    };
    const begin = (target: HTMLElement) => {
        close();
        active = target;
        title = target.getAttribute("title");
        target.removeAttribute("title");
    };
    const enter = (event: Event) => {
        if (
            restoringFocus ||
            press ||
            popup instanceof HTMLDialogElement ||
            window.getSelection()?.isCollapsed === false
        )
            return;
        if (
            event instanceof PointerEvent &&
            (event.pointerType !== "mouse" ||
                event.buttons ||
                !matchMedia("(hover: hover)").matches)
        )
            return;
        const target = previewTarget(event);
        if (!target) return;
        if (event.type === "focusin" && !target.matches(":focus-visible")) return;
        if (target === active) {
            clearTimeout(closeTimer);
            return;
        }
        begin(target);
        if (event instanceof PointerEvent) hoverPoint = { x: event.clientX, y: event.clientY };
        timer = setTimeout(() => void show(target), 650);
    };
    document.addEventListener("pointerover", enter);
    document.addEventListener("focusin", enter);
    document.addEventListener(
        "pointerdown",
        (event) => {
            suppressClick = false;
            if (popup instanceof HTMLDialogElement) return;
            close();
            if (
                !event.isPrimary ||
                event.button !== 0 ||
                !["touch", "pen"].includes(event.pointerType)
            )
                return;
            const target = previewTarget(event);
            if (!target || window.getSelection()?.isCollapsed === false) return;
            begin(target);
            target.dataset.linkPreviewPress = "";
            press = { id: event.pointerId, x: event.clientX, y: event.clientY };
            timer = setTimeout(() => void show(target, true), 500);
        },
        true,
    );
    document.addEventListener("pointermove", (event) => {
        if (!active || popup) return;
        if (press) {
            if (
                event.pointerId === press.id &&
                Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
            )
                close();
        } else if (hoverPoint && event.pointerType === "mouse") {
            if (event.buttons) {
                close();
                return;
            }
            if (Math.hypot(event.clientX - hoverPoint.x, event.clientY - hoverPoint.y) < 4) return;
            hoverPoint = { x: event.clientX, y: event.clientY };
            clearTimeout(timer);
            const target = active;
            timer = setTimeout(() => void show(target), 650);
        }
    });
    for (const type of ["pointerup", "pointercancel"] as const)
        document.addEventListener(type, (event) => {
            if (event.pointerId !== press?.id) return;
            if (!(popup instanceof HTMLDialogElement)) close();
            press = undefined;
        });
    document.addEventListener("contextmenu", (event) => {
        if (
            (press || suppressClick) &&
            event.target instanceof Node &&
            active?.contains(event.target)
        )
            event.preventDefault();
    });
    document.addEventListener("pointerout", (event) => {
        if (!active || press || popup instanceof HTMLDialogElement || event.pointerType !== "mouse")
            return;
        const next = event.relatedTarget;
        if (next instanceof Node && (active.contains(next) || popup?.contains(next))) {
            clearTimeout(closeTimer);
            return;
        }
        clearTimeout(timer);
        clearTimeout(closeTimer);
        if (popup) closeTimer = setTimeout(close, 150);
        else close();
    });
    document.addEventListener("focusout", (event) => {
        if (event.target === active && !(popup instanceof HTMLDialogElement)) close();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") close();
    });
    window.addEventListener(
        "click",
        (event) => {
            if (suppressClick && event.detail !== 0) {
                suppressClick = false;
                event.preventDefault();
                event.stopImmediatePropagation();
            } else if (!(event.target instanceof Node && popup?.contains(event.target))) close();
        },
        true,
    );
    document.addEventListener(
        "scroll",
        () => {
            if (!(popup instanceof HTMLDialogElement)) close();
        },
        true,
    );
    document.addEventListener("selectionchange", () => {
        if (window.getSelection()?.isCollapsed === false && !(popup instanceof HTMLDialogElement))
            close();
    });
    document.addEventListener("dragstart", close);
    window.addEventListener("resize", close);
    document.addEventListener("docs:page-shown", close);
}
