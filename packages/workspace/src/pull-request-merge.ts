import type { BranchConflicts } from "./git-conflicts.js";
import type { GitPullRequest } from "./git-types.js";

export interface PullRequestMergeInput {
    /** The exact request displayed, including both reviewed commit IDs when supplied. */
    pullRequest: Readonly<GitPullRequest>;
    method: string;
    skip: readonly string[];
    resolutions: readonly { path: string; text: string }[];
    message?: string;
}

/** Inject this on the trusted workspace connection. The host owns all publication policy. */
export interface PullRequestMergeProvider {
    /** In display order. An empty list makes this a review-only connection. */
    methods: readonly string[];
    /** Enable only when merge can keep the target version of the supplied paths. */
    allowSkip?: boolean;
    /** Offer an editable commit message in the confirmation. */
    commitMessage?: boolean;
    /** Supply a complete comparison to enable inline conflict resolution. */
    compare?(pullRequest: Readonly<GitPullRequest>): Promise<BranchConflicts>;
    /** Revalidate access and the reviewed revision at the write. Reject on failure. */
    merge(input: PullRequestMergeInput): Promise<void>;
}

/** Never silently drop file decisions when forwarding a whole-request operation. */
export function checkMerge(provider: PullRequestMergeProvider, input: PullRequestMergeInput) {
    const { pullRequest, method, skip, resolutions } = input;
    if (pullRequest.draft || (pullRequest.state ?? "open") !== "open")
        throw new Error("Pull request changed. Reload before continuing.");
    if (!method || !provider.methods.includes(method)) throw new Error("Invalid merge method");
    if ((skip.length && !provider.allowSkip) || (resolutions.length && !provider.compare))
        throw new Error("Invalid merge resolution");
}
