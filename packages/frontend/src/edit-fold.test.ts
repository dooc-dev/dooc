import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, foldable, foldEffect } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { inlineFoldMarkers } from "./edit-fold.js";
import { editorSetup } from "./edit-setup.js";

// State creation has a parsing time budget; these tests have no browser parse worker.
const parsed = (state: EditorState): EditorState => {
    ensureSyntaxTree(state, state.doc.length, 1000);
    return state.update({}).state;
};

const buttons = (state: EditorState) => {
    const result: number[] = [];
    inlineFoldMarkers({ state, visibleRanges: [{ from: 0, to: state.doc.length }] }).between(
        0,
        state.doc.length,
        (from) => {
            result.push(from);
        },
    );
    return result;
};

describe("inline fold buttons", () => {
    it("folds a heading through its descendants without crossing a peer or parent heading", () => {
        const doc =
            "# Parent\nIntro\n## Child\nChild body\n### Grandchild\nDeep body\n```md\n# Code, not a heading\n```\n## Sibling\nSibling body\n# Next\nNext body";
        const state = parsed(EditorState.create({ doc, extensions: [markdown(), editorSetup] }));
        for (const [heading, last] of [
            ["# Parent", "Sibling body"],
            ["## Child", "```\n## Sibling"],
            ["### Grandchild", "```\n## Sibling"],
            ["## Sibling", "Sibling body"],
        ] as const) {
            const line = state.doc.lineAt(doc.indexOf(heading));
            const range = foldable(state, line.from, line.to);
            const end = last.startsWith("```")
                ? doc.indexOf(last) + 3
                : doc.indexOf(last) + last.length;
            expect(range).toEqual({ from: line.to, to: end });
        }
    });

    it("places controls at heading and fence line ends and updates on folding", () => {
        let state = parsed(
            EditorState.create({
                doc: "## Heading\n\nParagraph\n\n```js\nx()\n```\n",
                extensions: [markdown(), editorSetup],
            }),
        );
        expect(buttons(state)).toEqual([
            state.doc.line(1).to,
            state.doc.line(1).to,
            state.doc.line(5).to,
        ]);
        const range = foldable(state, 0, state.doc.line(1).to);
        if (!range) throw new Error("Expected heading fold range");
        state = state.update({ effects: foldEffect.of(range) }).state;
        expect(buttons(state).filter((pos) => pos === state.doc.line(1).to)).toHaveLength(1);
    });
    it("does not add controls to plain paragraphs", () => {
        const state = EditorState.create({
            doc: "Plain paragraph",
            extensions: [markdown(), editorSetup],
        });
        expect(buttons(state)).toEqual([]);
    });

    it.each([
        "```\nx()\n```\n",
        "# Heading\n\nParagraph\n",
    ])("keeps the control after the cursor while typing at the line end: %s", (doc) => {
        let state = parsed(EditorState.create({ doc, extensions: [markdown(), editorSetup] }));
        for (const char of "typescript") {
            const end = state.doc.line(1).to;
            state = parsed(
                state.update({
                    changes: { from: end, insert: char },
                    selection: { anchor: end + 1 },
                }).state,
            );
            const markers = inlineFoldMarkers({
                state,
                visibleRanges: [{ from: 0, to: state.doc.length }],
            });
            const marker = markers.iter();
            expect(marker.value).not.toBeNull();
            expect(marker.from).toBe(state.selection.main.head);
            expect(marker.value?.startSide).toBeGreaterThan(0);
        }
    });
});
