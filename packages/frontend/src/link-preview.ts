/** Self-contained so workspace readers and standalone documents share hover previews. */
export function mountLinkPreviews(
    request: (url: string, init?: RequestInit, workspace?: string) => Promise<Response> = fetch,
    network = true,
): void {
    const t = (key: string) =>
        (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    let active: HTMLElement | undefined;
    let popup: HTMLDivElement | undefined;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    let title: string | null = null;
    let description: string | null = null;
    document.body.dataset.linkPreviews = "";
    const close = () => {
        clearTimeout(timer);
        clearTimeout(closeTimer);
        controller?.abort();
        popup?.remove();
        if (active && title !== null) active.setAttribute("title", title);
        if (active && popup) {
            if (description === null) active.removeAttribute("aria-describedby");
            else active.setAttribute("aria-describedby", description);
        }
        active = popup = undefined;
        title = null;
    };
    const position = () => {
        if (!active || !popup) return;
        const rect = active.getBoundingClientRect();
        const below = innerHeight - rect.bottom;
        popup.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8))}px`;
        popup.style.top = `${Math.max(8, below >= popup.offsetHeight + 8 ? rect.bottom + 6 : rect.top - popup.offsetHeight - 6)}px`;
    };
    const show = async (target: HTMLElement) => {
        if (active !== target || !target.isConnected) return;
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
            url = new URL(href, location.href);
        } catch {
            return;
        }
        if (!["http:", "https:", "file:"].includes(url.protocol) || url.username || url.password)
            return;
        const host = document.createElement("div");
        popup = host;
        host.className = "link-preview";
        host.id = "dooc-link-preview";
        host.popover = "manual";
        host.setAttribute("role", "tooltip");
        description = target.getAttribute("aria-describedby");
        target.setAttribute("aria-describedby", [description, host.id].filter(Boolean).join(" "));
        const heading = document.createElement("strong");
        heading.textContent =
            target.getAttribute("aria-label") ||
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
        (target.closest("[data-theme], main") ?? document.body).append(host);
        host.showPopover();
        position();
        const frame = document.createElement("iframe");
        frame.title = heading.textContent || t("Preview");
        frame.sandbox.value = "";
        frame.referrerPolicy = "no-referrer";
        frame.tabIndex = -1;
        const present = (html: string) => {
            if (signal.aborted || popup !== host) return;
            const theme = getComputedStyle(target);
            frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>html{color-scheme:${theme.colorScheme}}body{margin:0;padding:12px;font:13px/1.6 system-ui;color:${theme.getPropertyValue("--doc-fg") || getComputedStyle(document.body).color};background:${theme.getPropertyValue("--doc-bg") || "Canvas"};overflow-wrap:anywhere}img,video,object,iframe{display:block;max-width:100%;max-height:240px;object-fit:contain}iframe{width:100%!important;border:0}pre{white-space:pre-wrap;font:12px/1.5 monospace}h1,h2,h3{margin:0 0 8px;font-size:16px}figure{margin:0}button,a[download],[data-resource-download],.pbtn,.doc-title,.resource-download-tools,.page-actions,.pane-actions,.subformat-card-tools,.codeblk-head,.res-crumbs{display:none}table{border-collapse:collapse}td,th{padding:4px 8px;border-bottom:1px solid #8885}</style>${html}`;
            status.replaceWith(frame);
            position();
        };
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
            (url.protocol !== "file:" || url.pathname === location.pathname);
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
    const enter = (event: Event) => {
        if (
            event instanceof PointerEvent &&
            (event.pointerType !== "mouse" || !matchMedia("(hover: hover)").matches)
        )
            return;
        const target =
            event.target instanceof Element
                ? event.target.closest<HTMLElement>(
                      "a[href], .subformat-card-open, [data-subformat-record], [data-resource-source]",
                  )
                : null;
        if (
            !target?.closest("main, #sidebar") ||
            target.closest(".link-preview, .resource-modal, .app-dialog") ||
            target.matches("[download], [data-resource-download]")
        )
            return;
        if (event.type === "focusin" && !target.matches(":focus-visible")) return;
        if (target === active) {
            clearTimeout(closeTimer);
            return;
        }
        close();
        active = target;
        title = target.getAttribute("title");
        target.removeAttribute("title");
        timer = setTimeout(() => void show(target), 250);
    };
    document.addEventListener("pointerover", enter);
    document.addEventListener("focusin", enter);
    document.addEventListener("pointerout", (event) => {
        if (!active) return;
        const next = event.relatedTarget;
        if (next instanceof Node && (active.contains(next) || popup?.contains(next))) {
            clearTimeout(closeTimer);
            return;
        }
        clearTimeout(closeTimer);
        closeTimer = setTimeout(close, 100);
    });
    document.addEventListener("focusout", (event) => {
        if (event.target === active) close();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") close();
    });
    document.addEventListener("click", close, true);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("docs:page-shown", close);
}
