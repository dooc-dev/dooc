import { tocUrl } from "../../engine/src/core/toc-library.js";
import { t } from "./i18n.js";
import { mountRootPageEditor } from "./root-page-ui.js";
import { mountSidebarRemoval } from "./sidebar-removal.js";
import {
    filterSubformats,
    mountSubformatPageActions,
    restoreSubformatViews,
} from "./subformats-ui.js";

export const restoreResourceFilters = (previous: Element | undefined, next: Element): void => {
    for (const root of next.querySelectorAll<HTMLElement>("[data-subformat-page]"))
        root.dispatchEvent(new Event("change", { bubbles: true }));
    next.querySelector("[data-resource-filter]")?.dispatchEvent(
        new Event("change", { bubbles: true }),
    );
    if (!previous) return;
    restoreSubformatViews(previous, next);
    for (const selector of ["[data-resource-search]", "[data-resource-filter]"]) {
        const before = previous.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
        const after = next.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
        if (!before || !after) continue;
        if (
            after instanceof HTMLSelectElement &&
            ![...after.options].some((option) => option.value === before.value)
        )
            continue;
        after.value = before.value;
        after.dispatchEvent(new Event("change", { bubbles: true }));
    }
};

/** Delegation keeps controls working when the editor replaces a resource page. */
export const mountResourceLibrary = (openSource?: (file: string, line: number) => void): void => {
    if (document.body.classList.contains("edit")) {
        mountSubformatPageActions();
        mountSidebarRemoval();
        mountRootPageEditor();
    }
    const contentsTrees = new WeakMap<HTMLElement, Element>();
    document.addEventListener("change", (event) => {
        const target = event.target;
        if (
            !(target instanceof Element) ||
            !target.matches("[data-toc-source], [data-toc-recursive]")
        )
            return;
        const library = target.closest<HTMLElement>("[data-toc-library]");
        const source = library?.querySelector<HTMLSelectElement>("[data-toc-source]");
        const depth = library?.querySelector<HTMLInputElement>("[data-toc-recursive]");
        const embed = library?.querySelector("code");
        const results = library?.querySelector("[data-toc-results]");
        if (!library || !source || !depth || !embed || !results) return;
        embed.textContent = `![](${tocUrl(source.value, depth.checked)})`;
        const tree = contentsTrees.get(library) ?? results.firstElementChild;
        if (!tree) return;
        contentsTrees.set(library, tree);
        const id = source.selectedOptions[0]?.dataset.page;
        const group = id ? tree.querySelector(`li[data-toc-page="${CSS.escape(id)}"] > ul`) : tree;
        if (group?.tagName !== "UL") {
            results.textContent = t("No child pages");
            return;
        }
        const list = group.cloneNode(true) as HTMLUListElement;
        list.className = "idx";
        list.dataset.library = "toc";
        if (!depth.checked)
            for (const nested of list.querySelectorAll(":scope > li > ul")) nested.remove();
        results.replaceChildren(list);
    });
    document.addEventListener("change", (event) => {
        const select = event.target;
        if (!(select instanceof HTMLSelectElement) || !select.matches("[data-format-path]")) return;
        const link = document.createElement("a");
        link.href = `/_format${select.value ? `/${select.value}` : ""}`;
        link.hidden = true;
        select.after(link);
        link.click();
        link.remove();
    });
    const searchWords = (root: HTMLElement) =>
        root
            .querySelector<HTMLInputElement>("[data-resource-search]")
            ?.value.normalize("NFKC")
            .toLowerCase()
            .trim()
            .split(/\s+/)
            .filter(Boolean) ?? [];
    document.addEventListener("docs:ui-language", () => {
        for (const template of document.querySelectorAll("template[data-subformats]")) {
            const root = template.closest<HTMLElement>(
                "[data-resource-results], [data-subformat-embed]",
            );
            if (root) filterSubformats(root, searchWords(root), openSource);
        }
    });
    const filter = (event: Event): void => {
        const target = event.target;
        if (
            !(target instanceof Element) ||
            !target.matches("[data-resource-search], [data-resource-filter], [data-subformat-page]")
        )
            return;
        // Input already filtered the cards. Rebuilding on blur removes the pressed action before click.
        if (event.type === "change" && event.isTrusted && target.matches("[data-resource-search]"))
            return;
        const root = target.closest<HTMLElement>("[data-resource-results], [data-subformat-embed]");
        if (!root) return;
        const query = searchWords(root);
        const group = root.querySelector<HTMLSelectElement>("[data-resource-filter]")?.value ?? "";
        if (filterSubformats(root, query, openSource)) return;
        let count = 0;
        for (const item of root.querySelectorAll<HTMLElement>("[data-resource-item]")) {
            const text = item.textContent?.normalize("NFKC").toLowerCase() ?? "";
            item.hidden =
                (!!group && item.dataset.resourceGroup !== group) ||
                !query.every((word) => text.includes(word));
            if (!item.hidden) count++;
        }
        const status = root.querySelector("[data-resource-count]");
        if (status) status.textContent = String(count);
        const empty = root.querySelector<HTMLElement>("[data-resource-empty]");
        if (empty) empty.hidden = count > 0;
    };
    document.addEventListener("input", filter);
    document.addEventListener("change", filter);
    for (const select of document.querySelectorAll("[data-resource-filter]"))
        select.dispatchEvent(new Event("change", { bubbles: true }));
    const mountPages = (): void => {
        for (const root of document.querySelectorAll<HTMLElement>("[data-subformat-page]"))
            filterSubformats(root, [], openSource);
    };
    mountPages();
    document.addEventListener("docs:page-shown", mountPages);
    const mountedEmbeds = new WeakSet<HTMLElement>();
    const mountEmbeds = (parent: ParentNode): void => {
        const roots = [...parent.querySelectorAll<HTMLElement>("[data-subformat-embed]")];
        if (parent instanceof HTMLElement && parent.matches("[data-subformat-embed]"))
            roots.unshift(parent);
        for (const root of roots) {
            if (mountedEmbeds.has(root)) continue;
            mountedEmbeds.add(root);
            filterSubformats(root, [], openSource);
        }
    };
    mountEmbeds(document);
    new MutationObserver((changes) => {
        for (const change of changes)
            for (const node of change.addedNodes)
                if (node instanceof HTMLElement) mountEmbeds(node);
    }).observe(document.body, { childList: true, subtree: true });
    // Jumping from a record's "used in" list highlights where the document uses that record.
    let flashing: number | undefined;
    document.addEventListener("click", (event) => {
        const link = (event.target as Element).closest?.(".subformat-reference-list a");
        const file = link?.closest<HTMLElement>("[data-record-file]")?.dataset.recordFile;
        if (!file) return;
        const path = CSS.escape(file);
        const encoded = CSS.escape(file.split("/").map(encodeURIComponent).join("/"));
        clearInterval(flashing);
        let tries = 0;
        flashing = window.setInterval(() => {
            const targets = [
                ...document.querySelectorAll<HTMLElement>(
                    `main .codeblk[title="${path}"], main .subformat-embed [data-record-file="${path}"], main a[href$="${path}"], main a[href$="${encoded}"]`,
                ),
            ].filter((element) => !element.closest("[data-resource-results]"));
            if (!targets.length && ++tries < 50) return;
            clearInterval(flashing);
            targets[0]?.scrollIntoView({ block: "center" });
            for (const element of targets) {
                element.classList.remove("search-flash");
                void element.offsetWidth; // Restart the animation on repeated jumps.
                element.classList.add("search-flash");
                setTimeout(() => element.classList.remove("search-flash"), 2600);
            }
        }, 100);
    });
    if (openSource)
        document.addEventListener("click", (event) => {
            if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
            )
                return;
            const link = (event.target as Element).closest<HTMLAnchorElement>(
                "[data-resource-source]",
            );
            if (!link?.dataset.resourceSource) return;
            event.preventDefault();
            openSource(link.dataset.resourceSource, Number(link.dataset.resourceLine) || 1);
        });
};
