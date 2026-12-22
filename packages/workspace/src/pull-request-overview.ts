import type { GitPullRequest } from "./git-types.js";

/** One position in a provider's paged Git patch. A missing line selects the file. */
export interface PullRequestLocation {
    path: string;
    page?: number;
    line?: number;
    endLine?: number;
    side?: "LEFT" | "RIGHT";
}

export interface PullRequestOverviewContext {
    readonly workspace: string;
    readonly pullRequest: Readonly<GitPullRequest>;
    /** Optional host controls beside the PR title, visible only on the overview. */
    readonly header?: HTMLElement;
    /** Optional host actions beside the native Changes count. */
    readonly changesHeader?: HTMLElement;
    /** Optional shadow styles for compact checkboxes, .dooc-compose and .dooc-primary. */
    readonly controlStyles?: string;
    /** Aborted when this comparison closes, is replaced or fails to open. */
    readonly signal: AbortSignal;
    isCurrent(): boolean;
    showOverview(): void;
    /** Search loaded patch pages for /path or @Lstart-Lend on one side of the diff. */
    completeLocations?(
        token: string,
        file?: string,
    ): (PullRequestLocation & { page: number; text?: string })[];
    showFile(location: PullRequestLocation): Promise<void>;
    /** Replace the element's current status. A reason disables both merge controls. */
    setStatus(status: { blockMerge?: string; dirty?: boolean }): void;
    refreshGutter(): void;
}

/** Return a fresh custom element from trusted host code, never a tag from a document. */
export interface PullRequestOverviewElement extends HTMLElement {
    fileAction?(location: PullRequestLocation & { page: number }): HTMLElement;
    gutter?(location: PullRequestLocation & { page: number }): HTMLElement;
}

export type PullRequestOverview = (
    context: PullRequestOverviewContext,
) => PullRequestOverviewElement;
