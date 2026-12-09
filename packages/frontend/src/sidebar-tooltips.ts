/** Shared by the loading shell, workspace sidebar and exported readers. */
export function mountSidebarTooltips(): void {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    const tip = document.createElement("div");
    tip.id = "sidebar-tooltip";
    tip.popover = "manual";
    tip.setAttribute("role", "tooltip");
    sidebar.append(tip);

    const collapsed = () => document.body.classList.contains("sidebar-closed");
    const itemAt = (target: EventTarget | null): HTMLElement | null => {
        if (!(target instanceof Element) || !sidebar.contains(target) || !collapsed()) return null;
        // The editor's page icon sits beside the link, inside the same row.
        const row = target.closest(".nav-row");
        return row
            ? row.querySelector(":scope > a, :scope > .nav-create")
            : target.closest(
                  "#sidebar-toggle, .workspace-location, .version-select > input[aria-expanded=false]",
              );
    };
    let active: HTMLElement | null = null;
    let title: string | null = null;
    let description: string | null = null;
    let touch: Touch | undefined;
    let held = false;
    let timer: number | undefined;
    const hide = () => {
        clearTimeout(timer);
        touch = undefined;
        if (!active) return;
        size.disconnect();
        changes.disconnect();
        tip.hidePopover();
        if (title !== null && !active.hasAttribute("title")) active.title = title;
        if (description === null) active.removeAttribute("aria-describedby");
        else active.setAttribute("aria-describedby", description);
        active = null;
    };
    const position = () => {
        if (!active) return;
        if (!collapsed() || !active.isConnected || !active.getClientRects().length) return hide();
        const row = (active.closest(".nav-row") ?? active).getBoundingClientRect();
        tip.style.setProperty("--tip-left", `${sidebar.getBoundingClientRect().right + 6}px`);
        const top = row.top + (row.height - tip.offsetHeight) / 2;
        tip.style.top = `${Math.max(4, Math.min(top, innerHeight - tip.offsetHeight - 4))}px`;
    };
    const size = new ResizeObserver(position);
    const changes = new MutationObserver(hide);
    const show = (item: HTMLElement) => {
        clearTimeout(timer);
        if (!item.isConnected || !collapsed() || item.matches("input[aria-expanded=true]"))
            return hide();
        if (active === item) return;
        if (active) hide();
        const label =
            item.id === "sidebar-toggle"
                ? document.getElementById("site-title")
                : item.querySelector(".nav-label");
        const text = label?.textContent?.trim() || item.title || item.getAttribute("aria-label");
        if (!text) return;
        active = item;
        title = item.getAttribute("title");
        item.removeAttribute("title");
        description = item.getAttribute("aria-describedby");
        item.setAttribute("aria-describedby", [description, tip.id].filter(Boolean).join(" "));
        tip.textContent = text;
        tip.showPopover();
        position();
        size.observe(sidebar);
        size.observe(item);
        changes.observe(item, {
            attributeFilter: ["title"],
            childList: true,
            characterData: true,
            subtree: true,
        });
        if (item.id === "sidebar-toggle" && label)
            changes.observe(label, { childList: true, characterData: true, subtree: true });
    };

    sidebar.addEventListener("pointerover", (event) => {
        if (event.pointerType === "touch" || event.buttons || touch) return;
        if (event.target === tip) clearTimeout(timer);
        const item = itemAt(event.target);
        if (item) show(item);
    });
    sidebar.addEventListener("pointerout", (event) => {
        if (!active || touch || event.pointerType === "touch") return;
        if (event.relatedTarget === tip || itemAt(event.relatedTarget) === active) return;
        clearTimeout(timer);
        if (!active.matches(":focus-visible")) timer = window.setTimeout(hide, 150);
    });
    sidebar.addEventListener("focusin", (event) => {
        if (touch || !(event.target instanceof Element) || !event.target.matches(":focus-visible"))
            return;
        const item = itemAt(event.target);
        if (item) show(item);
        else hide();
    });
    sidebar.addEventListener("focusout", (event) => {
        if (active && itemAt(event.target) === active) hide();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") hide();
    });
    document.addEventListener("click", hide, true);
    sidebar.querySelector("#sidebar-content")?.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);

    document.addEventListener(
        "touchstart",
        (event) => {
            hide();
            held = false;
            const item = itemAt(event.target);
            if (!item || event.touches.length !== 1) return;
            touch = event.touches[0];
            timer = window.setTimeout(() => {
                show(item);
                held = active === item;
            }, 350);
        },
        { passive: true },
    );
    sidebar.addEventListener(
        "touchmove",
        (event) => {
            const point = event.touches[0];
            if (
                touch &&
                point &&
                Math.hypot(point.clientX - touch.clientX, point.clientY - touch.clientY) > 10
            )
                hide();
        },
        { passive: true },
    );
    sidebar.addEventListener(
        "touchend",
        (event) => {
            if (!touch && !held) return;
            clearTimeout(timer);
            // A refresh or scroll can dismiss the title before the held finger lifts.
            if (held) event.preventDefault();
            held = false;
            touch = undefined;
        },
        { passive: false },
    );
    sidebar.addEventListener("touchcancel", hide);
    sidebar.addEventListener("contextmenu", (event) => {
        if (touch) event.preventDefault();
    });
}
