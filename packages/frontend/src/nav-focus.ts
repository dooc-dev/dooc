/** Keep the selected path open and compress its indentation in narrow trees. */
export const focusNavTree = (root: HTMLElement | null, href?: string): void => {
    if (!root) return;
    if (href !== undefined) {
        const target = new URL(href, location.href);
        for (const link of document.querySelectorAll<HTMLAnchorElement>(
            "#site-title, #nav-groups .nav-row > a[href]",
        )) {
            const url = new URL(link.href, location.href);
            const current =
                url.origin === target.origin &&
                url.pathname === target.pathname &&
                (!target.hash.startsWith("#/") ||
                    url.hash.split("#")[1]?.split("?")[0] ===
                        target.hash.split("#")[1]?.split("?")[0]);
            link.classList.toggle("cur", current);
            if (current) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
            if (current)
                for (
                    let item = link.closest(".nav-item")?.parentElement?.closest(".nav-item");
                    item;
                    item = item.parentElement?.closest(".nav-item")
                )
                    item.classList.add("open");
        }
    }
    const current = root.querySelector(".nav-row > a.cur")?.closest<HTMLElement>("[data-doc-id]");
    const path: HTMLElement[] = [];
    for (
        let item = current;
        item;
        item = item.parentElement?.closest<HTMLElement>("[data-doc-id]")
    ) {
        path.unshift(item);
    }
    // Keep the same ancestry while the sidebar moves between its preferred width and the icon rail.
    const width =
        Number.parseFloat(getComputedStyle(root).getPropertyValue("--sidebar-width")) ||
        root.clientWidth;
    if (!width) return;
    const indent = 48 + Math.max(0, path.length - 2) * 29;
    const ancestors = new Set(path.length > 2 && width < indent + 150 ? path.slice(0, -1) : []);
    const items = [...root.querySelectorAll<HTMLElement>(".nav-item[data-doc-id]")];
    for (const item of items) {
        item.classList.toggle("nav-ancestor", ancestors.has(item));
        const list = item.querySelector<HTMLElement>(":scope > .nav-list");
        if (!list) continue;
        const level = Number(item.parentElement?.style.getPropertyValue("--nav-depth") || 1);
        list.style.setProperty("--nav-depth", String(ancestors.has(item) ? 2 : level + 1));
    }
    const id = current?.dataset.docId ?? "";
    if (root.dataset.focusedDoc !== id) {
        root.dataset.focusedDoc = id;
        for (const item of ancestors) item.classList.add("open");
        current?.querySelector(":scope > .nav-row")?.scrollIntoView({ block: "nearest" });
    }
    const preview = root.querySelector(".nav-drop-preview");
    for (const item of items) {
        const list = item.querySelector<HTMLElement>(":scope > .nav-list");
        if (list)
            list.inert = !item.classList.contains("open") && !(preview && list.contains(preview));
    }
    const documentList = root.querySelector<HTMLElement>("#nav-docs");
    const rootToggle = documentList
        ? document.querySelector<HTMLElement>("[data-nav-root-toggle]")
        : null;
    if (rootToggle) rootToggle.hidden = !documentList?.querySelector(".nav-item[data-doc-id]");
    for (const button of [
        ...root.querySelectorAll<HTMLElement>(".nav-tree-toggle"),
        ...(rootToggle ? [rootToggle] : []),
    ]) {
        const item = button.closest<HTMLElement>(".nav-item");
        const list = item?.querySelector<HTMLElement>(":scope > .nav-list") ?? documentList;
        if (!list) continue;
        const open = item ? item.classList.contains("open") : !list.hidden;
        const branches = [...list.querySelectorAll<HTMLElement>(".nav-item")].filter((child) =>
            child.querySelector(":scope > .nav-row > .nav-tree-toggle"),
        );
        const all =
            branches.length > 0 && branches.every((child) => child.classList.contains("open"));
        button.dataset.expansion = open ? (all ? "all" : "children") : "closed";
        button.setAttribute("aria-expanded", String(open));
        const action = !open
            ? "Expand children"
            : branches.length && !all
              ? "Expand all descendants"
              : "Collapse";
        const translate = (window as typeof window & { __docsTranslate?: (key: string) => string })
            .__docsTranslate;
        button.title = translate?.(action) ?? action;
        const label =
            item?.querySelector(":scope > .nav-row > a")?.textContent ??
            document.getElementById("site-title")?.textContent ??
            "";
        button.setAttribute("aria-label", `${button.title}: ${label.trim()}`);
    }
};
