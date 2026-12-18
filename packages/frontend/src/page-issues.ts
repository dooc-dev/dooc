import { visit } from "unist-util-visit";
import { rebaseFileLinks } from "../../engine/src/compiler/files.js";
import { contentLinks, parseMdast } from "../../engine/src/core/markdown.js";
import type { FilePreviewResults, FileReference } from "./file-references.js";

export type IssueKind = "conflict" | "reference" | "validation";
export interface PageIssue {
    kind: IssueKind;
    /** One-based editor line, or zero for a file-level error. */
    line: number;
}

// The same missing asset can be reported by both the compiler and the preview.
// Count each authored reference once, and keep repeated uses on their own lines.
export function documentIssues(
    entry: { body: string; origin?: string; errors: string[] },
    previews: FilePreviewResults,
    references: readonly FileReference[],
): PageIssue[] {
    const { body, origin, errors } = entry;
    const failed = new Set(Object.keys(previews).filter((file) => previews[file]?.length));
    const issues: PageIssue[] = [];
    if (body.includes("<<<<<<<")) {
        const lines = body.split(/\r?\n/);
        // A Markdown guide may contain a literal example of a Git conflict.
        visit(parseMdast(body), "code", ({ position }) => {
            if (position) lines.fill("", position.start.line - 1, position.end.line);
        });
        for (const [index, line] of lines.entries()) {
            if (/^<{7}(?: |$)/.test(line)) issues.push({ kind: "conflict", line: index + 1 });
        }
    }
    if (!errors.length && !failed.size) return issues;
    if (failed.size)
        for (const { line, file } of references) {
            if (failed.has(file)) issues.push({ kind: "reference", line });
        }
    const links = errors.some((error) => error.startsWith("Document link "))
        ? contentLinks(parseMdast(rebaseFileLinks(body, origin)))
        : [];
    for (const error of errors) {
        const url = /^Document link "(.+)" (?:is unresolved|refers to a missing heading)/.exec(
            error,
        )?.[1];
        if (url) {
            const match = links.findIndex((link) => link.url === url);
            const link = match < 0 ? undefined : links.splice(match, 1)[0];
            issues.push({ kind: "reference", line: link?.position?.start.line ?? 0 });
            continue;
        }
        if (
            [...failed].some(
                (file) =>
                    error.startsWith(`${file}:`) ||
                    error.startsWith(`"${file.replace(/^figures\//, "")}" is not in figures/`),
            )
        )
            continue;
        const line = Number(/^L(\d+):/.exec(error)?.[1]) || 0;
        if (line && issues.some((issue) => issue.line === line)) continue;
        issues.push({
            kind: /link|reference|file preview/i.test(error) ? "reference" : "validation",
            line,
        });
    }
    return issues;
}
