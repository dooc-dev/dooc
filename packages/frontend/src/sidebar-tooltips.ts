/** Shared by the loading shell, workspace sidebar and exported readers. */
export function mountSidebarTooltips(): void {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    const tip = document.createElement("div");
    tip.id = "sidebar-tooltip";
    tip.popover = "manual";
    tip.setAttribute("role", "tooltip");
    const content = document.createElement("span");
    tip.append(content);
    sidebar.append(tip);

    const collapsed = () => document.body.classList.contains("sidebar-closed");
    const disclosure = ".nav-descendant-issues + .nav-tree-toggle";
    const indicators = `.nav-issues, [data-sidebar-tip], ${disclosure}`;
    const itemAt = (target: EventTarget | null): HTMLElement | null => {
        if (!(target instanceof Element) || !sidebar.contains(target)) return null;
        const issues = target.closest<HTMLElement>(indicators);
        if (issues) return issues;
        if (!collapsed()) return null;
        // The editor's page icon sits beside the link, inside the same row.
        const row = target.closest(".nav-row");
        return row
            ? row.querySelector(":scope > a, :scope > .nav-create")
            : target.closest(
                  "#sidebar-toggle, #sidebar-display > .pbtn, .workspace-location, .version-select > input[aria-expanded=false]",
              );
    };
    let active: HTMLElement | null = null;
    let title: string | null = null;
    let description: string | null = null;
    const hide = () => {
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
        if (
            (!collapsed() && !active.matches(indicators)) ||
            !active.isConnected ||
            !active.getClientRects().length
        )
            return hide();
        const row = (active.closest(".nav-row") ?? active).getBoundingClientRect();
        const display = active.closest("#sidebar-display");
        const edge = display ? row.left : sidebar.getBoundingClientRect().right + 8;
        tip.style.setProperty("--tip-left", `${Math.min(edge, Math.max(8, innerWidth - 204))}px`);
        tip.toggleAttribute("data-inset", !!display || innerWidth - edge < 204);
        const center = row.top + row.height / 2;
        const height = tip.getBoundingClientRect().height;
        const preferred = display
            ? row.top >= height + 12
                ? row.top - height - 8
                : row.bottom + 8
            : center - height / 2;
        const top = Math.max(4, Math.min(preferred, innerHeight - height - 4));
        tip.style.top = `${top}px`;
        tip.style.setProperty("--tip-anchor-y", `${center - top}px`);
    };
    const size = new ResizeObserver(position);
    const changes = new MutationObserver(hide);
    const show = (item: HTMLElement) => {
        if (
            !item.isConnected ||
            (!collapsed() && !item.matches(indicators)) ||
            item.matches("input[aria-expanded=true]")
        )
            return hide();
        if (active === item) return;
        if (active) hide();
        const label =
            item.id === "sidebar-toggle"
                ? document.getElementById("site-title")
                : item.querySelector(".nav-label");
        let text =
            item.dataset.sidebarTip ||
            label?.textContent?.trim() ||
            item.title ||
            item.getAttribute("aria-label");
        if (collapsed() && item.matches(".nav-issues")) {
            const name = item.parentElement
                ?.querySelector(":scope > #site-title, :scope > a .nav-label")
                ?.textContent?.trim();
            if (name) text = `${name}\n${text}`;
        } else if (collapsed() && !item.matches(indicators)) {
            for (const issues of item.parentElement?.querySelectorAll(":scope > .nav-issues") ?? [])
                text += `\n${issues.getAttribute("aria-label")}`;
        }
        if (!text) return;
        active = item;
        title = item.getAttribute("title");
        item.removeAttribute("title");
        description = item.getAttribute("aria-describedby");
        item.setAttribute("aria-describedby", [description, tip.id].filter(Boolean).join(" "));
        content.textContent = text;
        const summary = item.matches(disclosure) ? item.previousElementSibling : null;
        if (summary) {
            const details = document.createElement("span");
            details.className = "subpage-issues";
            details.textContent = summary.getAttribute("aria-label");
            content.append(details);
        }
        tip.showPopover();
        position();
        size.observe(sidebar);
        size.observe(item);
        size.observe(tip);
        changes.observe(item, {
            attributeFilter: ["title", "aria-label"],
            childList: true,
            characterData: true,
            subtree: true,
        });
        if (summary && item.parentElement) {
            changes.observe(summary, { attributeFilter: ["aria-label"] });
            changes.observe(item.parentElement, { childList: true });
        }
        if (item.id === "sidebar-toggle" && label)
            changes.observe(label, { childList: true, characterData: true, subtree: true });
    };

    sidebar.addEventListener("pointerover", (event) => {
        if (event.pointerType === "touch" || event.buttons) return hide();
        const item = itemAt(event.target);
        if (item) show(item);
    });
    sidebar.addEventListener("pointerout", (event) => {
        if (active && itemAt(event.relatedTarget) !== active) hide();
    });
    sidebar.addEventListener("pointercancel", hide);
    sidebar.addEventListener("focusin", (event) => {
        const item = event.target;
        if (!(item instanceof HTMLElement)) return;
        if (
            item.matches(indicators) ||
            (collapsed() &&
                item.matches("#sidebar-toggle, .nav-row > a") &&
                item.parentElement?.querySelector(":scope > .nav-descendant-issues"))
        )
            show(item);
    });
    sidebar.addEventListener("focusout", hide);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") hide();
    });
    document.addEventListener("click", hide, true);
    sidebar.querySelector("#sidebar-content")?.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);
}
