import { patchLimit } from "../../workspace/src/git-conflicts.js";
import type { PullRequestLocation } from "../../workspace/src/pull-request-overview.js";
import { lineReference } from "./line-reference.js";

type FilePatch = { path: string; page: number; patch?: string };
type Candidate = PullRequestLocation & { page: number; text?: string };

// Context uses the new side. Only a removed line belongs to the old side.
export function patchCounter() {
    let left = 0;
    let right = 0;
    return (text: string) => {
        if (text.startsWith("@@")) {
            const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
            left = Number(range?.[1]);
            right = Number(range?.[2]);
            return;
        }
        if (!/^[+ -]/.test(text)) return;
        const side = text.startsWith("-") ? "LEFT" : "RIGHT";
        const line = side === "LEFT" ? left : right;
        if (!text.startsWith("+")) left++;
        if (side === "RIGHT") right++;
        if (line > 0) return { line, side } as const;
    };
}

export function completeLocations(
    files: FilePatch[],
    token: string,
    selected: string,
): Candidate[] {
    if (token.startsWith("/")) {
        const part = token.slice(1).toLowerCase();
        return files
            .filter(({ path }) => path.toLowerCase().includes(part))
            .slice(0, 12)
            .map(({ path, page }) => ({ path, page }));
    }
    if (!/^@L(?:\d+(?:-L?\d+)?)?$/.test(token)) return [];
    const file = selected ? files.find((item) => item.path === selected) : files[0];
    if (!file?.patch) return [];
    const { path, page } = file;
    const next = patchCounter();
    const rows: (Candidate & { line: number })[] = [];
    const visible = file.patch.slice(0, patchLimit).split("\n", 400);
    let inHunk = false;
    for (const text of visible) {
        if (text.startsWith("@@")) inHunk = true;
        if (!inHunk) continue;
        const at = next(text);
        if (at) rows.push({ ...at, path, page, text: text.slice(1, 121) });
    }
    if (token === "@L") return rows.slice(0, 12);
    const range = lineReference(token);
    if (!range) return [];
    const { start, end } = range;
    const result: Candidate[] = [];
    for (const row of rows) {
        if (row.line !== start) continue;
        if (start === end) result.push(row);
        else if (
            rows.filter((r) => r.side === row.side && r.line >= start && r.line <= end).length ===
            end - start + 1
        )
            result.push({ ...row, endLine: end });
    }
    return result;
}
