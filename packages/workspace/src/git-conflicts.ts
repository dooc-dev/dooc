import type { GitState } from "./git-types.js";

export interface BranchConflicts {
    incoming: string;
    /** Local committer times at both tips (YYYY-MM-DDTHH:mm:ss in each recorded time zone). */
    dates?: { current: string; incoming: string };
    files: { path: string; text: string | null }[];
}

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
    if (
        !preview.files.length ||
        !Array.isArray(resolutions) ||
        resolutions.length !== preview.files.length
    )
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
