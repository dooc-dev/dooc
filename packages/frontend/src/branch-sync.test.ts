import { afterEach, expect, it, vi } from "vitest";
import { pageWorkspace } from "../../workspace/src/client.js";
import type { GitState } from "../../workspace/src/git-types.js";
import { branchPreferences, commitSavedFile, pullBranch } from "./branch-sync.js";

vi.mock("../../workspace/src/client.js", () => ({ pageWorkspace: vi.fn() }));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

const project = { project: "repo", defaultBranch: "main", branch: "topic", pull: true };
const connect = (overrides: Partial<GitState> = {}) => {
    const state: GitState = {
        branchSync: project,
        repo: "repo",
        head: "old",
        version: "snapshot",
        branch: "topic",
        branches: ["topic", "main"],
        branchWorkspaces: { manifest: "docs/dooc.yaml", unavailable: [], canCreate: true },
        changes: [],
        upstream: "origin/topic",
        ahead: 0,
        behind: 1,
        ...overrides,
    };
    const request = vi.fn().mockResolvedValueOnce(state);
    vi.mocked(pageWorkspace).mockReturnValue({ request, on: vi.fn(), opened: vi.fn() });
    return request;
};

it("only pulls a clean matching branch and rechecks editor readiness after reading Git", async () => {
    const request = connect();
    expect(await pullBranch("id", "topic", () => true, true)).toBe(true);
    expect(request).toHaveBeenLastCalledWith("git", { action: "pull", version: "snapshot" });
    for (const overrides of [
        { upstream: "" },
        { upstream: "origin/other" },
        { mergeHead: "pending" },
        { changes: [{ index: " ", worktree: "M", path: "file" }] },
    ]) {
        const request = connect(overrides);
        expect(await pullBranch("id", "topic", () => true, true)).toBe(false);
        expect(request).toHaveBeenCalledOnce();
    }
    const pending = connect();
    expect(await pullBranch("id", "topic", () => false, true)).toBe(false);
    expect(pending).toHaveBeenCalledOnce();
    connect();
    await expect(pullBranch("id", "other", () => true)).rejects.toThrow("Repository changed");
});

it("keeps automatic commits opt-in, project-scoped and relative to the manifest", async () => {
    const changes = [{ path: "docs/a.md", index: " ", worktree: "M" }];
    const settings = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => settings.get(key) });
    expect(branchPreferences(project)).toEqual({ pull: false, commit: false });
    const save = () => commitSavedFile("id", project, "a.md", "updated");
    const off = connect({ changes });
    expect(await save()).toBe(false);
    expect(off).toHaveBeenCalledOnce();
    settings.set("dooc.branch-settings:repo", JSON.stringify({ commit: true }));
    expect(branchPreferences({ ...project, project: "other" }).commit).toBe(false);
    const request = connect({ changes });
    expect(await save()).toBe(true);
    expect(request).toHaveBeenLastCalledWith("git", {
        action: "autoCommit",
        branch: "topic",
        version: "snapshot",
        path: "docs/a.md",
        content: "updated",
    });
    for (const overrides of [
        { branchSync: { ...project, project: "other" } },
        { branchSync: { ...project, defaultBranch: "topic" } },
        { branchSync: { ...project, defaultBranch: "" } },
        { branch: "main" },
        { mergeHead: "pending" },
        { changes: [...changes, { path: "staged", index: "A", worktree: " " }] },
    ]) {
        const request = connect({ changes, ...overrides });
        expect(await save()).toBe(false);
        expect(request).toHaveBeenCalledOnce();
    }
});
