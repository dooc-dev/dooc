export type ReadingNavRoot = HTMLElement & { readingTarget?: HTMLAnchorElement };

/** Project the current page onto the visible document tree. Only explicit navigation reveals ancestors. */
export const focusNavTree = (
    root: ReadingNavRoot | null,
    target?: string | HTMLAnchorElement | null,
    scrolling = false,
    changed?: HTMLElement[],
): HTMLAnchorElement | null => {
    if (!root) return null;
    const sidebar = root.closest("#sidebar");
    const title = sidebar?.querySelector<HTMLAnchorElement>("#site-title") ?? null;
    const marked = [
        ...root.querySelectorAll<HTMLAnchorElement>(".nav-row > a:is(.cur, [aria-current])"),
    ];
    if (title?.matches(".cur, [aria-current]")) marked.push(title);
    const documentList = root.querySelector<HTMLElement>("#nav-docs");
    const linkForPath = (path?: string) => {
        if (!path) return null;
        if (path === documentList?.dataset.readingPath) return title;
        return (
            documentList?.querySelector<HTMLAnchorElement>(
                `[data-reading-path="${CSS.escape(path)}"] > .nav-row > a`,
            ) ?? null
        );
    };
    let selected: HTMLAnchorElement | null;
    if (typeof target === "string") {
        delete root.readingTarget;
        const url = new URL(target, location.href);
        const base = globalThis.__doocClientBase;
        const path = url.hash.startsWith("#/")
            ? url.hash.slice(1).split(/[?#]/)[0]
            : base && url.pathname.startsWith(`${base}/`)
              ? url.pathname.slice(base.length)
              : url.pathname;
        selected =
            (url.origin === location.origin ? linkForPath(path) : null) ??
            [title, ...root.querySelectorAll<HTMLAnchorElement>(".nav-row > a[href]")].find(
                (link) =>
                    link &&
                    link.origin === url.origin &&
                    link.pathname === url.pathname &&
                    (!url.hash.startsWith("#/") || link.hash.split("#")[1]?.split("?")[0] === path),
            ) ??
            null;
    } else if (root.readingTarget?.isConnected) selected = root.readingTarget;
    else if (target !== undefined) selected = target;
    else {
        selected = marked.find((link) => link.classList.contains("cur")) ?? null;
        if (!selected || selected.getAttribute("aria-current") === "location")
            selected = linkForPath(document.body.dataset.documentPath) ?? selected;
    }
    const current = selected?.closest<HTMLElement>(".nav-item[data-doc-id]");
    const path: HTMLElement[] = [];
    for (
        let item = current;
        item;
        item = item.parentElement?.closest<HTMLElement>(".nav-item[data-doc-id]")
    )
        path.unshift(item);

    for (const ancestor of path.slice(0, -1)) {
        // A disclosure without a page link has to reveal its selected descendant.
        if (
            typeof target === "string" ||
            (!scrolling && !ancestor.querySelector(":scope > .nav-row > a"))
        )
            ancestor.classList.add("open");
    }
    const visible = path.find((item) => !item.classList.contains("open")) ?? current;
    const row = visible?.querySelector<HTMLElement>(":scope > .nav-row");
    const marker =
        current && documentList?.hidden
            ? title
            : (row?.querySelector<HTMLAnchorElement>("a") ?? selected);
    for (const link of marked) {
        if (link === marker) continue;
        link.classList.remove("cur");
        link.removeAttribute("aria-current");
    }
    if (marker) {
        marker.classList.add("cur");
        marker.setAttribute("aria-current", marker === selected ? "page" : "location");
    }
    const id = marker?.closest<HTMLElement>(".nav-item")?.dataset.docId ?? "";
    const focusChanged = root.dataset.focusedDoc !== id;
    if (focusChanged) {
        root.dataset.focusedDoc = id;
        if (marker !== title)
            row?.scrollIntoView({
                block: "nearest",
                behavior:
                    scrolling && !matchMedia("(prefers-reduced-motion: reduce)").matches
                        ? "smooth"
                        : "instant",
            });
    }
    if (scrolling && !focusChanged) return selected;
    const rootToggle = documentList
        ? sidebar?.querySelector<HTMLElement>("[data-nav-root-toggle]")
        : null;
    const update = (button: HTMLElement) => {
        const item = button.closest<HTMLElement>(".nav-item");
        const list = item?.querySelector<HTMLElement>(":scope > .nav-list") ?? documentList;
        if (!list) return;
        const open = item ? item.classList.contains("open") : !list.hidden;
        const branches = open && list.querySelector(".nav-tree-toggle");
        const all =
            branches && !list.querySelector(".nav-item:not(.open) > .nav-row > .nav-tree-toggle");
        const expansion = open ? (all ? "all" : "children") : "closed";
        if (button.dataset.expansion !== expansion) button.dataset.expansion = expansion;
        if (button.getAttribute("aria-expanded") !== String(open))
            button.setAttribute("aria-expanded", String(open));
        const action = !open
            ? "Expand children"
            : branches && !all
              ? "Expand all descendants"
              : "Collapse";
        const translate = (window as typeof window & { __docsTranslate?: (key: string) => string })
            .__docsTranslate;
        const title = translate?.(action) ?? action;
        if (button.title !== title) button.title = title;
        const label =
            item?.querySelector(":scope > .nav-row > a")?.textContent ??
            document.getElementById("site-title")?.textContent ??
            "";
        const description = `${title}: ${label.trim()}`;
        if (button.getAttribute("aria-label") !== description)
            button.setAttribute("aria-label", description);
    };
    // A disclosure changes its own subtree and the summaries along the path to the root.
    if (changed) {
        for (const button of changed) {
            const item = button.closest(".nav-item");
            const list = item?.querySelector<HTMLElement>(":scope > .nav-list");
            if (list) list.inert = !item?.classList.contains("open");
            update(button);
        }
        for (
            let item = changed[0]?.closest(".nav-item")?.parentElement?.closest(".nav-item");
            item;
            item = item.parentElement?.closest(".nav-item")
        ) {
            const button = item.querySelector<HTMLElement>(":scope > .nav-row > .nav-tree-toggle");
            if (button) update(button);
        }
        if (rootToggle && rootToggle !== changed[0]) update(rootToggle);
        if (!focusChanged) return selected;
    }

    // Keep the same ancestry while the sidebar moves between its preferred width and the icon rail.
    const width =
        Number.parseFloat(getComputedStyle(root).getPropertyValue("--sidebar-width")) ||
        root.clientWidth;
    if (!width) return selected;
    const displayed = visible && marker !== title ? path.slice(0, path.indexOf(visible) + 1) : [];
    const indent = 48 + Math.max(0, displayed.length - 2) * 29;
    const ancestors = new Set(
        displayed.length > 2 && width < indent + 150 ? displayed.slice(0, -1) : [],
    );
    if (scrolling && !ancestors.size && !root.querySelector(".nav-ancestor")) return selected;
    const items = [...root.querySelectorAll<HTMLElement>(".nav-item[data-doc-id]")];
    for (const item of items) {
        item.classList.toggle("nav-ancestor", ancestors.has(item));
        const list = item.querySelector<HTMLElement>(":scope > .nav-list");
        if (!list) continue;
        const level = Number(item.parentElement?.style.getPropertyValue("--nav-depth") || 1);
        const depth = String(ancestors.has(item) ? 2 : level + 1);
        if (list.style.getPropertyValue("--nav-depth") !== depth)
            list.style.setProperty("--nav-depth", depth);
    }
    if (scrolling || changed) return selected;
    const preview = root.querySelector(".nav-drop-preview");
    for (const item of items) {
        const list = item.querySelector<HTMLElement>(":scope > .nav-list");
        if (!list) continue;
        const inert = !item.classList.contains("open") && !(preview && list.contains(preview));
        if (list.inert !== inert) list.inert = inert;
    }
    if (rootToggle) rootToggle.hidden = !items.length;
    for (const button of root.querySelectorAll<HTMLElement>(".nav-tree-toggle")) update(button);
    if (rootToggle) update(rootToggle);
    return selected;
};
