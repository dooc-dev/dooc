import type { BranchChange } from "../../workspace/src/git-conflicts.js";
import type { GitReviewFiles } from "../../workspace/src/git-types.js";
import { element, gitIcon, gitLabel } from "./git-controls.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";

export type ReviewLocation =
    | BranchChange
    | ({ kind: "review"; page: number } & GitReviewFiles["files"][number])
    | { kind: "conflict"; path: string; from: number; line?: number };

const kinds = ["new", "conflict", "updated", "deleted"] as const;
const labels = {
    new: "New files",
    conflict: "Conflict",
    updated: "Updated files",
    deleted: "Deleted",
};

const iconButton = (name: string) => {
    const button = element("button", "pbtn");
    button.type = "button";
    button.dataset.i18nTitle = button.dataset.i18nAriaLabel = name;
    button.title = t(name);
    button.setAttribute("aria-label", button.title);
    button.append(gitIcon(name), gitLabel(name === "Next change" ? "Next" : "Previous"));
    return button;
};

export const createBranchPager = (
    workspace: string,
    open: (spot: ReviewLocation | undefined, focus: boolean) => void,
) => {
    const pager = element("div", "merge-pager");
    const previous = iconButton("Previous change");
    const next = iconButton("Next change");
    const position = element("div", "merge-position");
    const page = element("select");
    page.id = `merge-page-${encodeURIComponent(workspace)}`;
    page.setAttribute("aria-label", t("Change position"));
    page.dataset.i18nAriaLabel = "Change position";
    page.dataset.placeholder = "";
    const denominator = element("span");
    denominator.setAttribute("aria-hidden", "true");
    position.append(page, denominator);
    pager.append(previous, position, next);

    // The filters share the list that opens from the position number.
    const menu = element("div", "merge-filter-menu");
    menu.setAttribute("role", "group");
    menu.setAttribute("aria-label", t("Filter changes"));
    menu.dataset.i18nAriaLabel = "Filter changes";
    const filters = kinds.map((kind) => {
        const label = element("label");
        const checkbox = element("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        const count = element("span");
        count.setAttribute("aria-hidden", "true");
        const caption = element("span", "", t(labels[kind]));
        caption.dataset.i18n = labels[kind];
        label.append(checkbox, caption, count);
        menu.append(label);
        return { kind, checkbox, count };
    });

    let all: ReviewLocation[] = [];
    let locations: ReviewLocation[] = [];
    let current = 0;
    const sync = (path: string, cursor: number) => {
        const first = locations.findIndex((spot) => spot.path === path);
        if (first < 0) return;
        current = first;
        for (let i = first + 1; i < locations.length; i++) {
            const spot = locations[i];
            if (!spot || spot.path !== path || spot.kind !== "conflict" || spot.from > cursor)
                break;
            current = i;
        }
        page.selectedIndex = current;
        const description = `${current + 1}/${locations.length} · ${path}`;
        if (page.title !== description) page.title = description;
    };
    const refresh = () => {
        const enabled = new Set(
            filters.filter(({ checkbox }) => checkbox.checked).map(({ kind }) => kind),
        );
        locations = all.filter(({ kind }) => kind === "review" || enabled.has(kind));
        position.classList.toggle("filtered", enabled.size < kinds.length);
        pager.hidden = !all.length;
        previous.disabled = next.disabled = locations.length < 2;
        // The list stays available while filters hide every change, so they can be restored.
        page.disabled = !all.length;
        if (!locations.length) page.title = t("No results");
        if (page.options.length !== locations.length) {
            const options = document.createDocumentFragment();
            for (let i = 1; i <= locations.length; i++)
                options.append(new Option(String(i), String(i)));
            page.replaceChildren(options);
            denominator.textContent = `/${locations.length}`;
            position.style.setProperty("--page-width", `${String(locations.length).length}ch`);
        }
    };
    menu.onchange = () => {
        const selected = locations[current];
        refresh();
        if (selected && locations.includes(selected)) {
            sync(selected.path, selected.kind === "conflict" ? selected.from : 0);
        } else open(locations[0], false);
    };
    previous.onclick = () =>
        open(locations[(current + locations.length - 1) % locations.length], true);
    next.onclick = () => open(locations[(current + 1) % locations.length], true);
    page.onchange = () => open(locations[page.selectedIndex], true);
    const dispose = mountSelectPickers(t, [page], {
        numbered: true,
        minWidth: 220,
        footer: menu,
        renderOption: (item, option) => {
            const spot = locations[Number(option.value) - 1];
            if (!spot) return;
            const label =
                spot.kind === "conflict" && spot.line ? `${spot.path}:${spot.line}` : spot.path;
            item.title = label;
            item.append(element("span", "", label));
        },
    });
    /** Open the change of a file, at a conflict offset when one is given. */
    const show = (path: string, from?: number) => {
        const spot =
            locations.find(
                (item) => item.path === path && item.kind === "conflict" && item.from === from,
            ) ?? locations.find((item) => item.path === path);
        if (spot) open(spot, true);
    };
    return {
        pager,
        sync,
        dispose,
        show,
        /** Whether the location on display is the last one of the review. */
        atEnd: () => locations.length > 0 && current === locations.length - 1,
        /** Open the next location, after the current one, that still needs a decision. */
        seek(pending: (spot: ReviewLocation) => boolean) {
            for (let step = 1; step <= locations.length; step++) {
                const spot = locations[(current + step) % locations.length];
                if (!spot || !pending(spot)) continue;
                open(spot, true);
                return true;
            }
            return false;
        },
        /** Continue with the change that follows a file. */
        after(path: string) {
            const last = locations.findLastIndex((item) => item.path === path);
            const spot = locations[(last + 1) % locations.length];
            if (last >= 0 && spot && spot.path !== path) open(spot, true);
        },
        first: () => open(locations[0], true),
        reset() {
            for (const { checkbox } of filters) checkbox.checked = true;
            all = locations = [];
            current = 0;
        },
        update(spots: ReviewLocation[]) {
            all = spots;
            const totals = { new: 0, conflict: 0, updated: 0, deleted: 0 };
            // Providers give us patches without the local change classifications.
            menu.hidden = spots.every((spot) => spot.kind === "review");
            for (const spot of all) if (spot.kind !== "review") totals[spot.kind]++;
            for (const { kind, count } of filters) count.textContent = String(totals[kind]);
            refresh();
        },
    };
};
