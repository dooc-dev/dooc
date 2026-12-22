import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { pageIssues, toolIssues } from "./edit-issue-lines.js";
import { fileReferences } from "./file-references.js";
import { documentIssues } from "./page-issues.js";

it("counts each reference once and retains the authored line in included documents", () => {
    const body = "[See](guide.md#absent)\n\n![File](absent.svg)\n\n[Again](guide.md#absent)";
    const origin = "sub/dooc.yaml";
    const link = 'Document link "sub/guide.md#absent" refers to a missing heading';
    const errors = [link, '"sub/absent.svg" is not in figures/', link];
    const issues = documentIssues(
        { body, errors, origin },
        { "sub/absent.svg": ["File not found"] },
        fileReferences(body, undefined, origin),
    );
    expect(issues.sort((a, b) => a.line - b.line)).toEqual([
        { kind: "reference", line: 1 },
        { kind: "reference", line: 3 },
        { kind: "reference", line: 5 },
    ]);
});

it("keeps conflict examples in code fences out of document counts", () => {
    const block = "<<<<<<< ours\nA\n=======\nB\n>>>>>>> topic";
    const body = ["```text", block, "```", "", block].join("\r\n");
    expect(documentIssues({ body, errors: [] }, {}, [])).toEqual([{ kind: "conflict", line: 9 }]);
});

it("preserves validation markers when the save response arrives last", () => {
    const state = EditorState.create({
        doc: "Title\nText",
        extensions: [pageIssues.field, toolIssues.field],
    });
    const checked = state.update({
        effects: toolIssues.set.of([{ kind: "validation", line: 2 }]),
    }).state;
    const saved = checked.update({ effects: pageIssues.set.of([]) }).state;
    expect(saved.field(toolIssues.field).gutter.size).toBe(1);
    const edited = saved.update({
        changes: { from: 0, to: saved.doc.length, insert: "Fixed" },
    }).state;
    expect(edited.field(toolIssues.field).gutter.size).toBe(0);
});

it("retains repeated missing links and suppresses only occupied diagnostic lines", () => {
    const body = "[A](x.md)\n\n[A](x.md)\n\n<<<<<<< ours";
    const missing = 'Document link "x.md" is unresolved';
    const errors = [
        "L5: invalid",
        missing,
        "L1: invalid",
        missing,
        missing,
        "figures/a:variant: missing",
        '"a:variant" is not in figures/',
        "L4: duplicate",
        "L0007: broken REFERENCE",
        "L7: duplicate",
        "unlocated",
        "unlocated",
    ];
    expect(
        documentIssues(
            { body, errors },
            {
                "figures/a": ["missing"],
                "figures/a:variant": ["missing"],
                valid: [],
            },
            [
                { kind: "figure", file: "figures/a:variant", line: 4 },
                { kind: "figure", file: "figures/a:variant", line: 4 },
                { kind: "figure", file: "valid", line: 6 },
            ],
        ),
    ).toEqual([
        { kind: "conflict", line: 5 },
        { kind: "reference", line: 4 },
        { kind: "reference", line: 4 },
        { kind: "reference", line: 1 },
        { kind: "reference", line: 3 },
        { kind: "reference", line: 0 },
        { kind: "reference", line: 7 },
        { kind: "validation", line: 0 },
        { kind: "validation", line: 0 },
    ]);
});
