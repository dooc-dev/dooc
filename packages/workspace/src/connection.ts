import type { DocumentRevision } from "../../engine/src/core/document-version.js";
import type { WorkspaceClient } from "./client.js";
import type { PullRequestMergeProvider } from "./pull-request-merge.js";
import type { PullRequestOverview } from "./pull-request-overview.js";

export interface WorkspaceEditor {
    flushEdits(): Promise<void>;
    canPull(): boolean;
    /** Open an existing review on the active target branch. */
    openPullRequest(number: number): Promise<void>;
}

export interface WorkspaceConnection {
    id: string;
    label: string;
    family?: string;
    branch?: string;
    readOnly?: boolean;
    revision?: DocumentRevision;
    manifest?: string;
    /** Lifetime of the MCP tools provided by this workspace's browser Worker. */
    webMcpLifetime?: AbortSignal;
    /** The connected file service offers the in-tab tool catalog for this workspace. */
    serverWebMcp?: boolean;
    readonly branches?: readonly string[];
    /** Trusted, workspace-scoped implementation of the editor's PR merge operation. */
    pullRequestMerge?: PullRequestMergeProvider;
    /** Optional host Web Component in the editor's PR overview. */
    pullRequestOverview?: PullRequestOverview;
    /** Legacy host callback. PR reviews stay in the editor while the popup viewer is disabled. */
    openReview?(number: number): void;
    /** Legacy host option. The editor no longer has a form for drafts. */
    allowDraftPr?: boolean;
    /** Trusted host callbacks are never read from a document. */
    openWorkspace?(): void;
    /** Resolves once this document owns the page and the scripts are ready. */
    mounted?(editor?: WorkspaceEditor, error?: unknown): void;
    client: WorkspaceClient;
    fetch(input: string | URL, init?: RequestInit): Promise<Response>;
    /** Read a file's modification stamp in folders that sync only during workspace operations. */
    fileStamp?(file: string): Promise<string>;
    openBranch?(branch: string, create?: boolean): Promise<WorkspaceConnection>;
    openVersion?(version: string, manifest?: string): Promise<WorkspaceConnection>;
    close?(): void;
}

declare global {
    var __doocConnections:
        | {
              active: string;
              editor?: WorkspaceEditor;
              items: Map<string, WorkspaceConnection>;
          }
        | undefined;
}

const connections = () => (globalThis.__doocConnections ??= { active: "local", items: new Map() });

export const workspaceId = (): string => connections().active;
export const workspaceConnections = (): WorkspaceConnection[] => [...connections().items.values()];
export const workspaceConnection = (id = workspaceId()): WorkspaceConnection | undefined =>
    connections().items.get(id);

export const registerWorkspace = (connection: WorkspaceConnection): void => {
    if (connections().items.has(connection.id)) throw new Error("Workspace is already open");
    connections().items.set(connection.id, connection);
};

const openingBranches = new Map<string, Promise<WorkspaceConnection>>();

/** Reuse the branch's storage and drafts, including local folders that are never saved in the chooser. */
export const openBranchWorkspace = async (
    family: string,
    branch: string,
    create: boolean,
    open: () => Promise<WorkspaceConnection>,
): Promise<WorkspaceConnection> => {
    const existing = workspaceConnections().find(
        (connection) => connection.family === family && connection.branch === branch,
    );
    const key = JSON.stringify([family, branch]);
    const pending = openingBranches.get(key);
    if (create && (existing || pending)) throw new Error("Branch already has a workspace");
    if (existing) return existing;
    if (pending) return pending;
    const next = Promise.resolve()
        .then(open)
        .finally(() => openingBranches.delete(key));
    openingBranches.set(key, next);
    return next;
};

export const selectWorkspace = (id: string): void => {
    if (id !== "local" && !connections().items.has(id)) throw new Error("Workspace is not open");
    if (connections().active === id) return;
    connections().active = id;
    globalThis.dispatchEvent?.(new Event("dooc:workspace-selected"));
};

/** Self-contained because the page renderer also embeds this in inline event handlers. */
export function workspaceFetch(
    input: string | URL,
    init?: RequestInit,
    id?: string,
): Promise<Response> {
    const state = globalThis.__doocConnections;
    const connection = state?.items.get(id ?? state.active);
    return connection ? connection.fetch(input, init) : fetch(input, init);
}
