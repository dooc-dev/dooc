export interface GitContext {
    root: string;
    branch: string;
    head: string;
}

export interface GitPullRequest {
    number: number;
    title: string;
    body: string;
    url: string;
    head: string;
    /** Qualified source branch when the pull request comes from a fork. */
    forkHead?: string;
    base: string;
    baseCommit?: string;
    headCommit: string;
    draft: boolean;
    status: string;
    state?: "open" | "closed" | "merged";
}

export const gitMergeMethods = ["merge", "squash", "rebase"] as const;
type GitMergeMethod = (typeof gitMergeMethods)[number];

export function gitMergeMethod(
    value: unknown,
    allowed: readonly GitMergeMethod[] = gitMergeMethods,
) {
    const method = gitMergeMethods.find((entry) => entry === value && allowed.includes(entry));
    if (!method) throw new Error("Invalid merge method");
    return method;
}

export interface GitOriginState {
    url: string;
    defaultBranch: string;
    pullRequests: GitPullRequest[];
    mergeMethods?: readonly GitMergeMethod[];
}

export type GitReviewTarget = Pick<GitPullRequest, "number" | "headCommit" | "base" | "baseCommit">;
export type GitReviewEvent = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";
export interface GitReviewFiles {
    files: {
        path: string;
        previousPath?: string;
        additions: number;
        deletions: number;
        patch?: string;
    }[];
    nextPage?: number;
    limited?: boolean;
}

export type GitOriginAction =
    | { action: "fetch" | "pull" }
    /** `commit` publishes the branch up to that commit instead of its tip. */
    | { action: "push"; commit?: string }
    | {
          action: "createPr";
          title: string;
          body: string;
          base: string;
          draft: boolean;
          /** The published commit, when the branch was pushed up to an earlier commit. */
          commit?: string;
      }
    | { action: "updatePr"; number: number; title: string; body: string; previous: GitPullRequest }
    | ({ action: "reviewPr"; event: GitReviewEvent; body: string } & GitReviewTarget)
    | {
          action: "mergePr";
          number: number;
          method: GitMergeMethod;
          previous: GitPullRequest;
      };

/** Injected by the host, never by dooc.yaml. The host owns credentials and remote policy. */
export interface GitOrigin {
    name: string;
    capabilities: readonly GitOriginAction["action"][];
    read(context: GitContext, openOnly?: boolean): Promise<GitOriginState>;
    readFiles?(context: GitContext, target: GitReviewTarget, page: number): Promise<GitReviewFiles>;
    execute(context: GitContext, request: GitOriginAction): Promise<void>;
}

export interface GitChange {
    path: string;
    index: string;
    worktree: string;
}

export type GitDiffSide = "staged" | "unstaged";

export const gitDiffSide = (side: unknown): GitDiffSide | undefined => {
    if (side === undefined || side === "staged" || side === "unstaged") return side;
    throw new Error("Invalid Git diff side");
};

export interface GitBranchTip {
    branch: string;
    oid: string;
}

export interface GitBranchActions {
    fetch: boolean;
    origin: GitBranchTip[];
    removable: GitBranchTip[];
}

export const selectedBranchTip = (actions: GitBranchActions, input: Record<string, unknown>) => {
    const choices = input.action === "trackBranch" ? actions.origin : actions.removable;
    const tip = choices.find(({ branch }) => branch === input.branch);
    if (!tip || tip.oid !== input.oid)
        throw new Error("Repository changed. Reload before continuing.");
    return tip;
};

export interface GitState {
    repo: string;
    branch: string;
    head: string;
    version: string;
    mergeHead?: string;
    branches: string[];
    branchActions?: GitBranchActions;
    branchSync?: {
        project?: string;
        defaultBranch: string;
        pull: boolean;
        push?: boolean;
        personalBranch?: string;
        unpublished?: number;
        remoteChanged?: boolean;
        reviewOpen?: boolean;
    };
    branchWorkspaces?: { manifest: string; unavailable: string[]; canCreate: boolean };
    changes: GitChange[];
    scopedDiff?: boolean;
    localCapabilities?: string[];
    stash?: { id: string; label: string };
    upstream: string;
    ahead: number;
    behind: number;
    pullRequestsLoaded?: false;
    openPullRequestsOnly?: true;
    origin?: GitOriginState & {
        name: string;
        capabilities: readonly GitOriginAction["action"][];
        canReadFiles?: boolean;
    };
    originError?: string;
}

/** A commit of the open branch that a pull request can end at. */
export interface GitBranchCommit {
    oid: string;
    date: string;
    subject: string;
}
