import { EditorState, type Extension, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumberMarkers } from "@codemirror/view";
import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnection, workspaceConnections } from "../../workspace/src/connection.js";
import {
    type BranchConflicts,
    type ConflictBlock,
    conflictBlocks,
} from "../../workspace/src/git-conflicts.js";
import type { GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import { createBranchPager, type ReviewLocation } from "./edit-branch-pager.js";
import { confirmDialog, showDialog, showNotice } from "./edit-dialog.js";
import { issueLines } from "./edit-issue-lines.js";
import { editorSetup } from "./edit-setup.js";
import { element, gitIcon, gitLabel } from "./git-controls.js";
import { showBranchChange, showPatch } from "./git-patch.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";
import { mergeCommitList } from "./merge-history.js";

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

type BranchChoices = {
    current: BranchChoice;
    incoming: BranchChoice;
};

type ConflictSide = "current" | "incoming" | "both";
const sideText = (block: ConflictBlock, side: ConflictSide) =>
    side === "both" ? block.current + block.incoming : block[side];

/**
 * The buttons that settle one conflict: either branch, or both. They stay
 * in place after a choice, with the chosen one pressed, so that the choice can be changed.
 */
const choiceButtons = (
    branches: BranchChoices,
    choose: (side: ConflictSide) => void,
    pressed?: ConflictSide,
) => {
    const buttons = (["current", "incoming"] as const).map((side) => {
        const { name, date } = branches[side];
        const button = control(t("Use {branch}", { branch: name }), () => choose(side), "");
        button.dataset.branch = name;
        button.dataset.side = side;
        // The button names the branch only; the time of its latest commit is in the tooltip.
        if (date) button.dataset.date = date.replace("T", " ");
        if (date) button.title = `${button.title} · ${button.dataset.date}`;
        button.append(element("bdi", "merge-branch", name));
        return button;
    });
    const both = control(t("Keep both"), () => choose("both"));
    both.dataset.i18n = both.dataset.i18nTitle = both.dataset.i18nAriaLabel = "Keep both";
    both.dataset.side = "both";
    for (const button of [...buttons, both])
        button.setAttribute("aria-pressed", String(button.dataset.side === pressed));
    return [...buttons, both];
};

const inspect = (state: EditorState) => {
    const { blocks, incomplete } = conflictBlocks(state.doc.toString());
    const marks: ReturnType<Decoration["range"]>[] = [];
    for (const block of blocks) {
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
const conflictField = () =>
    StateField.define<ReturnType<typeof inspect>>({
        create: (state) => inspect(state),
        update: (value, tr) => (tr.docChanged ? inspect(tr.state) : value),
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
    /** Compare the head branch of a pull request into this target. */
    request?: (pr: GitPullRequest) => void;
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
/**
 * The decision bar of a review that is still being prepared. It reserves the place of the
 * review as soon as a pull request is chosen. Returns the function that takes it away.
 */
export const openingReview = () => {
    const panel = element("section", "branch-conflicts");
    const bar = element("div", "merge-decision");
    const status = element("span", "merge-progress", t("Loading…"));
    status.setAttribute("role", "status");
    bar.append(element("span", "merge-spinner"), status);
    panel.append(bar);
    document.getElementById("cm")?.before(panel);
    return () => panel.remove();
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
    /** Called with the files that the merge changed in the target branch. */
    onApplied: (files: string[]) => void;
    /** Called with the workspace file of the change that the review now shows. */
    onLocation?: (file: string) => void;
}

export const openBranchConflicts = (
    {
        target,
        branches,
        preferred,
        defaultBranch,
        pullRequest,
    }: {
        target: string;
        branches: string[];
        preferred?: string;
        defaultBranch?: string;
        pullRequest?: GitPullRequest;
    },
    {
        workspace,
        theme,
        currentFile,
        canApply,
        onDirty,
        onIssues,
        onApplied,
        onLocation,
    }: ConflictEditor,
) => {
    const existing = reviews.get(workspace);
    if (existing) {
        syncIncomingBranches(workspace, branches, defaultBranch);
        if (pullRequest) existing.request?.(pullRequest);
        else existing.header.querySelector("input")?.focus();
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
    const review: Review = { panel, header, incoming, counts: new Map(), dirty: false };
    reviews.set(workspace, review);
    syncIncomingBranches(workspace, branches, defaultBranch);
    incoming.value = preferred && branches.includes(preferred) ? preferred : (branches[0] ?? "");
    const commitList = (tip: string) =>
        mergeCommitList(client, { target, branch, version, incoming: tip }, (name) =>
            mergeSource(workspace, name),
        );
    const summary = control(
        t("Branch diff"),
        () => {
            if (!preview?.diff) return;
            const diff = preview.diff;
            const body = element("div", "branch-diff-preview");
            const patch = element("div");
            showPatch(
                patch,
                diff.patch || (diff.limited ? "File too large to preview" : ""),
                diff.changes.some(
                    (change) => change.truncated || (change.start === undefined && !change.binary),
                ),
            );
            const comparison = element("section", "git-group");
            comparison.append(element("h3", "git-group-title", summary.title), patch);
            body.append(commitList(preview.incoming), comparison);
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
    // Changed files that keep the target's version when the merge is applied.
    const skipped = new Set<string>();
    // Changed files that were taken or skipped by choice. The others are taken when the merge
    // is applied from the header, and still wait for a choice in the decision bar.
    const decided = new Set<string>();
    let request = pullRequest;
    const requested = () => (request && request.head === branch ? request : undefined);
    const requestLink = element("a", "merge-request");
    requestLink.target = "_blank";
    requestLink.rel = "noopener noreferrer";
    requestLink.hidden = true;
    const showRequest = () => {
        const pr = requested();
        requestLink.hidden = !pr;
        submit.title = t(pr ? "Merge pull request" : "Merge and stage");
        submit.setAttribute("aria-label", submit.title);
        if (!pr) return;
        requestLink.textContent = `#${pr.number}`;
        requestLink.title = pr.title;
        requestLink.removeAttribute("href");
        try {
            const url = new URL(pr.url);
            if (url.protocol === "https:" && !url.username && !url.password)
                requestLink.href = url.href;
        } catch {
            // Providers can return a pull request without a usable review URL.
        }
    };
    const filePatch = element("div", "merge-file-patch");
    fileDiff.append(fileHeading, filePatch);
    const editor = element("div", "merge-editor");
    // The last page of a review: every change with the decision taken for it.
    const overview = element("div", "merge-overview");
    let history: HTMLElement | undefined;
    overview.hidden = true;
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
    // The decision bar: one place, at the top left of the review, where every step of the merge
    // is decided. Each choice continues with the next open one, and the last one is the merge.
    let shown: ReviewLocation | undefined;
    let ready = false;
    let offered = 0;
    const pathLabel = element("span", "merge-path");
    const decision = element("div", "merge-decision");
    decision.setAttribute("role", "group");
    // The side chosen for each conflict of a file, by the position of the conflict in the text
    // of the comparison, in the order the choices were made. A choice can be changed later: the
    // file is then written again from that text and all of its choices.
    const originals = new Map<string, string>();
    const choices = new Map<string, { index: number; side: ConflictSide }[]>();
    const openIndexes = (path: string) => {
        const total = conflictBlocks(originals.get(path) ?? "").blocks.length;
        const chosen = new Set((choices.get(path) ?? []).map(({ index }) => index));
        return Array.from({ length: total }, (_, index) => index).filter(
            (index) => !chosen.has(index),
        );
    };
    /** Whether the open conflicts of a file are the ones without a recorded choice. */
    const tracked = (path: string) =>
        originals.has(path) &&
        openIndexes(path).length === (states.get(path)?.field(conflicts).blocks.length ?? -1);
    /** Undo brings conflicts back: forget the latest choices until the counts agree. */
    const reconcile = (path: string) => {
        const made = choices.get(path);
        const open = states.get(path)?.field(conflicts).blocks.length ?? 0;
        while (made?.length && openIndexes(path).length < open) made.pop();
    };
    /** The text of the comparison with every recorded choice applied. */
    const rebuilt = (path: string, focus: number) => {
        const original = originals.get(path) ?? "";
        const made = new Map((choices.get(path) ?? []).map(({ index, side }) => [index, side]));
        let text = "";
        let last = 0;
        let anchor = 0;
        conflictBlocks(original).blocks.forEach((block, index) => {
            const side = made.get(index);
            text += original.slice(last, side ? block.from : block.to);
            if (index === focus) anchor = text.length - (side ? 0 : block.to - block.from);
            if (side) text += sideText(block, side);
            last = block.to;
        });
        return { text: text + original.slice(last), anchor };
    };
    const pending = (spot: ReviewLocation) =>
        spot.kind === "conflict"
            ? !!states.get(spot.path)?.field(conflicts).blocks.length
            : !decided.has(spot.path);
    const changedPaths = () => {
        const conflicted = new Set(preview?.files.map(({ path }) => path));
        return (preview?.diff?.changes ?? [])
            .map(({ path }) => path)
            .filter((path) => !conflicted.has(path));
    };
    const settle = (path: string, skip: boolean) => {
        if (decided.has(path) && skip === skipped.has(path)) {
            // Pressing the chosen button again confirms it and moves on to the change that
            // follows, or to the overview after the last one.
            if (pager.atEnd()) showOverview();
            else pager.after(path);
            return;
        }
        decided.add(path);
        if (skip) skipped.add(path);
        else skipped.delete(path);
        // A decision on the last change ends on the overview, like one that leaves nothing open.
        if (pager.atEnd() || !pager.seek(pending)) showOverview();
    };
    /** Return one change to its undecided state: a file to no choice, a conflict to its markers. */
    const revertDecision = (path: string, stay = false) => {
        const original = preview?.files.find((file) => file.path === path)?.text;
        const state = states.get(path);
        if (typeof original === "string" && state) {
            const changes = {
                from: 0,
                to: state.doc.length,
                insert: original.replaceAll("\r\n", "\n"),
            };
            choices.delete(path);
            // An edit in the editor's history: Ctrl+Z in that file brings the resolution back.
            if (view && view.state === state) view.dispatch({ changes });
            else {
                states.set(path, state.update({ changes }).state);
                update();
            }
        } else {
            decided.delete(path);
            skipped.delete(path);
        }
        // From the bar the change stays on display; from the overview the list does.
        if (stay) pager.show(path);
        else showOverview();
    };
    /** Whether a change has a decision that can be taken back. */
    const revertible = (path: string) => {
        const original = originals.get(path);
        const state = states.get(path);
        return original !== undefined && state
            ? state.doc.toString() !== original
            : decided.has(path);
    };
    const showOverview = () => {
        const conflicted = (preview?.files ?? []).map(({ path }) => path);
        const rows = [
            ...conflicted.map((path) => {
                const state = states.get(path);
                const open = !state || state.field(conflicts).blocks.length > 0;
                return {
                    path,
                    status: open ? "Conflict" : "Resolved",
                    kind: open ? "conflict" : "resolved",
                };
            }),
            ...changedPaths().map((path) => ({
                path,
                status: !decided.has(path) ? "Undecided" : skipped.has(path) ? "Skip" : "Take",
                kind: !decided.has(path) ? "open" : skipped.has(path) ? "skip" : "take",
            })),
        ];
        const list = element("ol", "merge-overview-list");
        for (const { path, status, kind } of rows) {
            // A row returns to its change, where the decision can be revised.
            const row = control(`${t(status)} · ${path}`, () => pager.show(path), "");
            row.append(
                element("span", `merge-overview-status ${kind}`, t(status)),
                element("span", "merge-overview-path", path),
            );
            const item = element("li");
            item.append(row);
            if (kind !== "open" && kind !== "conflict") {
                // Takes the decision of this row back, and stays on the overview.
                const revert = control(`${t("Undo")} · ${path}`, () => revertDecision(path), "");
                revert.className = "merge-overview-undo";
                revert.append(gitIcon("Undo"));
                item.append(revert);
            }
            list.append(item);
        }
        const changes = element("section", "git-group");
        const title = element("h3", "git-group-title", t("Changes"));
        title.append(element("span", "git-count", String(rows.length)));
        changes.append(title, list);
        overview.replaceChildren(changes);
        if (preview) {
            history ??= commitList(preview.incoming);
            overview.append(history);
        }
        overview.hidden = false;
        editor.hidden = fileDiff.hidden = unsupported.hidden = true;
        selected = "";
        shown = undefined;
        showDecision();
        overview.scrollTo(0, 0);
    };
    const showDecision = () => {
        const spot = shown;
        const parts: HTMLElement[] = [];
        const done = ready && !changedPaths().some((path) => !decided.has(path));
        // The merge is offered on the overview, the last page, and nowhere else. It is always
        // there: while a change is still open it cannot be pressed and says what is missing.
        if (!overview.hidden) {
            const pr = requested();
            const name = t(pr ? "Merge and push" : "Merge and stage");
            const merge = control(name, () => apply(true), name);
            merge.className = "merge-finish";
            if (done) {
                // Held back for a moment so that a run of clicks on the choices does not also
                // confirm the merge.
                offered ||= performance.now();
                const wait = offered + 600 - performance.now();
                if (wait > 0) {
                    merge.disabled = true;
                    setTimeout(() => {
                        merge.disabled = false;
                    }, wait);
                }
            } else {
                offered = 0;
                merge.disabled = true;
                const undecided = changedPaths().filter((path) => !decided.has(path)).length;
                merge.title = [name, toolbar.title, undecided && `${t("Undecided")} · ${undecided}`]
                    .filter(Boolean)
                    .join(" · ");
            }
            parts.push(merge);
        } else offered = 0;
        if (spot?.kind === "conflict") {
            const state = states.get(spot.path);
            // Edits and undo move the conflicts, so the one at the cursor is looked up each time.
            const blocks = state?.field(conflicts).blocks ?? [];
            const head = view && view.state === state ? state.selection.main.head : spot.from;
            const block =
                blocks.find(({ from, to }) => from <= head && head < to) ??
                blocks.find(({ from }) => from >= head) ??
                blocks[0];
            const path = spot.path;
            const follows = tracked(path);
            const made = choices.get(path) ?? [];
            // Without an open conflict the buttons show, and can change, the latest choice.
            const latest = block ? undefined : follows ? made.at(-1) : undefined;
            if (state && (block || latest)) {
                const choose = (side: ConflictSide) => {
                    if (!view || view.state !== state) return;
                    const last = pager.atEnd();
                    if (block) {
                        const index = follows
                            ? openIndexes(path)[blocks.indexOf(block)]
                            : undefined;
                        if (index !== undefined) choices.set(path, [...made, { index, side }]);
                        view.dispatch({
                            changes: {
                                from: block.from,
                                to: block.to,
                                insert: sideText(block, side).replaceAll("\n", state.lineBreak),
                            },
                            selection: { anchor: block.from },
                            scrollIntoView: true,
                        });
                    } else if (latest) {
                        if (latest.side === side) {
                            // The same side again: nothing changes, the review moves on.
                            if (last) showOverview();
                            else pager.after(path);
                            return;
                        }
                        latest.side = side;
                        const { text, anchor } = rebuilt(path, latest.index);
                        view.dispatch({
                            changes: {
                                from: 0,
                                to: state.doc.length,
                                insert: text.replaceAll("\n", state.lineBreak),
                            },
                            selection: { anchor },
                            scrollIntoView: true,
                        });
                    }
                    continueReview(view.state, last);
                };
                const group = element("div", "merge-choices");
                group.append(
                    ...choiceButtons(
                        {
                            current: { name: target, date: preview?.dates?.current },
                            incoming: { name: branch, date: preview?.dates?.incoming },
                        },
                        choose,
                        latest?.side,
                    ),
                );
                parts.push(group);
            }
        } else if (spot) {
            for (const name of ["Take", "Skip"] as const) {
                const skip = name === "Skip";
                const button = control(
                    `${t(skip ? "Skip this change" : "Take this change")} · ${spot.path}`,
                    () => settle(spot.path, skip),
                    t(name),
                );
                button.dataset.take = String(!skip);
                button.setAttribute(
                    "aria-pressed",
                    String(decided.has(spot.path) && skip === skipped.has(spot.path)),
                );
                parts.push(button);
            }
        }
        // The file on display is named in the header, left of the branches.
        const name = spot
            ? spot.kind === "conflict" && spot.line
                ? `${spot.path}:${spot.line}`
                : spot.path
            : "";
        pathLabel.replaceChildren(element("bdi", "", name));
        pathLabel.title = name;
        // One group, so that every button takes the width of the widest label.
        const group = element("div", "merge-decision-buttons");
        group.append(...parts);
        // Beside the choices: take the decision of the change on display back.
        const revert = control(
            spot ? `${t("Undo")} · ${spot.path}` : t("Undo"),
            () => spot && revertDecision(spot.path, true),
            "",
        );
        revert.className = "merge-revert";
        revert.append(gitIcon("Undo"));
        revert.disabled = !spot || !revertible(spot.path);
        revert.hidden = !spot;
        // Always at the right end: the list of every change and its decision.
        const list = control(t("Overview"), () => showOverview(), t("Overview"));
        list.className = "merge-overview-open";
        // The overview does not offer itself.
        list.hidden = !overview.hidden;
        decision.replaceChildren(group, revert, list);
        // The bar keeps its place for the whole review, also on the overview.
        decision.hidden = false;
    };
    const continueReview = (state: EditorState, last = false) => {
        const { blocks } = state.field(conflicts);
        const head = state.selection.main.head;
        const next = blocks.find(({ from }) => from >= head) ?? blocks[0];
        if (last) showOverview();
        else if (next) pager.show(selected, next.from);
        else if (!pager.seek(pending)) showOverview();
    };
    const pager = createBranchPager(workspace, (spot, focus) => {
        selected = spot?.path ?? "";
        const state = states.get(selected);
        overview.hidden = true;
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
            fileDiff.dataset.skipped = String(skipped.has(spot.path));
            fileHeading.replaceChildren(element("span", "merge-file-path", spot.path));
            showBranchChange(filePatch, preview?.diff?.patch ?? "", spot);
        } else {
            delete fileDiff.dataset.skipped;
            fileHeading.textContent = t("No results");
            filePatch.replaceChildren();
        }
        syncPosition();
        shown = spot;
        showDecision();
        if (spot)
            onLocation?.(
                selected.startsWith(directory) ? selected.slice(directory.length) : selected,
            );
    });
    const reset = () => {
        view?.destroy();
        view = undefined;
        states.clear();
        skipped.clear();
        decided.clear();
        originals.clear();
        choices.clear();
        history = undefined;
        overview.replaceChildren();
        overview.hidden = true;
        shown = undefined;
        ready = false;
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
    const submit = control(t("Merge and stage"), () => apply(), "");
    submit.className = "pbtn";
    submit.append(element("span", "git-icon", "✓"), gitLabel("Merge"));
    const syncPosition = () => pager.sync(selected, states.get(selected)?.selection.main.head ?? 0);
    const update = () => {
        const diff = preview?.diff;
        if (diff)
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
        ready = !total && clean && !preview?.alreadyMerged;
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
        showDecision();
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
            // A merge that stopped half way leaves the review open: show its choices again.
            if (header.dataset.applying) {
                delete header.dataset.applying;
                showDecision();
            }
        }
    };
    // While the merge is applied the decision bar names the running step, so the wait is visible.
    const progress = (step: "Merging…" | "Committing…" | "Pushing…") => {
        const status = element("span", "merge-progress", t(step));
        status.setAttribute("role", "status");
        decision.replaceChildren(element("span", "merge-spinner"), status);
        decision.hidden = false;
        header.dataset.applying = "true";
    };
    /** Apply the merge. The decision bar applies directly; the header asks first. */
    const apply = (direct = false) =>
        void run(async () => {
            if (!preview || preview.alreadyMerged || !clean || review.counts.size) return;
            if (!canApply()) throw new Error("Save your edits before merging.");
            const pr = requested();
            const kept =
                skipped.size &&
                t("Skipped files ({count}) keep the {target} version and will not merge later.", {
                    count: skipped.size,
                    target,
                });
            const message = element("input");
            if (pr) message.placeholder = `Merge pull request #${pr.number} from ${branch}`;
            // A direct merge was already confirmed by deciding every change on the overview.
            if (!direct) {
                const body = element("div", "merge-request-confirm");
                const question = pr
                    ? t("Merge #{number} from {branch} into {target}, commit and push {target}?", {
                          number: pr.number,
                          branch,
                          target,
                      })
                    : t(
                          "Merge {branch} into {target} and stage all changes, including automatically merged files? You can review them before committing.",
                          { branch, target },
                      );
                body.append(element("p", "", question));
                if (kept) body.append(element("p", "", kept));
                if (pr) {
                    message.type = "text";
                    message.maxLength = 256;
                    message.autocomplete = "off";
                    message.setAttribute("aria-label", t("Commit message"));
                    body.append(message);
                }
                const answer = await showDialog(
                    t(pr ? "Merge pull request" : "Merge and stage"),
                    body,
                    [
                        { value: "", label: t("Cancel") },
                        { value: "merge", label: t(pr ? "Merge and push" : "Merge and stage") },
                    ],
                );
                if (answer !== "merge") return;
            }
            progress("Merging…");
            // The merge decides exactly which files change: only those need to be shown again.
            const merged = [
                ...new Set([
                    ...preview.files.map(({ path }) => path),
                    ...(preview.diff?.changes ?? []).map(({ path }) => path),
                ]),
            ].filter((path) => !skipped.has(path));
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
                skip: [...skipped],
            });
            let failure: unknown;
            if (pr) {
                // dooc owns the merge. The provider closes the request once its head is pushed.
                try {
                    const read = () => client.request<GitState>("git", { action: "branches" });
                    progress("Committing…");
                    await client.request("git", {
                        action: "commit",
                        version: (await read()).version,
                        message: message.value.trim() || message.placeholder,
                    });
                    const committed = await read();
                    if (committed.branchSync?.push) {
                        progress("Pushing…");
                        await client.request("git", { action: "push", version: committed.version });
                    }
                } catch (error) {
                    failure = error;
                }
            }
            reset();
            close();
            onApplied(merged);
            if (failure)
                throw new Error(
                    t("The merge is kept locally but is not finished. Check Git. {error}", {
                        error: failure instanceof Error ? t(failure.message) : String(failure),
                    }),
                );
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
            showRequest();
            if (!branch) return close();
            // A pull request opens its review at once: the decision bar is in place while the
            // comparison is still being read.
            if (requested()) {
                const status = element("span", "merge-progress", t("Loading…"));
                status.setAttribute("role", "status");
                decision.replaceChildren(element("span", "merge-spinner"), status);
                decision.hidden = false;
                editor.hidden = fileDiff.hidden = unsupported.hidden = overview.hidden = true;
                document.getElementById("cm")?.before(panel);
            }
            const loaded = await load().catch((error) => {
                panel.remove();
                throw error;
            });
            if (!loaded) panel.remove();
        });
    /** Read the comparison and build its review. False when there is nothing to review. */
    const load = async () => {
        {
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
            if (diff && (diff.files || !preview.alreadyMerged)) {
                summary.hidden = false;
                summary.replaceChildren(
                    element("span", "added", `+${diff.additions}`),
                    element("span", "removed", `−${diff.deletions}`),
                );
                if (diff.limited) summary.append("…");
            }
            clean = !state.changes.length && !state.mergeHead;
            if (!preview.files.length && !diff?.changes?.length) {
                update();
                return false;
            }
            conflicts = conflictField();
            for (const { path, text } of preview.files) {
                if (text === null) continue;
                const separator = text.includes("\r\n") ? "\r\n" : "\n";
                originals.set(path, text.replaceAll("\r\n", "\n"));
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
                                    reconcile(path);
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
            return true;
        }
    };
    incoming.onchange = check;
    review.request = (pr) => {
        request = pr;
        if (![...incoming.options].some((option) => option.value === pr.head))
            incoming.add(new Option(pr.head, pr.head));
        incoming.value = pr.head;
        incoming.dispatchEvent(new Event("change"));
    };
    // Ends the comparison. The branch name itself still opens the list of branches to compare.
    const closeButton = control(
        t("Remove comparison"),
        () =>
            void run(async () => {
                if (!(await discard())) return;
                reset();
                close();
            }),
        "",
    );
    closeButton.className = "pbtn merge-close";
    closeButton.dataset.i18nTitle = closeButton.dataset.i18nAriaLabel = "Remove comparison";
    closeButton.append(gitIcon("Close"), gitLabel("Close"));
    // The request number is displayed before the target branch, by its style order.
    header.append(pathLabel, requestLink, direction, incoming, closeButton, summary, toolbar);
    document.getElementById("editor-header-workspace")?.append(header);
    // Navigation first; applying the merge comes last.
    toolbar.append(pager.pager, remaining);
    panel.append(decision, unsupported, editor, fileDiff, overview);
    const localize = () => {
        direction.title = `${t("Target branch")} · ${target}`;
        incoming.dataset.placeholder = t("Incoming branch");
        submit.title = submit.ariaLabel = t(requested() ? "Merge pull request" : "Merge and stage");
        closeButton.title = closeButton.ariaLabel = t("Remove comparison");
        history = undefined;
        if (!overview.hidden) showOverview();
        showDecision();
        if (!selected) fileHeading.textContent = t("No results");
        for (const button of panel.querySelectorAll<HTMLButtonElement>(
            ".merge-choices [data-branch]",
        )) {
            button.ariaLabel = t("Use {branch}", { branch: button.dataset.branch ?? "" });
            button.title = button.dataset.date
                ? `${button.ariaLabel} · ${button.dataset.date}`
                : button.ariaLabel;
        }
        if (preview) update();
    };
    document.addEventListener("docs:ui-language", localize);
    const disposePickers = mountSelectPickers(t, [incoming], { minWidth: 220 });
    if (incoming.value) check();
    else header.querySelector("input")?.focus();
};
