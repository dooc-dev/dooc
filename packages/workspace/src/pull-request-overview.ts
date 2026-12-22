import type { GitPullRequest } from "./git-types.js";

/** One position in a provider's paged Git patch. A missing line selects the file. */
export interface PullRequestLocation {
    path: string;
    page?: number;
    line?: number;
    side?: "LEFT" | "RIGHT";
}

export interface PullRequestOverviewContext {
    readonly workspace: string;
    readonly pullRequest: Readonly<GitPullRequest>;
    /** Aborted when this comparison closes, is replaced or fails to open. */
    readonly signal: AbortSignal;
    isCurrent(): boolean;
    showOverview(): void;
    showFile(location: PullRequestLocation): Promise<void>;
    /** Replace the element's current status. A reason disables both merge controls. */
    setStatus(status: { blockMerge?: string; dirty?: boolean }): void;
    refreshGutter(): void;
}

/** Return a fresh custom element from trusted host code, never a tag from a document. */
export interface PullRequestOverviewElement extends HTMLElement {
    gutter?(location: PullRequestLocation & { page: number }): HTMLElement;
}

export type PullRequestOverview = (
    context: PullRequestOverviewContext,
) => PullRequestOverviewElement;
