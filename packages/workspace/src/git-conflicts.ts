import type { GitBranchCommit, GitState } from "./git-types.js";

export interface BranchChange {
    path: string;
    kind: "new" | "updated" | "deleted";
    binary?: boolean;
    truncated?: boolean;
    /** UTF-16 offsets into the shared patch, omitted when the preview is unavailable. */
    start?: number;
    end?: number;
}

/** The committed target and source, independent of the simulated merge result. */
export interface BranchComparison {
    additions: number;
    deletions: number;
    files: number;
    changes: BranchChange[];
    patch: string;
    limited?: boolean;
}

export const patchLimit = 100_000;

export const appendBranchPatch = (diff: BranchComparison, change: BranchChange, patch: string) => {
    const remaining = patchLimit - diff.patch.length;
    if (patch.length > remaining) diff.limited = true;
    if (!remaining) return;
    change.start = diff.patch.length;
    diff.patch += patch.slice(0, remaining);
    change.end = diff.patch.length;
    if (patch.length > remaining) change.truncated = true;
};

export interface BranchConflicts {
    incoming: string;
    diff?: BranchComparison;
    alreadyMerged?: boolean;
    /** Local committer times at both tips (YYYY-MM-DDTHH:mm:ss in each recorded time zone). */
    dates?: { current: string; incoming: string };
    files: { path: string; text: string | null }[];
}

export interface MergeHistory {
    commits: GitBranchCommit[];
    more: boolean;
}

/** Resolve the row against the reviewed range before allowing a commit diff. */
export const mergeHistory = async (
    input: Record<string, unknown>,
    incoming: string,
    list: (offset: number, limit: number) => Promise<(GitBranchCommit & { parent?: string })[]>,
    compare: (parent: string, oid: string) => Promise<BranchComparison>,
): Promise<MergeHistory | BranchComparison> => {
    if (input.incoming !== incoming)
        throw new Error("Incoming branch changed. Check conflicts again.");
    const offset = input.offset ?? 0;
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0)
        throw new Error("Invalid commit");
    if (input.commit !== undefined) {
        const [row] = await list(offset, 1);
        if (!row || row.oid !== input.commit) throw new Error("Invalid commit");
        return compare(row.parent ?? "", row.oid);
    }
    const size = 30;
    const rows = await list(offset, size + 1);
    return { commits: rows.slice(0, size), more: rows.length > size };
};

export interface ConflictBlock {
    from: number;
    middle: number;
    end: number;
    to: number;
    current: string;
    incoming: string;
}

// Offsets refer to the complete source, including the newline after the closing marker.
export const conflictBlocks = (text: string) => {
    const blocks: ConflictBlock[] = [];
    let start: RegExpExecArray | undefined;
    let divider: RegExpExecArray | undefined;
    let incomplete = false;
    for (const match of text.matchAll(/^(<{7}|={7}|>{7}|\|{7})(?: [^\r\n]*)?(?:\r?\n|$)/gm)) {
        if (match[1] === "<<<<<<<") {
            if (start) incomplete = true;
            start = match;
            divider = undefined;
        } else if (match[1] === "=======" && start && !divider) {
            divider = match;
        } else if (match[1] === ">>>>>>>" && start && divider) {
            blocks.push({
                from: start.index,
                middle: divider.index,
                end: match.index,
                to: match.index + match[0].length,
                current: text.slice(start.index + start[0].length, divider.index),
                incoming: text.slice(divider.index + divider[0].length, match.index),
            });
            start = divider = undefined;
        } else incomplete = true;
    }
    return { blocks, incomplete: incomplete || !!start };
};

export const conflictText = (text: string, current: string, incoming: string): string | null => {
    if (text.length > 1024 * 1024 || /[\0\uFFFD]/.test(text)) return null;
    const { blocks, incomplete } = conflictBlocks(text);
    if (!blocks.length || incomplete) return null;
    return text
        .replace(/^<<<<<<< [^\r\n]*/gm, () => `<<<<<<< ${current}`)
        .replace(/^>>>>>>> [^\r\n]*/gm, () => `>>>>>>> ${incoming}`);
};

export const checkBranchPair = (state: GitState, input: Record<string, unknown>): string => {
    if (
        !state.head ||
        !state.branch ||
        state.branch !== input.target ||
        typeof input.branch !== "string" ||
        input.branch === state.branch ||
        !state.branches.includes(input.branch)
    )
        throw new Error("Choose two different local branches.");
    return input.branch;
};

/** Changed paths that keep the target's version. Conflicted paths need a resolution instead. */
export const skippedPaths = (
    preview: BranchConflicts,
    input: Record<string, unknown>,
): string[] => {
    const skip = input.skip ?? [];
    if (
        !Array.isArray(skip) ||
        skip.length > 10_000 ||
        skip.some(
            (path) =>
                typeof path !== "string" ||
                !path ||
                path.length > 4096 ||
                path.includes("\0") ||
                preview.files.some((file) => file.path === path),
        )
    )
        throw new Error("Invalid skipped files.");
    return [...new Set(skip as string[])];
};

export const checkResolutions = (
    state: GitState,
    preview: BranchConflicts,
    input: Record<string, unknown>,
): Map<string, string> => {
    if (state.changes.length || state.mergeHead)
        throw new Error("A clean working tree is required to merge.");
    if (preview.incoming !== input.incoming)
        throw new Error("Incoming branch changed. Check conflicts again.");
    const resolutions = input.resolutions;
    if (preview.alreadyMerged) throw new Error("Repository changed. Reload before continuing.");
    if (!Array.isArray(resolutions) || resolutions.length !== preview.files.length)
        throw new Error("Resolve all conflicts before merging.");
    const result = new Map<string, string>();
    for (const { path, text } of preview.files) {
        const value = resolutions.find((file) => file?.path === path)?.text;
        if (
            text === null ||
            typeof value !== "string" ||
            value.includes("\0") ||
            value.length > 2 * 1024 * 1024 ||
            /^(?:<{7}|={7}|>{7}|\|{7})(?: |\r?$)/m.test(value)
        )
            throw new Error("Resolve all conflicts before merging.");
        result.set(path, value);
    }
    return result;
};
