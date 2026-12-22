import { compute, EngineError, engineEnabled } from "./compute.js";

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

const validLine = (n: number) =>
    Number.isInteger(n) && n >= 0 && n <= 0xffffffff && !Object.is(n, -0);

function supported({ conflicts, failed, files, links, errors }: IssueInput) {
    if (conflicts.length + failed.length + files.length + links.length + errors.length > 100_000)
        return false;
    let size = 0;
    const valid = (text: string) => {
        size += text.length;
        return size <= 2 << 20 && !/[\uD800-\uDFFF]/u.test(text);
    };
    const position = ([name, line]: [string, number]) => validLine(line) && valid(name);
    return (
        conflicts.every(validLine) &&
        failed.every(valid) &&
        files.every(position) &&
        links.every(position) &&
        errors.every((message) => valid(message) && !/^L\d{10,}:/.test(message))
    );
}

// When one filename contains another followed by a colon, the shorter
// prefix covers both. After pruning only the nearest predecessor can match.
function previewMatcher(failed: string[]) {
    const names = failed.flatMap((file) => [
        `${file}:`,
        `"${file.replace(/^figures\//, "")}" is not in figures/`,
    ]);
    const prefixes: string[] = [];
    for (const name of names.sort()) {
        const previous = prefixes.at(-1);
        if (!previous || !name.startsWith(previous)) prefixes.push(name);
    }
    return (message: string) => {
        let start = 0;
        let end = prefixes.length;
        while (start < end) {
            const mid = Math.floor((start + end) / 2);
            if ((prefixes[mid] as string) <= message) start = mid + 1;
            else end = mid;
        }
        return start > 0 && message.startsWith(prefixes[start - 1] as string);
    };
}

// Keep authored references in source order, even when several use the same line.
// Only general diagnostics can be hidden by a more specific issue on that line.
export function aggregateIssues(input: IssueInput): PageIssue[] {
    const { conflicts, failed, files, links, errors } = input;
    if (engineEnabled("issues") && supported(input)) {
        const result = compute<PageIssue[]>("issues", input, undefined, (rows) => {
            if (
                rows.length < conflicts.length ||
                rows.length > conflicts.length + files.length + errors.length ||
                rows.some(
                    (row, index) =>
                        !validLine(row?.line) ||
                        (index < conflicts.length
                            ? row.kind !== "conflict" || row.line !== conflicts[index]
                            : row.kind !== "reference" && row.kind !== "validation"),
                )
            )
                throw new EngineError("response", "Invalid page issues");
        });
        if (result) return result;
    }

    const issues: PageIssue[] = conflicts.map((line) => ({ kind: "conflict", line }));
    const occupied = new Set(conflicts);
    const unavailable = new Set(failed);
    const previewError = previewMatcher(failed);
    const reference = (line: number) => {
        occupied.add(line);
        issues.push({ kind: "reference", line });
    };
    for (const [file, line] of files) if (unavailable.has(file)) reference(line);
    const positions = new Map<string, number[]>();
    for (let i = links.length - 1; i >= 0; i--) {
        const [url, line] = links[i] as [string, number];
        const lines = positions.get(url);
        if (lines) lines.push(line);
        else positions.set(url, [line]);
    }
    for (const error of errors) {
        const url = /^Document link "(.+)" (?:is unresolved|refers to a missing heading)/.exec(
            error,
        )?.[1];
        if (url) {
            reference(positions.get(url)?.pop() ?? 0);
            continue;
        }
        if (previewError(error)) continue;
        const line = Number(/^L(\d+):/.exec(error)?.[1]) || 0;
        if (line && occupied.has(line)) continue;
        occupied.add(line);
        issues.push({
            kind: /link|reference|file preview/i.test(error) ? "reference" : "validation",
            line,
        });
    }
    return issues;
}
