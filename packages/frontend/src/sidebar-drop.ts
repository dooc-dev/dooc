export interface SidebarDrop {
    list: HTMLElement;
    before: Element | null;
    zone: "before" | "after" | "into";
    parent?: string;
    sibling?: string;
    index: number;
}

/** Shared with the page renderer's inline reorder handler. */
export function createSidebarDropPreview(pageIcon: string) {
    const rows: { item: HTMLElement; label: HTMLElement }[] = [];
    let active: SidebarDrop | undefined;
    let lastX: number;
    let lastY: number;
    let lastScroll: number;

    const destination = (event: DragEvent, dragged?: Element): SidebarDrop | undefined => {
        const target = event.target;
        if (!(target instanceof Element) || !target.closest("#nav-docs, #sidebar-head")) return;
        const root = document.getElementById("nav-docs");
        if (!root) return;
        // Inserting rows can change the hit target underneath a stationary pointer.
        const stationary =
            event.clientX === lastX && event.clientY === lastY && root.scrollTop === lastScroll;
        lastX = event.clientX;
        lastY = event.clientY;
        lastScroll = root.scrollTop;
        if (
            active?.list.isConnected &&
            (!active.before || active.before.parentElement === active.list) &&
            (target.closest(".nav-drop-preview") || stationary)
        )
            return active;
        const row = target.closest<HTMLElement>("#nav-docs .nav-row");
        const item = row?.parentElement;
        let list = root;
        let zone: SidebarDrop["zone"] = "after";
        let sibling: string | undefined;
        if (row && !item?.classList.contains("nav-placeholder")) {
            if (!item?.dataset.docId || dragged?.contains(item)) return;
            const bounds = row.getBoundingClientRect();
            const fraction = (event.clientY - bounds.top) / bounds.height;
            zone = fraction < 0.25 ? "before" : fraction > 0.75 ? "after" : "into";
            const parentList =
                zone === "into"
                    ? item.querySelector<HTMLElement>(":scope > .nav-list")
                    : item.parentElement;
            if (
                !parentList ||
                (parentList !== root &&
                    !parentList.parentElement?.querySelector(':scope > .nav-row[draggable="true"]'))
            )
                return;
            list = parentList;
            if (zone !== "into") sibling = item.dataset.docId;
        }
        const entries = [...list.children].filter((node) => node.hasAttribute("data-doc-id"));
        const position =
            sibling && item ? entries.indexOf(item) + Number(zone === "after") : entries.length;
        return {
            list,
            before: entries[position] ?? list.querySelector(":scope > .nav-placeholder"),
            zone,
            parent: list.dataset.parent || undefined,
            sibling,
            index: entries.slice(0, position).filter((node) => node !== dragged).length,
        };
    };

    const syncBranches = (list?: HTMLElement) => {
        const preview = rows[0]?.item;
        while (list?.classList.contains("nav-tree")) {
            list.inert =
                !list.parentElement?.classList.contains("open") &&
                !(preview && list.contains(preview));
            list = list.parentElement?.parentElement ?? undefined;
        }
    };
    const clear = () => {
        if (!active) return;
        for (const { item } of rows) item.remove();
        rows.length = 0;
        syncBranches(active.list);
        active = undefined;
        document.dispatchEvent(new Event("docs:sidebar-drop-end"));
    };
    const createRow = (dragged?: Element) => {
        const item = document.createElement("div");
        item.className = "nav-item nav-drop-preview";
        item.setAttribute("aria-hidden", "true");
        const row = document.createElement("div");
        row.className = "nav-row nav-doc-row";
        const icon = document.createElement("span");
        icon.className = "nav-doc-icon";
        const source = dragged?.querySelector(":scope > .nav-row > .nav-doc-icon > :first-child");
        if (source) icon.append(source.cloneNode(true));
        else icon.innerHTML = pageIcon;
        const label = document.createElement("span");
        label.className = "nav-label";
        row.append(icon, label);
        item.append(row);
        return { item, label };
    };
    const show = (drop: SidebarDrop | undefined, titles: string[], dragged?: Element) => {
        if (!drop) return clear();
        const previousList = active?.list;
        while (rows.length > titles.length) rows.pop()?.item.remove();
        let before = drop.before;
        for (let i = titles.length - 1; i >= 0; i--) {
            const row = rows[i] ?? createRow(dragged);
            rows[i] = row;
            const { item, label } = row;
            const title = titles[i] ?? "";
            if (label.textContent !== title) label.textContent = title;
            if (item.parentElement !== drop.list || item.nextElementSibling !== before)
                drop.list.insertBefore(item, before);
            before = item;
        }
        active = drop;
        if (previousList !== drop.list) {
            syncBranches(previousList);
            syncBranches(drop.list);
        }
    };
    const reveal = (drop: SidebarDrop, open?: (id: string, value: boolean) => void) => {
        for (
            let list: HTMLElement | null = drop.list;
            list?.matches(".nav-tree");
            list = list.parentElement?.parentElement ?? null
        )
            if (list.dataset.parent && !list.parentElement?.classList.contains("open"))
                open?.(list.dataset.parent, true);
        if (document.getElementById("nav-docs")?.hidden) open?.("_document", true);
    };
    return { destination, show, clear, reveal };
}
