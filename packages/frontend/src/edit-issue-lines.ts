import { type EditorState, RangeSet, StateEffect, StateField } from "@codemirror/state";
import { GutterMarker, lineNumberMarkers } from "@codemirror/view";
import type { PageIssue } from "./page-issues.js";

class IssueMarker extends GutterMarker {
    override elementClass = "cm-issue";
}
const marker = new IssueMarker();
export const issueLines = (state: EditorState, lines: Iterable<number>) =>
    RangeSet.of(
        [...new Set(lines)]
            .filter((line) => line > 0 && line <= state.doc.lines)
            .map((line) => marker.range(state.doc.line(line).from)),
        true,
    );

const markers = (state: EditorState, issues: PageIssue[]) => ({
    issues,
    gutter: issueLines(
        state,
        issues.map(({ line }) => line),
    ),
});

// A saved preview can arrive after lint results for the same document.
// Each producer replaces only its own findings.
function issueSource(keepDuringPreview: boolean) {
    const set = StateEffect.define<PageIssue[]>();
    const field = StateField.define<ReturnType<typeof markers>>({
        create: (state) => markers(state, []),
        update(value, transaction) {
            const change = transaction.effects.find((effect) => effect.is(set));
            if (change) return markers(transaction.state, change.value);
            if (!transaction.docChanged || !value.issues.length) return value;
            if (!keepDuringPreview) return markers(transaction.state, []);
            return { issues: value.issues, gutter: value.gutter.map(transaction.changes) };
        },
        provide: (field) => lineNumberMarkers.from(field, (value) => value.gutter),
    });
    return { field, set };
}

export const pageIssues = issueSource(true);
export const toolIssues = issueSource(false);
