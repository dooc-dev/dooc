import { type EditorState, RangeSet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, lineNumberMarkers } from "@codemirror/view";
import { diffLines } from "diff";
import { assembleDoc } from "../../engine/src/compiler/serialize.js";

export const setGitBase = StateEffect.define<string | null>();
export const gitBaseState = StateField.define<string | null>({
    create: () => null,
    update: (base, transaction) => {
        const change = transaction.effects.find((effect) => effect.is(setGitBase));
        return change ? change.value : base;
    },
});

class DiffMarker extends GutterMarker {
    override elementClass: string;
    constructor(readonly kind: string) {
        super();
        this.elementClass = `cm-git-${kind}`;
    }
    override eq(other: DiffMarker): boolean {
        return this.kind === other.kind;
    }
}

const decorations = (
    state: EditorState,
    serialize: (text: string) => string,
): RangeSet<GutterMarker> => {
    const base = state.field(gitBaseState);
    if (base === null) return RangeSet.empty;
    const text = state.doc.toString();
    if (base === text) return RangeSet.empty;
    const saved = serialize(text);
    if (base === saved) return RangeSet.empty;
    // A common edit replaces just the line under the cursor. Compare the two
    // unchanged spans before tokenizing every line on every keystroke.
    const { from, to } = state.doc.lineAt(state.selection.main.head);
    const end = base.length - (saved.length - to);
    if (
        to > from &&
        to <= saved.length &&
        end > from &&
        base.startsWith(saved.slice(0, from)) &&
        base.endsWith(saved.slice(to)) &&
        !/[\r\n]/.test(base.slice(from, end))
    )
        return RangeSet.of([new DiffMarker("modified").range(from)]);
    // shortcut: skip expensive diffs after 40ms; move to a worker if large documents need them.
    const changes = diffLines(base, saved, { stripTrailingCr: true, timeout: 40 });
    const marks: ReturnType<GutterMarker["range"]>[] = [];
    let line = 1;
    for (const [index, change] of (changes ?? []).entries()) {
        if (change.removed) {
            if (!changes?.[index + 1]?.added) {
                const edge = line > state.doc.lines ? "end" : "start";
                marks.push(
                    new DiffMarker(`deleted-${edge}`).range(
                        state.doc.line(Math.min(line, state.doc.lines)).from,
                    ),
                );
            }
            continue;
        }
        if (change.added) {
            const kind = changes?.[index - 1]?.removed ? "modified" : "added";
            for (let offset = 0; offset < change.count; offset++)
                marks.push(new DiffMarker(kind).range(state.doc.line(line + offset).from));
        }
        line += change.count;
    }
    return RangeSet.of(marks, true);
};

const diffState = (serialize: (text: string) => string) =>
    StateField.define<RangeSet<GutterMarker>>({
        create: (state) => decorations(state, serialize),
        update: (value, transaction) =>
            transaction.docChanged ||
            transaction.state.field(gitBaseState) !== transaction.startState.field(gitBaseState)
                ? decorations(transaction.state, serialize)
                : value,
        provide: (field) => [
            lineNumberMarkers.from(field),
            EditorView.decorations.compute([field], (state) => {
                const lines: ReturnType<Decoration["range"]>[] = [];
                for (const cursor = state.field(field).iter(); cursor.value; cursor.next())
                    lines.push(
                        Decoration.line({ class: cursor.value.elementClass }).range(cursor.from),
                    );
                return Decoration.set(lines);
            }),
        ],
    });

// Page saves normalize the final newline. Native text files retain their exact contents.
export const pageGitDiffState = diffState(assembleDoc);
export const gitDiffState = diffState((text) => text);
