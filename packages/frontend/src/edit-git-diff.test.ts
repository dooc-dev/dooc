import { EditorState } from "@codemirror/state";
import { EditorView, lineNumberMarkers } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { gitBaseState, gitDiffState, pageGitDiffState, setGitBase } from "./edit-git-diff.js";

const create = (base: string | null, doc: string) =>
    EditorState.create({ doc, extensions: [gitBaseState.init(() => base), gitDiffState] });
const marks = (state: EditorState) => {
    const result: [number, string][] = [];
    state.field(gitDiffState).between(0, state.doc.length, (from, _to, value) => {
        result.push([state.doc.lineAt(from).number, value.elementClass]);
    });
    return result;
};

describe("Git editor lines", () => {
    it("clears page markers after a normalized save and commit without rewriting the draft", () => {
        for (const doc of ["Edited", "Edited\n", "Edited\n\n"]) {
            const draft = EditorState.create({
                doc,
                extensions: [gitBaseState.init(() => "Original\n"), pageGitDiffState],
            });
            expect(draft.field(pageGitDiffState).size).toBe(1);
            const committed = draft.update({ effects: setGitBase.of("Edited\n") }).state;
            expect(committed.field(pageGitDiffState).size).toBe(0);
            expect(committed.doc.toString()).toBe(doc);
        }
        expect(marks(create("Edited\n", "Edited"))).toEqual([[1, "cm-git-modified"]]);
    });
    it("marks insertions and replacements without marking unchanged lines", () => {
        expect(marks(create("a\nb\nc\n", "new\na\nchanged\nc\n"))).toEqual([
            [1, "cm-git-added"],
            [3, "cm-git-modified"],
        ]);
        expect(marks(create(null, "new\n"))).toEqual([]);
        expect(marks(create("a\r\nb\r\n", "a\nb\n"))).toEqual([]);
        expect(marks(create("", "a\n\nb\n"))).toHaveLength(3);
    });
    it("marks deletion boundaries, including an empty document", () => {
        expect(marks(create("a\nb", "b"))).toEqual([[1, "cm-git-deleted-start"]]);
        expect(marks(create("a\nb", "a\n"))).toEqual([[2, "cm-git-deleted-start"]]);
        expect(marks(create("a", ""))).toEqual([[1, "cm-git-deleted-start"]]);
    });
    it("distinguishes typing on a single line from splitting, joining and undoing it", () => {
        const initial = create("top\nmid\nend", "top\nmid\nend");
        const edited = initial.update({
            changes: { from: 5, insert: "!" },
            selection: { anchor: 6 },
        }).state;
        expect(marks(edited)).toEqual([[2, "cm-git-modified"]]);
        const split = edited.update({ changes: { from: 6, insert: "\n" } }).state;
        expect(marks(split)).toEqual([
            [2, "cm-git-modified"],
            [3, "cm-git-modified"],
        ]);
        const joined = initial.update({
            changes: { from: 3, to: 4 },
            selection: { anchor: 3 },
        }).state;
        expect(marks(joined)).toEqual([[1, "cm-git-modified"]]);
        expect(marks(edited.update({ changes: { from: 5, to: 6 } }).state)).toEqual([]);
    });
    it("recomputes on editing, undoing and refreshing HEAD", () => {
        const initial = create("a\n", "a\n");
        const edited = initial.update({ changes: { from: 0, to: 1, insert: "b" } }).state;
        expect(marks(edited)).toEqual([[1, "cm-git-modified"]]);
        expect(marks(edited.update({ changes: { from: 0, to: 1, insert: "a" } }).state)).toEqual(
            [],
        );
        expect(marks(edited.update({ effects: setGitBase.of("b\n") }).state)).toEqual([]);
        expect(marks(edited.update({ effects: setGitBase.of(null) }).state)).toEqual([]);
    });
    it("adds background decorations at line starts without changing the document", () => {
        const state = create("a\nb\n", "a\nc\nextra\n");
        expect(state.facet(lineNumberMarkers)).toContain(state.field(gitDiffState));
        const classes: string[] = [];
        for (const decorations of state.facet(EditorView.decorations)) {
            if (typeof decorations === "function") continue;
            decorations.between(0, state.doc.length, (from, _to, value) => {
                expect(from).toBe(state.doc.lineAt(from).from);
                classes.push(value.spec.class);
            });
        }
        expect(classes).toEqual(["cm-git-modified", "cm-git-modified"]);
        expect(state.doc.toString()).toBe("a\nc\nextra\n");
    });
});
