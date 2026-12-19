import type { GitChange, GitDiffSide } from "../../workspace/src/git-types.js";
import { button, element, gitIcon } from "./git-controls.js";
import { showPatch } from "./git-patch.js";
import { t } from "./i18n.js";

const groupNames = { conflicts: "Conflicts", unstaged: "Unstaged", staged: "Staged" } as const;
type Group = keyof typeof groupNames;
type FileGroups = Record<Group, GitChange[]>;
export interface GitFileView {
    filter: string;
    expanded?: string;
    limits: Partial<Record<Group, number>>;
}

export const groupChanges = (changes: GitChange[]): FileGroups => {
    const groups: FileGroups = { conflicts: [], unstaged: [], staged: [] };
    for (const file of changes) {
        const xy = file.index + file.worktree;
        if (xy.includes("U") || xy === "AA" || xy === "DD") groups.conflicts.push(file);
        else {
            if (file.worktree !== " ") groups.unstaged.push(file);
            if (file.index !== " " && file.index !== "?") groups.staged.push(file);
        }
    }
    return groups;
};

const statusNames: Record<string, string> = {
    "?": "Untracked",
    A: "Added",
    C: "Copied",
    D: "Deleted",
    M: "Modified",
    R: "Renamed",
    T: "Type changed",
    U: "Conflict",
};

// Keep just the expanded patch for this mounted console. A filter or toolbar redraw
// can move the same node, including an in-flight read, without flashing a placeholder.
export const createPatchPreview = () => {
    let last: { key: string; version: string; node: HTMLElement; diff?: string } | undefined;
    return (
        container: HTMLElement,
        key: string,
        version: string,
        read: () => Promise<{ diff: string }>,
        combined: boolean,
    ) => {
        const previous = last?.key === key ? last : undefined;
        const node = previous?.node ?? element("div");
        container.replaceChildren(node);
        if (previous?.version === version) return;
        const current = { key, version, node, diff: previous?.diff };
        last = current;
        const load = () => {
            node.setAttribute("aria-busy", "true");
            if (current.diff === undefined)
                node.replaceChildren(element("p", "git-hint", t("Loading diff…")));
            void read().then(
                ({ diff }) => {
                    if (last !== current) return;
                    node.removeAttribute("aria-busy");
                    if (diff === current.diff) return;
                    current.diff = diff;
                    showPatch(node, diff);
                    if (combined)
                        node.prepend(
                            element(
                                "p",
                                "git-hint",
                                t("This workspace returns staged and unstaged changes together."),
                            ),
                        );
                },
                (error) => {
                    if (last !== current) return;
                    node.removeAttribute("aria-busy");
                    current.diff = undefined;
                    node.replaceChildren(
                        element(
                            "p",
                            "git-error",
                            error instanceof Error ? error.message : String(error),
                        ),
                        button("Retry", load),
                    );
                },
            );
        };
        load();
    };
};

export const gitFiles = (
    groups: FileGroups,
    view: GitFileView,
    viewId: string,
    readDiff: (path: string, side: GitDiffSide) => Promise<{ diff: string }>,
    stage: (action: "stage" | "unstage", path: string) => void,
    showPreview: ReturnType<typeof createPatchPreview>,
    version: string,
    scopedDiff: boolean,
    toolbar: HTMLElement,
) => {
    const files = element("section", "git-files");
    files.setAttribute("aria-label", t("Changed files"));
    if (!groups.conflicts.length && !groups.staged.length && !groups.unstaged.length) {
        view.filter = "";
        view.expanded = undefined;
        files.append(element("p", "git-clean", t("Working tree clean")));
        return files;
    }
    const search = element("label", "git-search");
    const filter = element("input");
    filter.type = "search";
    filter.placeholder = t("Filter by path");
    filter.setAttribute("aria-label", t("Filter by path"));
    filter.dataset.gitFocus = "Filter by path";
    filter.value = view.filter;
    search.append(gitIcon("Search files"), filter);
    toolbar.append(search);
    const list = element("div", "git-groups");
    files.append(list);
    const names = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const entries of Object.values(groups)) {
        for (const { path } of entries) {
            const name = path.slice(path.lastIndexOf("/") + 1);
            if (names.has(name) && names.get(name) !== path) ambiguous.add(name);
            names.set(name, path);
        }
    }

    const draw = (restoreMore?: Group) => {
        list.replaceChildren();
        const query = view.filter.trim().toLowerCase();
        let matches = 0,
            sequence = 0;
        let closePreview: (() => void) | undefined;
        for (const group of ["conflicts", "unstaged", "staged"] as const) {
            const entries = groups[group];
            const found = query
                ? entries.filter((file) => file.path.toLowerCase().includes(query))
                : entries;
            if (!found.length) continue;
            matches += found.length;
            const section = element("section", "git-group");
            section.dataset.group = group;
            section.setAttribute("aria-label", t(groupNames[group]));
            const title = element("h2", "git-group-title", t(groupNames[group]));
            title.append(
                element(
                    "span",
                    "git-count",
                    query ? `${found.length} / ${entries.length}` : String(entries.length),
                ),
            );
            section.append(title);
            list.append(section);
            const limit = view.limits[group] ?? 50;
            for (const [index, file] of found.slice(0, limit).entries()) {
                const side = group === "staged" ? "staged" : "unstaged";
                const status =
                    group === "conflicts" ? "U" : side === "staged" ? file.index : file.worktree;
                const key = `${group}:${file.path}`;
                const row = element("div", "git-file");
                row.dataset.gitKey = key;
                const open = element("button", "git-file-open");
                open.type = "button";
                open.dataset.gitFocus = `diff:${file.path}`;
                const name = element("span", "git-file-path");
                const slash = file.path.lastIndexOf("/");
                const basename = file.path.slice(slash + 1);
                const directory = element(
                    "span",
                    "git-directory",
                    slash < 0 ? "." : file.path.slice(0, slash),
                );
                directory.hidden = !ambiguous.has(basename);
                name.append(element("span", "git-filename", basename), directory);
                const label = element(
                    "span",
                    "git-file-status",
                    t(statusNames[status] ?? "Changed"),
                );
                label.dataset.status = status;
                label.hidden = status === "M";
                open.title = `${file.path} · ${label.textContent}`;
                open.append(name, label);
                open.setAttribute(
                    "aria-label",
                    [
                        t("View diff for {path}", { path: file.path }),
                        t(groupNames[group]),
                        label.textContent,
                    ].join(" · "),
                );
                const action = side === "staged" ? "unstage" : "stage";
                const change = button(
                    group === "conflicts"
                        ? "Mark resolved"
                        : side === "staged"
                          ? "Unstage"
                          : "Stage",
                    () => stage(action, file.path),
                    false,
                    group !== "conflicts",
                );
                change.title = `${change.title} · ${file.path}`;
                change.setAttribute("aria-label", change.title);
                change.dataset.gitFocus = `stage:${file.path}`;
                const preview = element("div", "git-patch");
                preview.id = `${viewId}-diff-${++sequence}`;
                preview.hidden = true;
                open.setAttribute("aria-controls", preview.id);
                open.setAttribute("aria-expanded", "false");
                const expand = () => {
                    closePreview?.();
                    view.expanded = key;
                    directory.hidden = slash < 0 && !ambiguous.has(basename);
                    label.hidden = false;
                    open.setAttribute("aria-expanded", "true");
                    preview.hidden = false;
                    const combined =
                        !scopedDiff &&
                        file.index !== " " &&
                        file.index !== "?" &&
                        file.worktree !== " ";
                    showPreview(
                        preview,
                        JSON.stringify([key, combined]),
                        version,
                        () => readDiff(file.path, side),
                        combined,
                    );
                    closePreview = () => {
                        open.setAttribute("aria-expanded", "false");
                        preview.hidden = true;
                        preview.replaceChildren();
                        directory.hidden = !ambiguous.has(basename);
                        label.hidden = status === "M";
                        view.expanded = undefined;
                        closePreview = undefined;
                    };
                };
                open.onclick = () => (preview.hidden ? expand() : closePreview?.());
                row.append(open, change, preview);
                section.append(row);
                if (view.expanded === key) expand();
                if (restoreMore === group && index === limit - 50) open.focus();
            }
            if (found.length > limit) {
                const more = button("Show more files", () => {
                    view.limits[group] = limit + 50;
                    draw(group);
                });
                more.className += " git-more";
                section.append(more);
            }
        }
        if (!matches)
            list.append(
                element("p", "git-hint", t("No matching files")),
                button("Clear filter", () => {
                    filter.value = "";
                    filter.oninput?.(new Event("input"));
                    filter.focus();
                }),
            );
    };
    filter.oninput = () => {
        view.filter = filter.value;
        view.limits = {};
        draw();
    };
    draw();
    return files;
};
