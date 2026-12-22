import { visit } from "unist-util-visit";
import { rebaseFileLinks } from "../../engine/src/compiler/files.js";
import { aggregateIssues, type PageIssue } from "../../engine/src/core/issues.js";
import { contentLinks, parseMdast } from "../../engine/src/core/markdown.js";
import type { FilePreviewResults, FileReference } from "./file-references.js";

export type { IssueKind, PageIssue } from "../../engine/src/core/issues.js";

export function documentIssues(
    entry: { body: string; origin?: string; errors: string[] },
    previews: FilePreviewResults,
    references: readonly FileReference[],
): PageIssue[] {
    const { body, origin, errors } = entry;
    const failed = Object.keys(previews).filter((file) => previews[file]?.length);
    const conflicts: number[] = [];
    if (body.includes("<<<<<<<")) {
        const lines = body.split(/\r?\n/);
        // A Markdown guide may contain a literal example of a Git conflict.
        visit(parseMdast(body), "code", ({ position }) => {
            if (position) lines.fill("", position.start.line - 1, position.end.line);
        });
        for (const [index, line] of lines.entries()) {
            if (/^<{7}(?: |$)/.test(line)) conflicts.push(index + 1);
        }
    }
    if (!errors.length && !failed.length)
        return conflicts.map((line) => ({ kind: "conflict", line }));
    const links = errors.some((error) => error.startsWith("Document link "))
        ? contentLinks(parseMdast(rebaseFileLinks(body, origin)))
        : [];
    return aggregateIssues({
        conflicts,
        failed,
        files: failed.length ? references.map(({ file, line }) => [file, line]) : [],
        links: links.map(({ url, position }) => [url, position?.start.line ?? 0]),
        errors,
    });
}
