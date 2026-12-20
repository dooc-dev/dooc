import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace, type WorkspaceClient } from "../../workspace/src/client.js";
import { workspaceConnections } from "../../workspace/src/connection.js";
import type { GitBranchTip, GitState } from "../../workspace/src/git-types.js";
import { groupChanges } from "./git-changes.js";

const connectedBranches = (workspace: string) => {
    const connections = workspaceConnections();
    const family = connections.find((item) => item.id === workspace)?.family;
    return new Set(
        connections.flatMap((item) =>
            !item.readOnly &&
            (item.id === workspace || (family !== undefined && item.family === family))
                ? [...(item.branches ?? []), ...(item.branch ? [item.branch] : [])]
                : [],
        ),
    );
};

export const incomingBranches = (workspace: string, state: GitState) => {
    const branches = new Set([...state.branches, ...connectedBranches(workspace)]);
    branches.delete(state.branch);
    return [...branches];
};

export const unusedBranches = (workspace: string, tips: GitBranchTip[]) => {
    const opened = connectedBranches(workspace);
    return tips.filter(({ branch }) => !opened.has(branch));
};

export interface WorkspaceOption {
    id: string;
    label: string;
    branch?: string;
    workspace?: string;
    head?: string;
    change?: "added" | "modified" | "deleted";
    missingManifest?: string;
    create?: boolean;
    mergeTarget?: string;
    syncBranch?: string;
    sync?: NonNullable<GitState["branchSync"]> & {
        project: string;
        branch: string;
        firstPush?: boolean;
    };
    incoming?: string[];
    manage?: "fetch" | "delete";
    conflicts?: string[];
}

// Only selector reads share work. A command always gets a fresh preflight snapshot.
const pending = new WeakMap<WorkspaceClient, Promise<GitState | undefined>>();
const last = new WeakMap<WorkspaceClient, GitState>();
const readBranches = (client: WorkspaceClient) => {
    const running = pending.get(client);
    if (running) return running;
    const task = client
        .request<GitState>("git", { action: "branches" })
        .then(
            (state) => {
                last.set(client, state);
                return state;
            },
            (error) => {
                if (error instanceof Error && /not a git repository/i.test(error.message))
                    last.delete(client);
                return last.get(client);
            },
        )
        .finally(() => pending.delete(client));
    pending.set(client, task);
    return task;
};

export const readWorkspaceOptions = async (
    workspace: string,
    localLabel?: string,
    onPeer?: (options: WorkspaceOption[]) => void,
): Promise<WorkspaceOption[]> => {
    const connections = workspaceConnections();
    const ids = new Set([workspace, ...connections.map(({ id }) => id)]);
    if (localLabel !== undefined) ids.add("local");
    const states = new Map<string, GitState>();
    const options = () => workspaceRows(workspace, localLabel, connections, states);
    let ready = false;
    let queued = false;
    const reads = new Map<string, Promise<void>>();
    for (const id of ids) {
        let client: WorkspaceClient;
        try {
            client = pageWorkspace(id);
        } catch {
            continue;
        }
        const cached = last.get(client);
        if (cached) states.set(id, cached);
        reads.set(
            id,
            readBranches(client).then((state) => {
                if (state) states.set(id, state);
                else states.delete(id);
                if (!ready || !onPeer || queued || cached === state) return;
                // Publish after the caller receives its initial rows, once per group of replies.
                queued = true;
                queueMicrotask(() => {
                    queued = false;
                    onPeer(options());
                });
            }),
        );
    }
    // A disconnected or busy sibling must not hold up the active branch controls.
    if (onPeer) await reads.get(workspace);
    else await Promise.all(reads.values());
    ready = true;
    return options();
};

const workspaceRows = (
    workspace: string,
    localLabel: string | undefined,
    connections: ReturnType<typeof workspaceConnections>,
    states: Map<string, GitState>,
): WorkspaceOption[] => {
    const options: WorkspaceOption[] = connections.map(({ id, label }) => ({ id, label }));
    if (localLabel !== undefined && !options.some(({ id }) => id === "local"))
        options.unshift({ id: "local", label: localLabel });
    if (!options.some(({ id }) => id === workspace))
        options.unshift({ id: workspace, label: workspace });
    for (const option of options) {
        const state = states.get(option.id);
        if (!state) continue;
        if (option.id === workspace && state.branchSync) option.head = state.head;
        const conflicts = groupChanges(state.changes).conflicts;
        if (conflicts.length) {
            const prefix = manifestDirectory(state.branchWorkspaces?.manifest);
            option.conflicts = conflicts.map(({ path }) =>
                path.startsWith(prefix) ? path.slice(prefix.length) : path,
            );
        }
        if (state.branchWorkspaces?.unavailable.includes(state.branch))
            option.missingManifest = state.branchWorkspaces.manifest;
        if (state.changes.length)
            option.change = state.changes.some(({ index, worktree }) =>
                /[A?]/.test(index + worktree),
            )
                ? "added"
                : state.changes.every(({ index, worktree }) => /^[ D]+$/.test(index + worktree))
                  ? "deleted"
                  : "modified";
    }
    const family = connections.find(({ id }) => id === workspace)?.family;
    const related = connections.filter(
        (connection) =>
            connection.id === workspace || (family !== undefined && connection.family === family),
    );
    const sources = new Set([workspace, ...related.map(({ id }) => id)]);
    const opened = new Set([
        ...related.flatMap(({ branch }) => (branch ? [branch] : [])),
        ...[...sources].flatMap((id) => states.get(id)?.branch || []),
    ]);
    for (const id of sources) {
        const state = states.get(id);
        if (!state) continue;
        const saved = related.find((connection) => connection.id === id)?.branches ?? [];
        for (const branch of new Set([...state.branches, ...saved])) {
            if (!branch) continue;
            const missingManifest =
                !saved.includes(branch) && state.branchWorkspaces?.unavailable.includes(branch)
                    ? state.branchWorkspaces.manifest
                    : undefined;
            if (opened.has(branch)) {
                const option = options.find((option) => option.branch === branch);
                if (option?.missingManifest && !missingManifest) {
                    delete option.missingManifest;
                    option.workspace = id;
                }
                continue;
            }
            opened.add(branch);
            options.push({
                id: JSON.stringify(["branch", family ?? workspace, branch]),
                label: branch,
                branch,
                workspace: id,
                ...(missingManifest ? { missingManifest } : {}),
            });
        }
    }
    const active = states.get(workspace);
    const sync = active?.branchSync;
    const currentOption = options.find((item) => item.id === workspace);
    if (active?.branch && sync && currentOption) {
        currentOption.sync = {
            ...sync,
            unpublished: sync.unpublished ?? active.ahead,
            // A new branch has no tracking ref to count outgoing commits against.
            firstPush: sync.unpublished === undefined && !!active.head && !active.upstream,
            remoteChanged: sync.remoteChanged ?? (sync.pull && active.behind > 0),
            project: sync.project ?? family ?? workspace,
            branch: active.branch,
        };
        let primary: WorkspaceOption | undefined;
        for (const option of options) {
            const state = states.get(option.workspace ?? option.id);
            const branch = option.branch ?? (sources.has(option.id) ? state?.branch : undefined);
            if (branch && branch === sync.defaultBranch) primary = option;
            if (option.missingManifest || connections.find((c) => c.id === option.id)?.readOnly)
                continue;
            if (branch) option.syncBranch = branch;
        }
        if (primary && options[0] !== primary) {
            options.splice(options.indexOf(primary), 1);
            options.unshift(primary);
        }
    }
    if (active?.head && active.branch && active.localCapabilities?.includes("checkConflicts")) {
        const incoming = incomingBranches(workspace, active);
        for (const option of options) {
            if (option.id === workspace) option.incoming = incoming;
            const target =
                option.branch ??
                (sources.has(option.id) ? states.get(option.id)?.branch : undefined);
            if (
                target &&
                incoming.length &&
                !option.missingManifest &&
                !connections.find((item) => item.id === option.id)?.readOnly
            )
                option.mergeTarget = target;
        }
    }
    if (active?.branchActions?.fetch)
        options.push({
            id: JSON.stringify(["fetch", workspace]),
            label: "Fetch from origin",
            manage: "fetch",
        });
    if (active?.branchActions && unusedBranches(workspace, active.branchActions.removable).length)
        options.push({
            id: JSON.stringify(["delete", workspace]),
            label: "Delete local branch",
            manage: "delete",
        });
    const current = active?.branchWorkspaces;
    if (current)
        options.push({
            id: JSON.stringify(["create", workspace]),
            label: "Create branch",
            create: true,
            workspace,
            ...(!current.canCreate ? { missingManifest: current.manifest } : {}),
        });
    return options;
};
