/** Share collapsed icon gestures between the editor, reader and HTML exports. */
export function mountCollapsedSidebarNavigation(): void {
    const sidebar = document.getElementById("sidebar");
    const toggle = sidebar?.querySelector<HTMLButtonElement>("#sidebar-toggle");
    if (!sidebar || !toggle) return;

    // An item's box includes its children, so a visible connector keeps its parent in motion.
    const groups = sidebar.querySelector("#nav-groups");
    if (groups && typeof IntersectionObserver !== "undefined") {
        const visible = new IntersectionObserver(
            (entries) => {
                for (const entry of entries)
                    entry.target.classList.toggle("nav-in-view", entry.isIntersecting);
            },
            { root: groups },
        );
        const watch = (node: Node, added: boolean) => {
            if (!(node instanceof Element) || !node.matches(".nav-list, .nav-item")) return;
            const track = (item: Element) => {
                if (added) visible.observe(item);
                else visible.unobserve(item);
            };
            if (node.matches(".nav-item")) track(node);
            for (const item of node.querySelectorAll(".nav-item")) track(item);
        };
        for (const item of groups.querySelectorAll("#nav-docs .nav-item")) visible.observe(item);
        new MutationObserver((changes) => {
            for (const change of changes) {
                for (const node of change.removedNodes) watch(node, false);
                for (const node of change.addedNodes) watch(node, true);
            }
        }).observe(groups, { childList: true, subtree: true });
    }

    // Navigation refreshes can replace the language selector or the entire row.
    const displayAt = (target: EventTarget | null) =>
        target instanceof Element ? target.closest<HTMLElement>("#sidebar-display") : null;
    const dismissDisplay = () =>
        sidebar.querySelector("#sidebar-display[data-open]")?.removeAttribute("data-open");
    sidebar.addEventListener("pointerover", (event) => {
        if (
            event.pointerType !== "touch" &&
            !event.buttons &&
            document.body.classList.contains("sidebar-closed")
        )
            displayAt(event.target)?.setAttribute("data-open", "");
    });
    sidebar.addEventListener("pointerout", (event) => {
        if (
            event.pointerType !== "touch" &&
            displayAt(event.target) &&
            !displayAt(event.relatedTarget)
        )
            dismissDisplay();
    });
    // Replacing the hovered icon loses its pointerout, and a closed menu returns focus to the row.
    document.addEventListener(
        "pointermove",
        (event) => {
            if (event.pointerType === "touch" || displayAt(event.target)) return;
            dismissDisplay();
            const focused = document.activeElement;
            if (
                focused instanceof HTMLElement &&
                document.body.classList.contains("sidebar-closed") &&
                displayAt(focused)?.querySelector('[aria-expanded="true"]') === null
            )
                focused.blur();
        },
        true,
    );
    document.addEventListener(
        "pointerdown",
        (event) => {
            if (!displayAt(event.target)) dismissDisplay();
        },
        true,
    );
    sidebar.addEventListener("keydown", (event) => {
        if (event.key === "Escape") dismissDisplay();
    });
    toggle.addEventListener("click", dismissDisplay);
    window.addEventListener("blur", dismissDisplay);

    let expandTimer: number | undefined;
    let touch = false;
    const cancelExpand = () => window.clearTimeout(expandTimer);
    const handle = (event: MouseEvent) => {
        const target = event.target;
        const display = displayAt(target);
        if (
            touch &&
            display &&
            !display.hasAttribute("data-open") &&
            document.body.classList.contains("sidebar-closed") &&
            event.isTrusted &&
            event.detail
        ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            display.setAttribute("data-open", "");
            return;
        }
        if (
            !(target instanceof Element) ||
            !sidebar.contains(target) ||
            !document.body.classList.contains("sidebar-closed") ||
            touch ||
            !event.isTrusted ||
            event.detail === 0 ||
            event.button !== 0 ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey
        )
            return;

        const control = target.closest("button, input, select, textarea");
        if (control && control !== toggle) return;
        const link =
            control === toggle
                ? sidebar.querySelector<HTMLAnchorElement>("#site-title[href]")
                : target.closest(".nav-row")?.querySelector<HTMLAnchorElement>(":scope > a[href]");
        if (!link) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelExpand();
        if (event.type === "dblclick") {
            link.click();
        } else if (event.detail === 1) {
            expandTimer = window.setTimeout(() => {
                if (toggle.isConnected && document.body.classList.contains("sidebar-closed"))
                    toggle.click();
            }, 500);
        }
    };
    // A second press can start inside the double-click interval and end after it.
    sidebar.addEventListener("pointerdown", (event) => {
        touch = event.pointerType === "touch";
        cancelExpand();
    });
    toggle.addEventListener("click", cancelExpand);
    window.addEventListener("blur", cancelExpand);
    window.addEventListener("click", handle, true);
    window.addEventListener("dblclick", handle, true);
}
