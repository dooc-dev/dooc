/** Self-contained so live previews and standalone HTML share the same navigation. */
export function mountToc(
    doc: Document,
    preparePage?: (link: HTMLAnchorElement) => (() => void) | undefined,
): () => void {
    const owner = doc as Document & { __docsTocDispose?: () => void };
    owner.__docsTocDispose?.();
    const controller = new AbortController();
    const mounted = new Map<
        HTMLElement,
        { article: HTMLElement; update: () => void; dispose: () => void }
    >();
    let sequence = 0;
    let frame = 0;
    const schedule = (): void => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            for (const { update } of mounted.values()) update();
        });
    };
    const resize = new ResizeObserver(schedule);
    const initialize = (): void => {
        for (const [toolbar, { article, dispose }] of mounted)
            if (!toolbar.isConnected || !article.isConnected) {
                dispose();
                resize.unobserve(article);
                mounted.delete(toolbar);
            }
        for (const toolbar of doc.querySelectorAll<HTMLElement>("article > .doc-title")) {
            if (mounted.has(toolbar)) continue;
            const article = toolbar.closest("article");
            if (!article) continue;
            const pane = toolbar.closest<HTMLElement>(".preview-pane");
            const scroller = pane ?? toolbar.closest("main") ?? doc.scrollingElement;
            const header = (
                pane ??
                toolbar.closest("main") ??
                article.parentElement
            )?.querySelector<HTMLElement>(":scope > .pane-actions, :scope > .page-actions");
            const listeners = new AbortController();
            const options = { signal: listeners.signal };
            const controls = header ? doc.createElement("div") : toolbar;
            if (header) {
                controls.className = "page-controls";
                controls.append(...toolbar.childNodes);
                header.prepend(controls);
            }
            // The empty toolbar stays with the article so live updates can retire its controls.
            const state = {
                article,
                update: () => {},
                dispose: () => {
                    listeners.abort();
                    if (controls !== toolbar) {
                        toolbar.append(...controls.childNodes);
                        controls.remove();
                    }
                },
            };
            mounted.set(toolbar, state);
            const download = controls.querySelector<HTMLElement>(".page-download");
            const trigger = download?.querySelector("button");
            const formats = download?.querySelector<HTMLElement>(".page-download-options");
            if (download && trigger && formats) {
                formats.id = `page-formats-${++sequence}`;
                trigger.setAttribute("aria-controls", formats.id);
                const htmlLink = formats.querySelector<HTMLAnchorElement>("a[data-page-html]");
                let releasePage: (() => void) | undefined;
                const release = () => {
                    releasePage?.();
                    releasePage = undefined;
                };
                listeners.signal.addEventListener("abort", release, { once: true });
                const show = (open: boolean) => {
                    if (open && formats.inert && htmlLink) releasePage = preparePage?.(htmlLink);
                    if (!open) release();
                    formats.inert = !open;
                    trigger.setAttribute("aria-expanded", String(open));
                };
                const dismiss = () => {
                    if (formats.contains(doc.activeElement)) trigger.focus({ preventScroll: true });
                    show(false);
                };
                trigger.addEventListener(
                    "pointerenter",
                    (event) => {
                        if (event.pointerType === "mouse") show(true);
                    },
                    options,
                );
                trigger.addEventListener(
                    "focus",
                    () => {
                        if (trigger.matches(":focus-visible")) show(true);
                    },
                    options,
                );
                trigger.addEventListener(
                    "click",
                    (event) => {
                        show(
                            event instanceof PointerEvent && event.pointerType === "touch"
                                ? formats.inert
                                : true,
                        );
                    },
                    options,
                );
                download.addEventListener(
                    "pointerleave",
                    (event) => {
                        if (
                            event.pointerType === "mouse" &&
                            !download.querySelector(":focus-visible")
                        )
                            show(false);
                    },
                    options,
                );
                download.addEventListener(
                    "focusout",
                    (event) => {
                        if (!download.contains(event.relatedTarget as Node | null)) show(false);
                    },
                    options,
                );
                doc.addEventListener(
                    "keydown",
                    (event) => {
                        if (event.key === "Escape" && !formats.inert) dismiss();
                    },
                    options,
                );
                doc.addEventListener(
                    "pointerdown",
                    (event) => {
                        if (!formats.inert && !download.contains(event.target as Node)) show(false);
                    },
                    options,
                );
                download.addEventListener("docs:downloaded", dismiss, options);
            }
            const nav = controls.querySelector<HTMLElement>(".in-toc");
            const button = nav?.querySelector<HTMLButtonElement>(".toc-current");
            const list = nav?.querySelector("ul");
            if (!nav || !button || !list || !scroller) continue;
            list.id = `toc-options-${++sequence}`;
            button.setAttribute("aria-controls", list.id);
            const sections = [...nav.querySelectorAll<HTMLAnchorElement>("[data-toc-target]")]
                .map((link) => ({
                    link,
                    heading: article.querySelector<HTMLElement>(
                        `#${CSS.escape(link.dataset.tocTarget ?? "")}`,
                    ),
                }))
                .filter((section) => section.heading !== null);
            let active: HTMLAnchorElement | undefined;
            const update = (): void => {
                const top =
                    (header?.getBoundingClientRect().bottom ??
                        pane?.getBoundingClientRect().top ??
                        0) + 20;
                let current = sections[0];
                for (const section of sections)
                    if (
                        !section.heading?.closest("[data-section-hidden]") &&
                        (section.heading?.getBoundingClientRect().top ?? Infinity) <= top
                    )
                        current = section;
                if (
                    scroller.scrollTop > 0 &&
                    scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1
                )
                    current = sections.findLast(
                        (section) => !section.heading?.closest("[data-section-hidden]"),
                    );
                if (current?.link === active) return;
                active?.removeAttribute("aria-current");
                active = current?.link;
                if (active) {
                    active.setAttribute("aria-current", "location");
                    button.textContent = button.title = active.textContent ?? "";
                }
            };
            button.addEventListener(
                "click",
                () => {
                    if (list.matches(":popover-open")) {
                        list.hidePopover();
                        return;
                    }
                    const rect = button.getBoundingClientRect();
                    const width = Math.min(240, innerWidth - 16);
                    list.style.width = `${width}px`;
                    list.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
                    list.style.top = `${rect.bottom + 6}px`;
                    list.showPopover();
                    list.scrollTop = Math.max(0, (active?.offsetTop ?? 0) - list.clientHeight / 2);
                    active?.focus({ preventScroll: true });
                },
                options,
            );
            list.addEventListener(
                "toggle",
                () => {
                    button.setAttribute("aria-expanded", String(list.matches(":popover-open")));
                },
                options,
            );
            list.addEventListener(
                "keydown",
                (event) => {
                    const index = sections.findIndex(({ link }) => link === doc.activeElement);
                    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                        event.preventDefault();
                        const next =
                            event.key === "Home"
                                ? 0
                                : event.key === "End"
                                  ? sections.length - 1
                                  : (index +
                                        (event.key === "ArrowDown" ? 1 : sections.length - 1)) %
                                    sections.length;
                        sections[next]?.link.focus();
                    }
                    if (event.key === "Escape") button.focus({ preventScroll: true });
                },
                options,
            );
            list.addEventListener(
                "click",
                (event) => {
                    if (
                        event.button !== 0 ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                    )
                        return;
                    const link = (event.target as Element).closest("[data-toc-target]");
                    const heading = sections.find((section) => section.link === link)?.heading;
                    if (!heading) return;
                    list.hidePopover();
                    button.focus({ preventScroll: true });
                    heading.dispatchEvent(new Event("docs:reveal-section", { bubbles: true }));
                    if (pane) {
                        // Pane activation is asynchronous, so resolve the clicked pane directly.
                        event.preventDefault();
                        heading.scrollIntoView({ block: "start" });
                    }
                },
                options,
            );
            state.update = update;
            resize.observe(article);
        }
        schedule();
    };
    const observer = new MutationObserver(initialize);
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    doc.addEventListener("scroll", schedule, {
        capture: true,
        passive: true,
        signal: controller.signal,
    });
    doc.addEventListener("load", schedule, { capture: true, signal: controller.signal });
    doc.addEventListener("docs:font-change", schedule, { signal: controller.signal });
    window.addEventListener("resize", schedule, { signal: controller.signal });
    initialize();
    const dispose = () => {
        controller.abort();
        observer.disconnect();
        resize.disconnect();
        cancelAnimationFrame(frame);
        for (const { dispose } of mounted.values()) dispose();
        mounted.clear();
    };
    owner.__docsTocDispose = dispose;
    return dispose;
}
