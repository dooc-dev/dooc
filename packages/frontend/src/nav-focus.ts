/** Reflect explicit navigation or the reading position within the user's open branches. */
export const focusNavTree = (
    root: HTMLElement | null,
    target?: string | HTMLAnchorElement,
    reading = false,
): void => {
    if (!root) return;
    const selected = typeof target === "object" ? target : undefined;
    let href = typeof target === "string" ? target : selected?.href;
    if (href !== undefined) {
        if (reading) root.dataset.readingHref = href;
        else delete root.dataset.readingHref;
    }
    const following = root.dataset.readingHref;
    href ??= following;
    if (selected) {
        for (const link of document.querySelectorAll(
            "#site-title.cur, #nav-groups .nav-row > a.cur",
        )) {
            if (link === selected) continue;
            link.classList.remove("cur");
            link.removeAttribute("aria-current");
        }
        selected.classList.add("cur");
        selected.setAttribute("aria-current", "page");
    } else if (href !== undefined) {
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
            if (current && !following)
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
    const documentList = root.querySelector<HTMLElement>("#nav-docs");
    let visible = current;
    if (following) {
        visible = documentList?.hidden
            ? undefined
            : (path.find((item) => !item.classList.contains("open")) ?? current);
    }
    const row = visible?.querySelector<HTMLElement>(":scope > .nav-row");
    const marker = following
        ? (row?.querySelector("a") ?? document.getElementById("site-title"))
        : null;
    const previous = document.querySelector("#sidebar [data-reading-current]");
    if (previous !== marker) {
        previous?.removeAttribute("data-reading-current");
        if (previous?.getAttribute("aria-current") === "location")
            previous.removeAttribute("aria-current");
        marker?.setAttribute("data-reading-current", "");
    }
    if (marker && !marker.classList.contains("cur"))
        marker.setAttribute("aria-current", "location");
    const id = visible?.dataset.docId ?? "";
    const focusChanged = root.dataset.focusedDoc !== id;
    if (focusChanged) {
        root.dataset.focusedDoc = id;
        row?.scrollIntoView({
            block: "nearest",
            behavior:
                reading && !matchMedia("(prefers-reduced-motion: reduce)").matches
                    ? "smooth"
                    : "instant",
        });
    }
    // Scroll tracking only changes the selection. Disclosures and resize update tree geometry.
    if (reading) return;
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
    if (!following && focusChanged) for (const item of ancestors) item.classList.add("open");
    const preview = root.querySelector(".nav-drop-preview");
    for (const item of items) {
        const list = item.querySelector<HTMLElement>(":scope > .nav-list");
        if (list)
            list.inert = !item.classList.contains("open") && !(preview && list.contains(preview));
    }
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
