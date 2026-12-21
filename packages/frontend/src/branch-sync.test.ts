import { afterEach, expect, it, vi } from "vitest";
import { pageWorkspace } from "../../workspace/src/client.js";
import type { GitState } from "../../workspace/src/git-types.js";
import {
    branchPreferences,
    commitBranch,
    commitSavedFile,
    mountBranchShortcuts,
    pullBranch,
    pushBranch,
} from "./branch-sync.js";
import { showDialog } from "./edit-dialog.js";

vi.mock("../../workspace/src/client.js", () => ({ pageWorkspace: vi.fn() }));
vi.mock("./edit-dialog.js", () => ({ showDialog: vi.fn() }));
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

const acceptMessage = () => {
    let answer: (value: string) => void;
    const submit = {
        set disabled(value: boolean) {
            if (!value) answer("commit");
        },
    };
    vi.stubGlobal("document", {
        createElement: () => ({
            append: vi.fn(),
            setAttribute: vi.fn(),
            addEventListener: vi.fn(),
            closest: () => ({ open: true, querySelector: () => submit }),
            focus: vi.fn(),
            select: vi.fn(),
        }),
    });
    vi.mocked(showDialog).mockImplementation(
        () =>
            new Promise((resolve) => {
                answer = resolve;
            }),
    );
    return () => answer("");
};

it("prevents a header commit on conflicts, a changed branch or an inactive pane", async () => {
    acceptMessage();
    for (const [state, error] of [
        [{ changes: [{ path: "guide.md", index: "U", worktree: "U" }] }, "Resolve and stage"],
        [{ branch: "main" }, "Repository changed"],
        [{ branchSync: { ...project, project: "elsewhere" } }, "Repository changed"],
    ] satisfies [Partial<GitState>, string][]) {
        const request = connect(state);
        await expect(commitBranch("id", project, () => true)).rejects.toThrow(error);
        expect(request).toHaveBeenCalledOnce();
        expect(vi.mocked(showDialog).mock.lastCall?.[3]?.aborted).toBe(true);
    }
    const request = connect({ changes: [{ path: "guide.md", index: " ", worktree: "M" }] });
    const ready = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await commitBranch("id", project, ready);
    expect(request).toHaveBeenCalledOnce();
});

it("dismisses the prompt on a failed save before requesting Git state", async () => {
    acceptMessage();
    const request = connect();
    const prepare = async () => {
        expect(showDialog).toHaveBeenCalledOnce();
        return false;
    };
    await commitBranch("id", project, () => true, undefined, prepare);
    expect(vi.mocked(showDialog).mock.lastCall?.[3]?.aborted).toBe(true);
    expect(request).not.toHaveBeenCalled();
});

it("lets the user cancel while Git is still reading the branch", async () => {
    const cancel = acceptMessage();
    const request = connect().mockReset();
    let finish!: (value: Partial<GitState>) => void;
    request.mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve;
        }),
    );
    const pending = commitBranch("id", project, () => true);
    expect(showDialog).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
    cancel();
    expect(await pending).toBeUndefined();
    finish({
        branch: project.branch,
        branchSync: project,
        changes: [{ path: "guide.md", index: " ", worktree: "M" }],
    });
    await Promise.resolve();
    expect(request).toHaveBeenCalledOnce();
});

it("commits the prepared merge without staging later edits", async () => {
    acceptMessage();
    const request = connect({
        mergeHead: "abcdef1234",
        changes: [{ path: "later.md", index: " ", worktree: "M" }],
    });
    expect(await commitBranch("id", project, () => true)).toBe("Commit created");
    expect(request).toHaveBeenLastCalledWith("git", {
        action: "commit",
        message: "Merge abcdef1",
        version: "snapshot",
        all: false,
    });
});

it("honors Auto push for the confirmed commit and reports a failed push separately", async () => {
    acceptMessage();
    const manual = { ...project, push: true };
    vi.stubGlobal("localStorage", {
        getItem: (key: string) =>
            key === 'dooc.branch-settings:["repo","topic",false]' ? '{"push":true}' : null,
    });
    const committed = vi.fn();
    const commit = () => commitBranch("id", manual, () => true, committed);
    const prepare = (head: string) => {
        const request = connect({
            branchSync: manual,
            changes: [{ path: "new.md", index: "?", worktree: "?" }],
        });
        return request.mockResolvedValueOnce({ head: "new" }).mockResolvedValueOnce({
            branch: "topic",
            head,
            version: "next",
            branchSync: manual,
        });
    };
    const pushed = prepare("new");
    expect(await commit()).toBe("Push complete");
    expect(committed).toHaveBeenCalledWith("id");
    expect(committed.mock.invocationCallOrder[0]).toBeLessThan(
        pushed.mock.invocationCallOrder[3] ?? 0,
    );
    expect(vi.mocked(showDialog).mock.calls[0]?.[2].at(-1)?.label).toBe("Commit and push");
    expect(pushed).toHaveBeenNthCalledWith(2, "git", {
        action: "commit",
        version: "snapshot",
        message: "Update new.md",
        all: true,
    });
    expect(pushed).toHaveBeenLastCalledWith("git", {
        action: "push",
        version: "next",
        automatic: true,
    });
    const stale = prepare("other");
    expect(await commit()).toContain("Committed locally");
    expect(stale).toHaveBeenCalledTimes(3);
    prepare("new").mockRejectedValueOnce(new Error("Offline"));
    await expect(commit()).rejects.toThrow("Committed locally. Push failed: Offline");
    expect(committed).toHaveBeenCalledTimes(3);
});

it("only pulls a clean matching branch and rechecks editor readiness after reading Git", async () => {
    const request = connect();
    expect(await pullBranch("id", "topic", () => true, true)).toBe(true);
    expect(request).toHaveBeenLastCalledWith("git", { action: "pull", version: "snapshot" });
    for (const overrides of [
        { upstream: "" },
        { upstream: "origin/other" },
        { ahead: 1 },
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

it("keeps automatic commits branch-scoped and relative to the manifest", async () => {
    const changes = [{ path: "docs/a.md", index: " ", worktree: "M" }];
    const settings = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => settings.get(key) });
    expect(branchPreferences(project)).toEqual({ pull: false, commit: false, push: false });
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

it("keeps default, personal and named branch settings separate", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) });
    const personal = { ...project, personalBranch: "topic", push: true };
    const main = { ...personal, branch: "main" };
    const expected = { pull: false, commit: false, push: false };
    expect(branchPreferences(main)).toEqual(expected);
    expect(branchPreferences(personal)).toEqual({ pull: false, commit: true, push: true });
    expect(branchPreferences({ ...personal, branch: "another" })).toEqual(expected);
    storage.set('dooc.branch-settings:["repo","topic",false]', '{"commit":true,"push":false}');
    expect(branchPreferences(personal)).toEqual({ ...expected, commit: true });
    expect(branchPreferences({ ...personal, defaultBranch: "topic" })).toEqual(expected);
});

it("pushes only the new saved commit on the same personal branch", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    const personal = { ...project, push: true, personalBranch: "topic" };
    for (const head of ["new", "other"]) {
        const request = connect({
            changes: [{ path: "docs/a.md", index: " ", worktree: "M" }],
            branchSync: personal,
        });
        request.mockResolvedValueOnce({ head: "new" }).mockResolvedValueOnce({
            head,
            branch: "topic",
            branchSync: personal,
            version: "next",
        });
        await commitSavedFile("id", personal, "a.md", "saved");
        expect(request).toHaveBeenCalledTimes(head === "new" ? 4 : 3);
        if (head === "new")
            expect(request).toHaveBeenLastCalledWith("git", {
                action: "push",
                version: "next",
                automatic: true,
            });
    }
});

it("highlights pending Commit and Push actions independently", () => {
    vi.stubGlobal("document", {
        createElement: () => ({ dataset: {}, setAttribute: vi.fn(), append: vi.fn() }),
    });
    vi.stubGlobal("localStorage", { getItem: () => null });
    const buttons: HTMLButtonElement[] = [];
    const selector = {
        disabled: false,
        dataset: { change: "" },
        parentElement: { append: (button: HTMLButtonElement) => buttons.push(button) },
    } as unknown as HTMLSelectElement;
    const update = mountBranchShortcuts(selector, vi.fn());
    const visible = () =>
        buttons.filter((button) => !button.hidden).map((button) => button.dataset.i18nAriaLabel);
    const manual = { ...project, push: true, unpublished: 0 };
    const pending = () =>
        buttons.filter((b) => b.dataset.pending === "true").map((b) => b.dataset.i18nAriaLabel);
    const push = buttons[1];
    update(manual);
    expect(visible()).toEqual(["Commit", "Push"]);
    expect(pending()).toEqual([]);
    selector.dataset.change = "modified";
    update(manual);
    expect(pending()).toEqual(["Commit"]);
    update({ ...manual, unpublished: 1 });
    expect(pending()).toEqual(["Commit", "Push"]);
    expect(push?.title).toBe("Push");
    selector.dataset.change = "";
    update({ ...manual, unpublished: 2 });
    expect(pending()).toEqual(["Push"]);
    update({ ...manual, firstPush: true });
    expect(pending()).toEqual(["Push"]);
    update({ ...manual, remoteChanged: true });
    expect(pending()).toEqual([]);
    expect(visible()).toEqual(["Commit", "Push", "Pull"]);
    expect(push?.title).toBe("Push");
    update({ ...manual, personalBranch: manual.branch, unpublished: 12 });
    expect(visible()).toEqual([]);
    update({ ...manual, personalBranch: manual.branch, remoteChanged: true });
    expect(visible()).toEqual(["Pull"]);
    update({ ...manual, personalBranch: manual.branch });
    expect(visible()).toEqual([]);
    selector.disabled = true;
    update(manual);
    expect(visible()).toEqual(["Commit", "Push"]);
    expect(buttons.every((button) => button.disabled)).toBe(true);
});

it("keeps local commits intact when the remote changes", async () => {
    const state = { branchSync: { ...project, unpublished: 1, remoteChanged: true } };
    const automatic = connect(state);
    expect(await pullBranch("id", "topic", () => true, true)).toBe(false);
    expect(automatic).toHaveBeenCalledOnce();
    const manual = connect(state);
    await expect(pullBranch("id", "topic", () => true)).rejects.toThrow("unpublished");
    expect(manual).toHaveBeenCalledOnce();
});

it("pushes the selected branch only, using the current version and pending commits", async () => {
    const supported = { ...project, push: true };
    const request = connect({ branchSync: supported });
    expect(await pushBranch("id", supported)).toBe(true);
    expect(request).toHaveBeenLastCalledWith("git", { action: "push", version: "snapshot" });
    const empty = connect({ branchSync: { ...supported, unpublished: 0 } });
    expect(await pushBranch("id", supported)).toBe(false);
    expect(empty).toHaveBeenCalledOnce();
    for (const overrides of [
        { branch: "main" },
        { branchSync: { ...supported, project: "elsewhere" } },
        { branchSync: { ...supported, defaultBranch: "trunk" } },
        { branchSync: { ...supported, push: false } },
    ]) {
        const stale = connect({ branchSync: supported, ...overrides });
        await expect(pushBranch("id", supported)).rejects.toThrow("Repository changed");
        expect(stale).toHaveBeenCalledOnce();
    }
});
