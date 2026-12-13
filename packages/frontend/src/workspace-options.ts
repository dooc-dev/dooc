import { manifestDirectory } from "../../engine/src/core/files.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceConnections } from "../../workspace/src/connection.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { groupChanges } from "./git-changes.js";

export interface BranchPairOptions {
    target: string;
    branches: string[];
}

export interface WorkspaceOption {
    id: string;
    label: string;
    branch?: string;
    workspace?: string;
    change?: "added" | "modified" | "deleted";
    missingManifest?: string;
    create?: boolean;
    compare?: BranchPairOptions;
    conflicts?: string[];
}

export const readWorkspaceOptions = async (
    workspace: string,
    localLabel?: string,
): Promise<WorkspaceOption[]> => {
    const connections = workspaceConnections();
    const options: WorkspaceOption[] = connections.map(({ id, label }) => ({ id, label }));
    if (localLabel !== undefined && !options.some(({ id }) => id === "local"))
        options.unshift({ id: "local", label: localLabel });
    if (!options.some(({ id }) => id === workspace))
        options.unshift({ id: workspace, label: workspace });
    const reads = await Promise.allSettled(
        options.map(async ({ id }) =>
            pageWorkspace(id).request<GitState>("git", { action: "branches" }),
        ),
    );
    const states = new Map<string, GitState>();
    for (const [index, result] of reads.entries()) {
        const option = options[index];
        if (!option || result.status !== "fulfilled") continue;
        const state = result.value;
        states.set(option.id, state);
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
    if (active?.head && active.branch && active.localCapabilities?.includes("checkConflicts")) {
        const incoming = new Set([
            ...active.branches,
            ...related.flatMap((item) => [
                ...(item.branches ?? []),
                ...(item.branch ? [item.branch] : []),
            ]),
        ]);
        incoming.delete(active.branch);
        if (incoming.size)
            options.push({
                id: JSON.stringify(["compare", workspace]),
                label: "Check branch conflicts",
                compare: { target: active.branch, branches: [...incoming] },
            });
    }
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
