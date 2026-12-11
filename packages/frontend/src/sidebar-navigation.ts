/** Share collapsed icon gestures between the editor, reader and HTML exports. */
export function mountCollapsedSidebarNavigation(): void {
    const sidebar = document.getElementById("sidebar");
    const toggle = sidebar?.querySelector<HTMLButtonElement>("#sidebar-toggle");
    if (!sidebar || !toggle) return;

    let expandTimer: number | undefined;
    let touch = false;
    const cancelExpand = () => window.clearTimeout(expandTimer);
    const handle = (event: MouseEvent) => {
        const target = event.target;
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
