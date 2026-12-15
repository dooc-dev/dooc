import type { GitState } from "./git-types.js";

export const defaultBranch = (branches: string[], originHead?: string) =>
    originHead?.replace(/^refs\/remotes\/origin\//, "") ||
    ["main", "master"].find((name) => branches.includes(name)) ||
    "";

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
