import { compute, EngineError } from "./compute.js";

export type IssueKind = "conflict" | "reference" | "validation";
export interface PageIssue {
    kind: IssueKind;
    /** One-based editor line, or zero for a file-level error. */
    line: number;
}

interface IssueInput {
    conflicts: number[];
    failed: string[];
    files: [string, number][];
    links: [string, number][];
    errors: string[];
}

// Keep authored references in source order, even when several use the same line.
// Only general diagnostics can be hidden by a more specific issue on that line.
export function aggregateIssues(input: IssueInput): PageIssue[] {
    const { conflicts, files, errors } = input;
    return compute<PageIssue[]>("issues", input, undefined, (rows) => {
        if (
            rows.length < conflicts.length ||
            rows.length > conflicts.length + files.length + errors.length ||
            rows.some(
                (row, index) =>
                    !Number.isSafeInteger(row?.line) ||
                    row.line < 0 ||
                    (index < conflicts.length
                        ? row.kind !== "conflict" || row.line !== conflicts[index]
                        : row.kind !== "reference" && row.kind !== "validation"),
            )
        )
            throw new EngineError("response", "Invalid page issues");
    });
}
