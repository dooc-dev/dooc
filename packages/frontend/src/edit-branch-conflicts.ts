import { EditorState, type Extension, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumberMarkers, WidgetType } from "@codemirror/view";
import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceConnections } from "../../workspace/src/connection.js";
import {
    type BranchConflicts,
    type ConflictBlock,
    conflictBlocks,
} from "../../workspace/src/git-conflicts.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { createBranchPager, type ReviewLocation } from "./edit-branch-pager.js";
import { confirmDialog, showDialog, showNotice } from "./edit-dialog.js";
import { issueLines } from "./edit-issue-lines.js";
import { editorSetup } from "./edit-setup.js";
import { element, gitIcon } from "./git-controls.js";
import { showPatch } from "./git-patch.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";

const control = (label: string, action: () => void, caption = label) => {
    const button = element("button", "", caption);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.onclick = action;
    return button;
};

interface BranchChoice {
    name: string;
    date?: string;
}

type BranchChoices = { current: BranchChoice; incoming: BranchChoice };

class Choices extends WidgetType {
    constructor(
        readonly block: ConflictBlock,
        readonly branches: BranchChoices,
    ) {
        super();
    }
    toDOM(view: EditorView) {
        const { from, to, current, incoming } = this.block;
        const actions = element("div", "merge-choices");
        const choose = (insert: string) => () => {
            view.dispatch({
                changes: { from, to, insert: insert.replaceAll("\n", view.state.lineBreak) },
                selection: { anchor: from },
                scrollIntoView: true,
            });
            view.focus();
        };
        for (const side of ["current", "incoming"] as const) {
            const { name, date } = this.branches[side];
            const timestamp = date?.replace("T", " ");
            const branch = timestamp ? `${name} ${timestamp}` : name;
            const button = control(t("Use {branch}", { branch }), choose(this.block[side]), "");
            button.dataset.branch = branch;
            button.append(element("bdi", "merge-branch", name));
            if (date) {
                const time = element("time", "", timestamp);
                time.dateTime = date;
                button.append(time);
            }
            actions.append(button);
        }
        const both = control(t("Keep both"), choose(current + incoming));
        both.dataset.i18n = both.dataset.i18nTitle = both.dataset.i18nAriaLabel = "Keep both";
        actions.append(both);
        return actions;
    }
}

const inspect = (state: EditorState, branches: BranchChoices) => {
    const { blocks, incomplete } = conflictBlocks(state.doc.toString());
    const marks: ReturnType<Decoration["range"]>[] = [];
    for (const block of blocks) {
        marks.push(
            Decoration.widget({
                widget: new Choices(block, branches),
                block: true,
                side: -1,
            }).range(block.from),
        );
        for (let pos = block.from; pos <= block.end; pos = state.doc.lineAt(pos).to + 1) {
            const side = pos < block.middle ? "current" : "incoming";
            const marker = pos === block.from || pos === block.middle || pos === block.end;
            marks.push(
                Decoration.line({ class: `merge-${side}${marker ? " merge-marker" : ""}` }).range(
                    pos,
                ),
            );
        }
    }
    const lines = blocks.flatMap(({ from, middle, end }) =>
        [from, middle, end].map((offset) => state.doc.lineAt(offset).number),
    );
    if (incomplete) {
        for (let i = 1; i <= state.doc.lines; i++) {
            if (/^(?:<{7}|={7}|>{7}|\|{7})(?: |$)/.test(state.doc.line(i).text)) lines.push(i);
        }
    }
    return {
        blocks,
        incomplete,
        marks: Decoration.set(marks, true),
        gutter: issueLines(state, lines),
    };
};
const conflictField = (branches: BranchChoices) =>
    StateField.define<ReturnType<typeof inspect>>({
        create: (state) => inspect(state, branches),
        update: (value, tr) => (tr.docChanged ? inspect(tr.state, branches) : value),
        provide: (field) => [
            EditorView.decorations.from(field, (value) => value.marks),
            lineNumberMarkers.from(field, (value) => value.gutter),
        ],
    });

// Saved browser branches live in separate workers. Read the sibling's committed objects again
// on application so an update to either branch invalidates the review.
const mergeSource = async (workspace: string, branch: string) => {
    const connection = workspaceConnection(workspace);
    if (!connection?.branches) return;
    const sibling = workspaceConnections().find(
        (item) => item.family === connection.family && item.branch === branch && !item.readOnly,
    );
    const source =
        sibling ??
        (connection.branches.includes(branch) ? await connection.openBranch?.(branch) : undefined);
    return source?.client.request("workspaces", { action: "mergeSource" });
};

interface Review {
    panel: HTMLElement;
    header: HTMLElement;
    incoming: HTMLSelectElement;
    counts: Map<string, number>;
    dirty: boolean;
}
const reviews = new Map<string, Review>();
export const syncIncomingBranches = (
    workspace: string,
    branches: string[],
    defaultBranch?: string,
) => {
    const incoming = reviews.get(workspace)?.incoming;
    if (!incoming) return;
    const selected = incoming.value;
    const choices = new Set(branches);
    // Keep a pending review intact even if its source ref disappears.
    if (selected) choices.add(selected);
    for (const option of [...incoming.options]) {
        if (option.value && !choices.delete(option.value)) option.remove();
    }
    for (const branch of choices) incoming.add(new Option(branch, branch));
    for (const option of incoming.options) {
        if (option.value && option.value === defaultBranch) option.dataset.defaultBranch = "true";
        else delete option.dataset.defaultBranch;
    }
    if (!selected) incoming.selectedIndex = -1;
};
export const reviewConflicts = (workspace: string) => reviews.get(workspace)?.counts;
export const hasConflictDraft = () => [...reviews.values()].some((review) => review.dirty);
export const syncConflictPanels = (active?: string) => {
    for (const [workspace, { panel, header }] of reviews)
        panel.hidden = header.hidden = workspace !== active;
};

interface ConflictEditor {
    workspace: string;
    theme: Extension;
    currentFile: () => string;
    canApply: () => boolean;
    onDirty: () => void;
    onIssues: () => void;
    onApplied: () => void;
}

export const openBranchConflicts = (
    {
        target,
        branches,
        preferred,
        defaultBranch,
    }: { target: string; branches: string[]; preferred?: string; defaultBranch?: string },
    { workspace, theme, currentFile, canApply, onDirty, onIssues, onApplied }: ConflictEditor,
) => {
    const existing = reviews.get(workspace);
    if (existing) {
        syncIncomingBranches(workspace, branches, defaultBranch);
        existing.header.querySelector("input")?.focus();
        return;
    }
    const client = pageWorkspace(workspace);
    const panel = element("section", "branch-conflicts");
    panel.setAttribute("aria-label", t("Check branch conflicts"));
    panel.dataset.i18nAriaLabel = "Check branch conflicts";
    const header = element("div", "merge-comparison");
    const direction = gitIcon("Incoming");
    direction.title = `${t("Target branch")} · ${target}`;
    const incoming = element("select");
    incoming.id = `merge-branch-${encodeURIComponent(workspace)}`;
    incoming.setAttribute("aria-label", t("Incoming branch"));
    incoming.dataset.i18nAriaLabel = "Incoming branch";
    incoming.dataset.placeholder = t("Incoming branch");
    const removeComparison = new Option(t("Remove comparison"), "");
    removeComparison.dataset.i18n = "Remove comparison";
    incoming.add(removeComparison);
    const review: Review = { panel, header, incoming, counts: new Map(), dirty: false };
    reviews.set(workspace, review);
    syncIncomingBranches(workspace, branches, defaultBranch);
    incoming.value = preferred && branches.includes(preferred) ? preferred : (branches[0] ?? "");
    const summary = control(
        t("Branch diff"),
        () => {
            const diff = preview?.diff;
            if (!diff) return;
            const body = element("div", "branch-diff-preview");
            const patch = element("div");
            showPatch(
                patch,
                diff.patch || (diff.limited ? "File too large to preview" : ""),
                diff.changes.some(
                    (change) => change.truncated || (change.start === undefined && !change.binary),
                ),
            );
            body.append(element("div", "", summary.title), patch);
            void showDialog(`${target} ← ${branch}`, body, [{ value: "", label: t("Close") }]);
        },
        "",
    );
    summary.className = "merge-diff";
    summary.dataset.i18nAriaLabel = "Branch diff";
    summary.hidden = true;
    const toolbar = element("div", "merge-tools");
    toolbar.hidden = true;
    toolbar.setAttribute("role", "group");
    const remaining = element("span", "merge-count");
    const fileDiff = element("div", "merge-file-diff");
    const fileHeading = element("div", "merge-file-heading");
    const filePatch = element("div", "merge-file-patch");
    fileDiff.append(fileHeading, filePatch);
    const editor = element("div", "merge-editor");
    const unsupported = element("p", "merge-unsupported");
    unsupported.dataset.i18n =
        "Resolve this file with Git. Only text conflicts can be edited here.";
    unsupported.textContent = t(unsupported.dataset.i18n);
    let conflicts: ReturnType<typeof conflictField>;
    let view: EditorView | undefined;
    let version = "";
    let preview: BranchConflicts | undefined;
    let directory = "";
    let selected = "";
    let branch = incoming.value;
    let busy = false;
    let clean = false;
    const states = new Map<string, EditorState>();
    const pager = createBranchPager(workspace, (spot, focus) => {
        selected = spot?.path ?? "";
        const state = states.get(selected);
        editor.hidden = !state;
        unsupported.hidden = spot?.kind !== "conflict" || !!state;
        fileDiff.hidden = spot?.kind === "conflict";
        if (!fileDiff.hidden) fileDiff.scrollTo(0, 0);
        if (spot?.kind === "conflict") {
            if (state) {
                if (!view) view = new EditorView({ state, parent: editor });
                else if (view.state !== state) view.setState(state);
                view.dispatch({
                    selection: { anchor: spot.from },
                    effects: EditorView.scrollIntoView(spot.from, { y: "center" }),
                });
                if (focus) view.focus();
            }
        } else if (spot) {
            fileHeading.textContent = spot.path;
            const patch =
                spot.start === undefined
                    ? undefined
                    : preview?.diff?.patch.slice(spot.start, spot.end);
            showPatch(
                filePatch,
                spot.binary ? "Binary file" : (patch ?? "File too large to preview"),
                spot.truncated,
            );
        } else {
            fileHeading.textContent = t("No results");
            filePatch.replaceChildren();
        }
        syncPosition();
    });
    const reset = () => {
        view?.destroy();
        view = undefined;
        states.clear();
        pager.reset();
        review.counts.clear();
        onIssues();
        preview = undefined;
        selected = "";
        toolbar.hidden = true;
        summary.hidden = true;
        panel.remove();
        review.dirty = false;
        onDirty();
    };
    const discard = async () =>
        !review.dirty ||
        (await confirmDialog(t("Discard your conflict resolutions?"), t("Discard changes"), true));
    const close = () => {
        reviews.delete(workspace);
        document.removeEventListener("docs:ui-language", localize);
        disposePickers();
        pager.dispose();
        header.remove();
        document
            .querySelector<HTMLInputElement>('.workspace-select[data-active="true"] input')
            ?.focus();
    };
    const submit = control(t("Merge and stage"), () => apply(), "✓");
    submit.className = "pbtn";
    const syncPosition = () => pager.sync(selected, states.get(selected)?.selection.main.head ?? 0);
    const update = () => {
        const diff = preview?.diff;
        if (diff?.files)
            summary.title = t("{files} files · {added} additions · {removed} deletions", {
                files: diff.files,
                added: diff.additions,
                removed: diff.deletions,
            });
        let total = 0;
        let incomplete = false;
        let blocked = false;
        review.counts.clear();
        const locations: ReviewLocation[] = [];
        for (const { path } of preview?.files ?? []) {
            const state = states.get(path);
            const data = state?.field(conflicts);
            if (data?.blocks.length) {
                for (const { from } of data.blocks)
                    locations.push({
                        kind: "conflict",
                        path,
                        from,
                        line: state?.doc.lineAt(from).number,
                    });
            } else {
                // Resolved drafts and unsupported files must remain reachable.
                locations.push({ kind: "conflict", path, from: state?.selection.main.head ?? 0 });
            }
            incomplete ||= !!data?.incomplete;
            blocked ||= !data;
            const unresolved = (data?.blocks.length ?? 0) + (!data || data.incomplete ? 1 : 0);
            if (unresolved) {
                total += unresolved;
                review.counts.set(
                    path.startsWith(directory) ? path.slice(directory.length) : path,
                    unresolved,
                );
            }
        }
        remaining.hidden = total > 0;
        if (!total && clean && !preview?.alreadyMerged) remaining.replaceChildren(submit);
        else remaining.textContent = total ? "" : "✓";
        toolbar.title = [
            total ? t("{count} unresolved", { count: total }) : t("Resolved"),
            incomplete && t("Incomplete markers"),
            blocked && t("Git required"),
            !clean && !preview?.alreadyMerged && t("A clean working tree is required to merge."),
        ]
            .filter(Boolean)
            .join(" · ");
        toolbar.setAttribute("aria-label", toolbar.title);
        toolbar.hidden = false;
        const conflictPaths = new Set(preview?.files.map(({ path }) => path));
        for (const change of preview?.diff?.changes ?? []) {
            if (!conflictPaths.has(change.path)) locations.push(change);
        }
        pager.update(locations);
        syncPosition();
        onIssues();
    };
    const run = async (work: () => Promise<void>) => {
        if (busy) return;
        busy = panel.inert = header.inert = true;
        header.setAttribute("aria-busy", "true");
        try {
            await work();
        } catch (error) {
            await showNotice(t(error instanceof Error ? error.message : String(error)));
        } finally {
            busy = panel.inert = header.inert = false;
            header.removeAttribute("aria-busy");
        }
    };
    const apply = () =>
        void run(async () => {
            if (!preview || preview.alreadyMerged || !clean || review.counts.size) return;
            if (!canApply()) throw new Error("Save your edits before merging.");
            if (
                !(await confirmDialog(
                    t(
                        "Merge {branch} into {target} and stage all changes, including automatically merged files? You can review them before committing.",
                        { branch, target },
                    ),
                    t("Merge and stage"),
                ))
            )
                return;
            const source = await mergeSource(workspace, branch);
            if (!canApply()) throw new Error("Save your edits before merging.");
            await client.request("git", {
                action: "resolveConflicts",
                target,
                branch,
                version,
                source,
                incoming: preview.incoming,
                resolutions: [...states].map(([path, state]) => ({
                    path,
                    text: state.sliceDoc(),
                })),
            });
            reset();
            close();
            onApplied();
        });
    const check = () =>
        void run(async () => {
            if (!(await discard())) {
                incoming.value = branch;
                incoming.dispatchEvent(new Event("change"));
                return;
            }
            branch = incoming.value;
            reset();
            if (!branch) return close();
            const state = await client.request<GitState>("git", { action: "branches" });
            version = state.version;
            directory = manifestDirectory(state.branchWorkspaces?.manifest);
            const source = await mergeSource(workspace, branch);
            preview = await client.request<BranchConflicts>("git", {
                action: "checkConflicts",
                target,
                branch,
                version,
                source,
                compare: true,
            });
            const diff = preview.diff;
            if (diff?.files) {
                summary.hidden = false;
                summary.replaceChildren(
                    element("span", "added", `+${diff.additions}`),
                    element("span", "removed", `−${diff.deletions}`),
                );
                if (diff.limited) summary.append("…");
            }
            clean = !state.changes.length && !state.mergeHead;
            if (!preview.files.length && !diff?.changes?.length) return update();
            conflicts = conflictField({
                current: { name: target, date: preview.dates?.current },
                incoming: { name: branch, date: preview.dates?.incoming },
            });
            for (const { path, text } of preview.files) {
                if (text === null) continue;
                const separator = text.includes("\r\n") ? "\r\n" : "\n";
                states.set(
                    path,
                    EditorState.create({
                        doc: text.replaceAll("\r\n", "\n").replaceAll("\n", separator),
                        extensions: [
                            EditorState.lineSeparator.of(separator),
                            keymap.of([
                                {
                                    key: "Mod-s",
                                    preventDefault: true,
                                    run: () => {
                                        apply();
                                        return true;
                                    },
                                },
                            ]),
                            editorSetup,
                            theme,
                            conflicts,
                            EditorView.contentAttributes.of({ "aria-label": path }),
                            EditorView.updateListener.of((updateView) => {
                                states.set(path, updateView.state);
                                if (updateView.docChanged) {
                                    if (!review.dirty) {
                                        review.dirty = true;
                                        onDirty();
                                    }
                                    update();
                                } else if (updateView.selectionSet) syncPosition();
                            }),
                        ],
                    }),
                );
            }
            document.getElementById("cm")?.before(panel);
            const current = directory + currentFile();
            const start = preview.files.findIndex((item) => item.path === current);
            if (start > 0) preview.files.push(...preview.files.splice(0, start));
            update();
            pager.first();
        });
    incoming.onchange = check;
    header.append(direction, incoming, summary, toolbar);
    document.getElementById("editor-header-workspace")?.append(header);
    toolbar.append(remaining, pager.pager, pager.filter, pager.menu);
    panel.append(unsupported, editor, fileDiff);
    const localize = () => {
        direction.title = `${t("Target branch")} · ${target}`;
        incoming.dataset.placeholder = t("Incoming branch");
        submit.title = submit.ariaLabel = t("Merge and stage");
        if (!selected) fileHeading.textContent = t("No results");
        for (const button of panel.querySelectorAll<HTMLButtonElement>(
            ".merge-choices [data-branch]",
        ))
            button.title = button.ariaLabel = t("Use {branch}", {
                branch: button.dataset.branch ?? "",
            });
        if (preview) update();
    };
    document.addEventListener("docs:ui-language", localize);
    const disposePickers = mountSelectPickers(t, [incoming], { minWidth: 220 });
    if (incoming.value) check();
    else header.querySelector("input")?.focus();
};
