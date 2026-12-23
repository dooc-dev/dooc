import type { GitContext, GitOrigin, GitOriginState, GitState } from "./git-types.js";

export const readGitOrigin = async (
    state: GitState,
    origin: GitOrigin,
    context: GitContext,
    includePullRequests: boolean,
    openOnly: boolean,
) => {
    let data: GitOriginState = { url: "", defaultBranch: "", pullRequests: [] };
    if (includePullRequests) {
        try {
            data = await origin.read(context, openOnly);
            if (openOnly) state.openPullRequestsOnly = true;
        } catch (error) {
            state.originError = error instanceof Error ? error.message : String(error);
        }
    } else state.pullRequestsLoaded = false;
    state.origin = {
        ...data,
        name: origin.name,
        capabilities: origin.capabilities,
        ...(origin.readFiles ? { canReadFiles: true } : {}),
    };
};

/** Files of a request, read from the provider for exactly the displayed commits. */
export const readReviewFiles = async (
    origin: GitOrigin | undefined,
    context: GitContext,
    input: Record<string, unknown>,
) => {
    const { number, headCommit, base, baseCommit } = input;
    const oid = (value: unknown): value is string =>
        typeof value === "string" && /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(value);
    if (
        typeof number !== "number" ||
        !Number.isSafeInteger(number) ||
        number < 1 ||
        !oid(headCommit) ||
        (baseCommit !== undefined && !oid(baseCommit)) ||
        typeof base !== "string" ||
        !base.trim() ||
        base.length > 256 ||
        base.includes("\0")
    )
        throw new Error("Invalid pull request revision");
    const target = { number, headCommit, base, ...(baseCommit ? { baseCommit } : {}) };
    const page = input.page ?? 1;
    if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1)
        throw new Error("Invalid pull request file page");
    if (!origin?.readFiles) throw new Error("Pull request files are unavailable");
    return origin.readFiles(context, target, page);
};
