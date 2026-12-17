import type { GitState } from "./git-types.js";

export const defaultBranch = (branches: string[], originHead?: string) =>
    originHead?.replace(/^refs\/remotes\/origin\//, "") ||
    ["main", "master"].find((name) => branches.includes(name)) ||
    "";

/** The message for a commit whose author left it blank. */
export const defaultCommitMessage = (state: GitState, all = false, merged?: string) => {
    if (state.mergeHead) return `Merge ${merged || state.mergeHead.slice(0, 7)}`;
    const paths = state.changes
        .filter(({ index }) => all || (index !== " " && index !== "?"))
        .map(({ path }) => path);
    return paths.length > 1
        ? `Update ${paths[0]} and ${paths.length - 1} more`
        : `Update ${paths[0] ?? "files"}`;
};

export const commitMessage = (state: GitState, input: Record<string, unknown>) => {
    const message = input.message ?? "";
    if (typeof message !== "string" || message.length > 65_536 || message.includes("\0"))
        throw new Error("Invalid Git request text");
    return message.trim() ? message : defaultCommitMessage(state, input.all === true);
};

export const canAutoCommit = (state: GitState, primary: string, allowDefault = false) =>
    !!primary &&
    !!state.branch &&
    !!state.head &&
    (allowDefault || state.branch !== primary) &&
    !state.branchSync?.reviewOpen &&
    !state.mergeHead &&
    state.changes.every(({ index }) => index === " " || index === "?");

export const savedChange = (state: GitState, primary: string, input: Record<string, unknown>) => {
    if (
        !canAutoCommit(state, primary, input.defaultBranch === primary) ||
        input.branch !== state.branch
    )
        throw new Error("Repository changed. Reload before continuing.");
    const file = state.changes.find(({ path }) => path === input.path);
    if (!file || !["M", "?"].includes(file.worktree) || typeof input.content !== "string")
        throw new Error("Changed file not found");
    return file;
};
