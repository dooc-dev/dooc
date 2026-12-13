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
import { confirmDialog } from "./edit-dialog.js";
import { issueLines } from "./edit-issue-lines.js";
import { editorSetup } from "./edit-setup.js";
import { element, gitIcon } from "./git-controls.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";
import type { BranchPairOptions } from "./workspace-options.js";

const control = (label: string, action: () => void, caption = label) => {
    const button = element("button", "", caption);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.onclick = action;
    return button;
};

const iconControl = (label: string, icon: string, action: () => void) => {
    const button = control(label, action, "");
    button.className = "pbtn";
    button.append(gitIcon(icon));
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
            button.append(element("bdi", "merge-branch", name));
            if (date) {
                const time = element("time", "", timestamp);
                time.dateTime = date;
                button.append(time);
            }
            actions.append(button);
        }
        actions.append(control(t("Keep both"), choose(current + incoming)));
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
    counts: Map<string, number>;
    dirty: boolean;
}
const reviews = new Map<string, Review>();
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
    { target, branches }: BranchPairOptions,
    { workspace, theme, currentFile, canApply, onDirty, onIssues, onApplied }: ConflictEditor,
) => {
    const existing = reviews.get(workspace);
    if (existing) {
        existing.header.querySelector("input")?.focus();
        return;
    }
    const client = pageWorkspace(workspace);
    const panel = element("section", "branch-conflicts");
    panel.setAttribute("aria-label", t("Check branch conflicts"));
    const header = element("div", "merge-comparison");
    const review: Review = { panel, header, counts: new Map(), dirty: false };
    reviews.set(workspace, review);
    const direction = gitIcon("Incoming");
    direction.title = `${t("Target branch")} · ${target}`;
    const incoming = element("select");
    incoming.id = `merge-branch-${encodeURIComponent(workspace)}`;
    incoming.setAttribute("aria-label", t("Incoming branch"));
    incoming.dataset.placeholder = t("Incoming branch");
    for (const branch of branches) incoming.add(new Option(branch, branch));
    const message = element("div", "merge-message");
    message.setAttribute("role", "status");
    const show = (value: string, error = false) => {
        message.textContent = value;
        message.classList.toggle("error", error);
        message.hidden = !value;
    };
    const toolbar = element("div", "merge-tools");
    toolbar.hidden = true;
    const remaining = element("span", "merge-count");
    remaining.setAttribute("role", "status");
    const editor = element("div", "merge-editor");
    const unsupported = element(
        "p",
        "merge-unsupported",
        t("Resolve this file with Git. Only text conflicts can be edited here."),
    );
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
    const reset = () => {
        view?.destroy();
        view = undefined;
        states.clear();
        review.counts.clear();
        onIssues();
        preview = undefined;
        selected = "";
        toolbar.hidden = editor.hidden = unsupported.hidden = true;
        delete panel.dataset.editing;
        review.dirty = false;
        onDirty();
    };
    const discard = async () =>
        !review.dirty ||
        (await confirmDialog(t("Discard your conflict resolutions?"), t("Discard changes"), true));
    const close = iconControl(t("Close"), "Close", async () => {
        if (busy || !(await discard())) return;
        reset();
        reviews.delete(workspace);
        disposePickers();
        header.remove();
        panel.remove();
        document
            .querySelector<HTMLInputElement>('.workspace-select[data-active="true"] input')
            ?.focus();
    });
    const update = () => {
        let total = 0;
        let incomplete = false;
        let blocked = false;
        review.counts.clear();
        for (const { path } of preview?.files ?? []) {
            const data = states.get(path)?.field(conflicts);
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
        remaining.textContent = total ? `+${total}` : "✓";
        remaining.dataset.resolved = String(!total);
        remaining.title = [
            total ? t("{count} unresolved", { count: total }) : t("Resolved"),
            incomplete && t("Incomplete markers"),
            blocked && t("Git required"),
        ]
            .filter(Boolean)
            .join(" · ");
        remaining.setAttribute("aria-label", remaining.title);
        previous.disabled = next.disabled = !total && (preview?.files.length ?? 0) < 2;
        onIssues();
    };
    const jump = (pos: number) => {
        view?.dispatch({
            selection: { anchor: pos },
            effects: EditorView.scrollIntoView(pos, { y: "center" }),
        });
        view?.focus();
    };
    const open = (path: string, pos?: number) => {
        const state = states.get(path);
        selected = path;
        unsupported.hidden = !!state;
        editor.hidden = !state;
        if (!state) return;
        if (view) view.setState(state);
        else view = new EditorView({ state, parent: editor });
        jump(pos ?? state.field(conflicts).blocks[0]?.from ?? state.selection.main.head);
    };
    const move = (step: 1 | -1) => {
        if (!preview) return;
        const index = preview.files.findIndex(({ path }) => path === selected);
        const locations = preview.files.flatMap(({ path }, index) => {
            const data = states.get(path)?.field(conflicts);
            if (data?.blocks.length) return data.blocks.map(({ from }) => ({ path, from, index }));
            // Files without an editable block must still be reachable with the arrows.
            return [{ path, from: states.get(path)?.selection.main.head ?? 0, index }];
        });
        const cursor = states.get(selected)?.selection.main.head ?? 0;
        if (step < 0) locations.reverse();
        const spot =
            locations.find(({ path, from }) => path === selected && (from - cursor) * step > 0) ??
            locations.find((item) => (item.index - index) * step > 0) ??
            locations[0];
        if (spot) open(spot.path, spot.from);
    };
    const previous = iconControl(t("Previous conflict"), "Previous", () => move(-1));
    const next = iconControl(t("Next conflict"), "Next", () => move(1));
    const run = async (work: () => Promise<void>) => {
        if (busy) return;
        busy = panel.inert = header.inert = true;
        panel.setAttribute("aria-busy", "true");
        try {
            await work();
        } catch (error) {
            show(t(error instanceof Error ? error.message : String(error)), true);
        } finally {
            busy = panel.inert = header.inert = false;
            panel.removeAttribute("aria-busy");
        }
    };
    const apply = () =>
        void run(async () => {
            if (!preview?.files.length || !clean || review.counts.size) return;
            if (!canApply()) return show(t("Save your edits before merging."), true);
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
            show(t("Working…"));
            const source = await mergeSource(workspace, branch);
            if (!canApply()) return show(t("Save your edits before merging."), true);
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
            show(t("Merge staged. Review and commit in Git."));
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
            show(t("Checking conflicts…"));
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
            });
            if (!preview.files.length) return show(t("No conflicts between these branches."));
            clean = !state.changes.length && !state.mergeHead;
            show(clean ? "" : t("A clean working tree is required to merge."));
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
                                states.set(selected, updateView.state);
                                if (updateView.docChanged) {
                                    if (!review.dirty) {
                                        review.dirty = true;
                                        onDirty();
                                    }
                                    update();
                                }
                            }),
                        ],
                    }),
                );
            }
            toolbar.hidden = false;
            panel.dataset.editing = "true";
            update();
            const current = directory + currentFile();
            const initial = preview.files.find((item) => item.path === current) ?? preview.files[0];
            if (initial) open(initial.path);
        });
    incoming.onchange = check;
    header.append(direction, incoming, toolbar, close);
    document.getElementById("editor-header-workspace")?.append(header);
    toolbar.append(remaining, previous, next);
    panel.append(message, unsupported, editor);
    document.getElementById("cm")?.before(panel);
    const disposePickers = mountSelectPickers(t, [incoming], { minWidth: 220 });
    check();
};
