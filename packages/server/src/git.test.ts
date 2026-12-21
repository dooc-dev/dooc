import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import type { BranchConflicts } from "../../workspace/src/git-conflicts.js";
import type { GitOrigin, GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import { createGitHandler, parseGitChanges, validateGitOrigin } from "./git.js";

const roots: string[] = [];
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-git-"));
    roots.push(root);
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    git("init", "--initial-branch=main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    let origin: GitOrigin | undefined;
    const handle = createGitHandler(root, () => origin);
    const read = () => handle({ action: "read" }) as Promise<GitState>;
    const act = async (action: string, input: Record<string, unknown> = {}) =>
        handle({ action, version: (await read()).version, ...input });
    return {
        root,
        git,
        handle,
        read,
        act,
        connect: (value: GitOrigin | undefined) => {
            origin = value;
        },
    };
};
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("local Git workflow", () => {
    it("stashes into one slot before switching and restores staged, unstaged and untracked changes", async () => {
        const { root, git, act, read } = fixture();
        writeFileSync(join(root, "file.txt"), "Original\n");
        await act("stage", { path: "file.txt" });
        await act("commit", { message: "Initial" });
        git("branch", "other");
        writeFileSync(join(root, "file.txt"), "Staged\n");
        await act("stage", { path: "file.txt" });
        writeFileSync(join(root, "file.txt"), "Working\n");
        writeFileSync(join(root, "new.txt"), "Untracked\n");
        await act("switch", { branch: "other", stash: true });
        const state = await read();
        expect(state.branch).toBe("other");
        expect(state.changes).toEqual([]);
        expect(state.stash?.label).toContain("main: dooc");
        expect(git("stash", "list").trim().split("\n")).toHaveLength(1);
        expect(readFileSync(join(root, "file.txt"), "utf8")).toBe("Original\n");
        await act("restoreStash");
        expect((await read()).stash).toBeUndefined();
        expect(readFileSync(join(root, "file.txt"), "utf8")).toBe("Working\n");
        expect(readFileSync(join(root, "new.txt"), "utf8")).toBe("Untracked\n");
        expect(git("show", ":file.txt")).toBe("Staged\n");
    });

    it("never overwrites an occupied stash, and includes stash identity in stale-view checks", async () => {
        const { root, git, act, read, handle } = fixture();
        writeFileSync(join(root, "file"), "Original");
        await act("stage", { path: "file" });
        await act("commit", { message: "Initial" });
        git("branch", "other");
        writeFileSync(join(root, "file"), "Saved");
        await act("stash");
        const stash = (await read()).stash;
        writeFileSync(join(root, "new"), "Current");
        await expect(act("stash")).rejects.toThrow("occupied");
        await expect(act("switch", { branch: "other", stash: true })).rejects.toThrow("occupied");
        await expect(act("restoreStash")).rejects.toThrow("Commit changes");
        expect((await read()).stash).toEqual(stash);
        expect((await read()).branch).toBe("main");
        expect(readFileSync(join(root, "new"), "utf8")).toBe("Current");
        rmSync(join(root, "new"));
        const previous = await read();
        git("stash", "drop");
        await expect(handle({ action: "restoreStash", version: previous.version })).rejects.toThrow(
            "Repository changed",
        );
        await expect(act("restoreStash")).rejects.toThrow("empty");
    });

    it("preserves the stash when restoring conflicts on another branch", async () => {
        const { root, git, act, read } = fixture();
        writeFileSync(join(root, "file"), "Base\n");
        await act("stage", { path: "file" });
        await act("commit", { message: "Base" });
        await act("branch", { branch: "other" });
        writeFileSync(join(root, "file"), "Other branch\n");
        await act("stage", { path: "file" });
        await act("commit", { message: "Other" });
        await act("switch", { branch: "main" });
        writeFileSync(join(root, "file"), "Saved draft\n");
        await act("switch", { branch: "other", stash: true });
        const before = (await read()).stash;
        await expect(act("restoreStash")).rejects.toThrow();
        expect((await read()).stash).toEqual(before);
        expect(git("stash", "show", "-p")).toContain("+Saved draft");
    });

    it("validates the target before stashing and keeps the stash if a worktree prevents switching", async () => {
        const { root, git, act, read } = fixture();
        writeFileSync(join(root, "file"), "Base");
        await act("stage", { path: "file" });
        await act("commit", { message: "Base" });
        const worktree = mkdtempSync(join(tmpdir(), "dooc-stash-worktree-"));
        roots.push(worktree);
        git("worktree", "add", "-b", "other", worktree);
        writeFileSync(join(root, "file"), "Draft");
        await expect(act("switch", { branch: "missing", stash: true })).rejects.toThrow(
            "Branch not found",
        );
        expect((await read()).stash).toBeUndefined();
        await expect(act("switch", { branch: "other", stash: true })).rejects.toThrow(
            "remain in the stash",
        );
        expect((await read()).branch).toBe("main");
        expect((await read()).stash).toBeDefined();
        await act("restoreStash");
        expect(readFileSync(join(root, "file"), "utf8")).toBe("Draft");
    });

    it("stages only selected paths, unstages before the first commit, commits the index and switches branches", async () => {
        const { root, git, act, read } = fixture();
        writeFileSync(join(root, "first.txt"), "first\n");
        writeFileSync(join(root, "second.txt"), "second\n");
        await act("stage", { path: "first.txt" });
        expect((await read()).changes).toContainEqual({
            path: "first.txt",
            index: "A",
            worktree: " ",
        });
        await act("unstage", { path: "first.txt" });
        expect(readFileSync(join(root, "first.txt"), "utf8")).toBe("first\n");
        await act("stage", { path: "first.txt" });
        const created = await act("commit", { message: "First\n\nBody with `literal` $(text)" });
        expect(created).toMatchObject({ ok: true, head: git("rev-parse", "HEAD").trim() });
        expect(git("show", "--format=%B", "--no-patch")).toContain("$(text)");
        expect(git("ls-tree", "--name-only", "HEAD").trim()).toBe("first.txt");
        await act("branch", { branch: "docs/topic" });
        expect((await read()).branch).toBe("docs/topic");
        await expect(act("switch", { branch: "main" })).rejects.toThrow("Commit changes");
        await act("stage", { path: "second.txt" });
        await act("commit", { message: "Second" });
        git("remote", "add", "origin", root);
        git("update-ref", "refs/remotes/origin/docs/topic", "main");
        expect(await read()).toMatchObject({ upstream: "origin/docs/topic", ahead: 1, behind: 0 });
        await act("switch", { branch: "main" });
        expect((await read()).branch).toBe("main");
        await expect(act("commit", { message: "Nothing" })).rejects.toThrow("No staged");
    });

    it("rejects stale content and arbitrary paths and preserves working changes when unstaging", async () => {
        const { root, act, read, handle } = fixture();
        const path = "literal[1].txt";
        writeFileSync(join(root, path), "initial\n");
        await act("stage", { path });
        await act("commit", { message: "Initial" });
        writeFileSync(join(root, path), "changed\n");
        const stale = await read();
        writeFileSync(join(root, path), "another\n");
        await expect(handle({ action: "stage", path, version: stale.version })).rejects.toThrow(
            "Repository changed",
        );
        for (const bad of ["../elsewhere", ":(glob)*", "--all", "\0"]) {
            await expect(act("stage", { path: bad })).rejects.toThrow();
        }
        expect(await act("diff", { path })).toEqual({ diff: expect.stringContaining("+another") });
        await act("stage", { path });
        writeFileSync(join(root, path), "working\n");
        const patch = async (side?: string) =>
            ((await act("diff", { path, side })) as { diff: string }).diff;
        expect(await patch("staged")).toContain("-initial\n+another");
        expect(await patch("staged")).not.toContain("+working");
        expect(await patch("unstaged")).toContain("-another\n+working");
        expect(await patch("unstaged")).not.toContain("-initial");
        expect(await patch()).toContain("+working");
        await expect(patch("other")).rejects.toThrow("Invalid Git diff side");
        await act("unstage", { path });
        expect(readFileSync(join(root, path), "utf8")).toBe("working\n");
        expect((await read()).changes[0]?.index).toBe(" ");
        for (const branch of ["--detach", "../bad", "@{-1}", "bad\nbranch"])
            await expect(act("branch", { branch })).rejects.toThrow();
    });

    it("lists the commits of a request and publishes a branch up to a chosen commit", async () => {
        const { root, git, handle, act, connect } = fixture();
        const commit = (name: string) => {
            writeFileSync(join(root, name), `${name}\n`);
            git("add", name);
            git("commit", "-m", `Add ${name}`);
            return git("rev-parse", "HEAD").trim();
        };
        commit("base.txt");
        git("switch", "-c", "topic");
        const first = commit("one.txt");
        const second = commit("two.txt");
        expect(await handle({ action: "commits", base: "main" })).toMatchObject({
            commits: [
                { oid: second, subject: "Add two.txt" },
                { oid: first, subject: "Add one.txt" },
            ],
        });
        const execute = vi.fn(async () => {});
        connect({
            name: "Injected origin",
            capabilities: ["push", "createPr"],
            read: async () => ({ url: "", defaultBranch: "main", pullRequests: [] }),
            execute,
        });
        await act("push", { commit: first });
        expect(execute).toHaveBeenLastCalledWith(expect.anything(), {
            action: "push",
            commit: first,
        });
        // The tip is the default and is not named.
        await act("push", { commit: second });
        expect(execute).toHaveBeenLastCalledWith(expect.anything(), { action: "push" });
        await act("createPr", { title: "T", body: "", base: "main", draft: false, commit: first });
        expect(execute).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ action: "createPr", commit: first }),
        );
        // Only commits of the open branch can be published.
        git("switch", "main");
        const other = commit("other.txt");
        git("switch", "topic");
        await expect(act("push", { commit: other })).rejects.toThrow();
        await expect(act("push", { commit: "HEAD~1" })).rejects.toThrow("Invalid commit");
    });

    it("uses the repository root from nested document folders and previews links without reading their targets", async () => {
        const { root } = fixture();
        mkdirSync(join(root, "docs"));
        symlinkSync("/etc/passwd", join(root, "link"));
        writeFileSync(join(root, "binary"), Buffer.from([0, 1, 2]));
        const handle = createGitHandler(join(root, "docs"), () => undefined);
        const state = (await handle({ action: "read" })) as GitState;
        expect(await handle({ action: "diff", path: "link", version: state.version })).toEqual({
            diff: "/etc/passwd",
        });
        expect(await handle({ action: "diff", path: "binary", version: state.version })).toEqual({
            diff: "Binary file",
        });
        await expect(handle({ action: "push", version: state.version })).rejects.toThrow(
            "not available",
        );
    });

    it("parses NUL-delimited names and rename source records without splitting filenames", () => {
        expect(parseGitChanges("R  new name\0old name\0?? line\nbreak\0 M 日本語.txt\0")).toEqual([
            { path: "new name", index: "R", worktree: " " },
            { path: "line\nbreak", index: "?", worktree: "?" },
            { path: "日本語.txt", index: " ", worktree: "M" },
        ]);
    });

    it("checks named manifests in committed branches and existing worktrees without changing files", async () => {
        const { root, git } = fixture();
        writeFileSync(join(root, "base.txt"), "Initial\n");
        git("add", ".");
        git("commit", "-m", "Initial");
        git("branch", "missing");
        const outside = mkdtempSync(join(tmpdir(), "dooc-branch-worktree-"));
        roots.push(outside);
        const worktree = join(outside, "local work\nwith newline");
        git("worktree", "add", "-b", "local-only", worktree);
        for (const directory of [root, worktree]) {
            mkdirSync(join(directory, "docs"));
            writeFileSync(join(directory, "docs/team.dooc.yaml"), "docs: []\n");
        }
        const handle = createGitHandler(
            projectRoot(join(root, "docs/team.dooc.yaml")),
            () => undefined,
        );
        const branches = () => handle({ action: "branches" }) as Promise<GitState>;
        expect((await branches()).branchWorkspaces).toEqual({
            manifest: "docs/team.dooc.yaml",
            unavailable: ["missing"],
            canCreate: false,
        });
        git("add", "docs/team.dooc.yaml");
        git("commit", "-m", "Add manifest");
        git("branch", "committed");
        expect((await branches()).branchWorkspaces).toEqual({
            manifest: "docs/team.dooc.yaml",
            unavailable: ["missing"],
            canCreate: true,
        });
        rmSync(join(root, "docs/team.dooc.yaml"));
        rmSync(join(worktree, "docs/team.dooc.yaml"));
        expect((await branches()).branchWorkspaces).toEqual({
            manifest: "docs/team.dooc.yaml",
            unavailable: ["local-only", "main", "missing"],
            canCreate: true,
        });
        expect(git("branch", "--show-current").trim()).toBe("main");
        expect(git("status", "--porcelain")).toContain(" D docs/team.dooc.yaml");
    });

    it("handles large binaries and deletions without materializing patches for the state token", async () => {
        const { root, read, act } = fixture();
        writeFileSync(join(root, "video.bin"), Buffer.alloc(9 * 1024 * 1024, 1));
        await act("stage", { path: "video.bin" });
        await act("commit", { message: "Binary" });
        rmSync(join(root, "video.bin"));
        expect((await read()).changes).toContainEqual({
            path: "video.bin",
            index: " ",
            worktree: "D",
        });
        await act("stage", { path: "video.bin" });
        await act("commit", { message: "Delete" });
        expect((await read()).changes).toEqual([]);
    });
});

it("delegates origin actions without credentials, validates PR revisions and supports revocation", async () => {
    const { root, connect, act, read, handle } = fixture();
    writeFileSync(join(root, "a"), "a");
    await act("stage", { path: "a" });
    await act("commit", { message: "Initial" });
    const pr: GitPullRequest = {
        number: 7,
        title: "Title",
        body: "Body",
        url: "https://example.com/pull/7",
        head: "topic",
        base: "main",
        headCommit: "a".repeat(40),
        draft: false,
        status: "Ready",
    };
    const origin: GitOrigin = {
        name: "Injected origin",
        capabilities: ["fetch", "push", "pull", "createPr", "updatePr", "mergePr"],
        read: vi.fn(async () => ({
            url: "https://example.com",
            defaultBranch: "main",
            pullRequests: [pr],
            mergeMethods: ["squash"] as const,
        })),
        execute: vi.fn(async () => {}),
    };
    connect(origin);
    expect(await handle({ action: "read", includePullRequests: false })).toMatchObject({
        pullRequestsLoaded: false,
        origin: { name: origin.name, capabilities: origin.capabilities },
    });
    expect(origin.read).not.toHaveBeenCalled();
    expect((await read()).origin?.name).toBe("Injected origin");
    for (const action of ["fetch", "push", "pull"]) await act(action);
    await act("createPr", { title: "New", body: "Body", base: "main", draft: true });
    await act("updatePr", {
        number: 7,
        title: "Updated",
        body: "Body",
        revision: JSON.stringify(pr),
    });
    await act("mergePr", { number: 7, method: "squash", revision: JSON.stringify(pr) });
    expect(origin.execute).toHaveBeenLastCalledWith(
        expect.objectContaining({ root, branch: "main", head: expect.any(String) }),
        { action: "mergePr", number: 7, method: "squash", previous: pr },
    );
    expect(origin.execute).toHaveBeenCalledTimes(6);
    const target = { number: pr.number, headCommit: pr.headCommit, base: pr.base };
    await expect(act("prFiles", { ...target, page: 0 })).rejects.toThrow("file page");
    await expect(act("prFiles", { ...target, headCommit: "" })).rejects.toThrow("revision");
    await expect(act("reviewPr", { ...target, event: "APPROVE", body: "" })).rejects.toThrow(
        "unavailable",
    );
    connect({ ...origin, capabilities: [...origin.capabilities, "reviewPr"] });
    await expect(
        act("reviewPr", { ...target, event: "REQUEST_CHANGES", body: "  " }),
    ).rejects.toThrow("review comment");
    expect(origin.execute).toHaveBeenCalledTimes(6);
    for (const input of [
        { number: -1 },
        { number: 7, revision: "old" },
        { number: 7, revision: JSON.stringify(pr), method: "--admin" },
        { number: 7, revision: JSON.stringify(pr), method: "rebase" },
    ])
        await expect(act("mergePr", input)).rejects.toThrow();
    pr.draft = true;
    await expect(
        act("mergePr", { number: 7, method: "merge", revision: JSON.stringify(pr) }),
    ).rejects.toThrow("Draft");
    connect(undefined);
    await expect(act("push")).rejects.toThrow("not available");
    expect(() => validateGitOrigin({ ...origin, capabilities: ["shell"] })).toThrow();
});

it("lets a change wait for a state read, and keeps the provider lookup outside the lock", async () => {
    const { root, handle, read, connect } = fixture();
    writeFileSync(join(root, "file.txt"), "text\n");
    const { version } = await read();
    let answer = () => {};
    connect({
        name: "Slow",
        capabilities: [],
        read: () =>
            new Promise((resolve) => {
                answer = () => resolve({ url: "", defaultBranch: "main", pullRequests: [] });
            }),
        execute: async () => {},
    });
    const { version: connected } = (await handle({ action: "branches" })) as GitState;
    expect(connected).not.toBe(version);
    const lookup = handle({ action: "read" });
    const branches = handle({ action: "branches" });
    // Queued behind both reads while the provider has not answered.
    await handle({ action: "stage", path: "file.txt", version: connected });
    await branches;
    answer();
    expect((await lookup) as GitState).toMatchObject({ origin: { name: "Slow" } });
    connect(undefined);
    const stash = handle({ action: "stash", version: ((await read()) as GitState).version });
    await expect(handle({ action: "unstage", path: "file.txt", version: "" })).rejects.toThrow(
        "A Git operation is running",
    );
    await stash.catch(() => {});
});

const conflictingBranches = () => {
    const repo = fixture();
    const { root, git } = repo;
    const file = "docs/doc name.md";
    mkdirSync(join(root, "docs"));
    const write = (text: string) => writeFileSync(join(root, file), text);
    write("title\n\nbase\n\nend\n");
    git("add", ".");
    git("commit", "-m", "base");
    git("switch", "-qc", "topic/one");
    write("title\n\nincoming\n\nupdated end\n");
    writeFileSync(join(root, "other.md"), "new file\n");
    git("add", ".");
    git("commit", "-m", "theirs");
    git("switch", "-q", "main");
    write("updated title\n\ncurrent\n\nend\n");
    git("commit", "-am", "ours");
    const pair = { target: "main", branch: "topic/one" };
    const check = () => repo.act("checkConflicts", pair) as Promise<BranchConflicts>;
    return { ...repo, file, pair, check };
};

it("compares committed tips including automatically merged files", async () => {
    const { act, pair } = conflictingBranches();
    const { diff } = (await act("checkConflicts", { ...pair, compare: true })) as BranchConflicts;
    expect(diff).toMatchObject({ files: 2, additions: 4, deletions: 3 });
    expect(
        diff?.changes.map(({ path, kind, start, end }) => [
            path,
            kind,
            diff.patch.slice(start, end),
        ]),
    ).toEqual([
        ["docs/doc name.md", "updated", expect.stringContaining("-current")],
        ["other.md", "new", expect.stringContaining("+new file")],
    ]);
    expect(diff?.patch).toContain("+new file");
    expect(diff?.patch).toContain("-current");
});

it("reviews only incoming commits and compares each with its first parent without merging", async () => {
    const { git, act, pair } = conflictingBranches();
    const incoming = git("rev-parse", pair.branch).trim();
    const history = (options = {}) => act("mergeHistory", { ...pair, incoming, ...options });
    expect(await history()).toMatchObject({
        commits: [{ oid: incoming, subject: "theirs" }],
        more: false,
    });
    expect(await history({ offset: 1 })).toEqual({ commits: [], more: false });
    const patch = await history({ commit: incoming });
    expect(patch).toMatchObject({ files: 2, patch: expect.stringContaining("-base") });
    expect(patch).not.toMatchObject({ patch: expect.stringContaining("-current") });
    for (const commit of [
        "HEAD",
        git("rev-parse", "HEAD").trim(),
        git("rev-parse", "HEAD^").trim(),
    ])
        await expect(history({ commit })).rejects.toThrow("Invalid commit");
    await expect(history({ offset: -1 })).rejects.toThrow("Invalid commit");
    expect(git("status", "--porcelain")).toBe("");
    git("branch", "-f", pair.branch, "HEAD");
    await expect(history()).rejects.toThrow("Incoming branch changed");
});

it("pages a merge history and preserves the diff of a merge commit", async () => {
    const { git, root, act } = fixture();
    git("commit", "--allow-empty", "-m", "base");
    git("switch", "-qc", "topic");
    for (let i = 0; i < 30; i++) git("commit", "--allow-empty", "-m", `step ${i}`);
    git("switch", "-qc", "side");
    writeFileSync(join(root, "side.txt"), "from side\n");
    git("add", ".");
    git("commit", "-m", "side");
    git("switch", "-q", "topic");
    git("merge", "--no-ff", "side", "-m", "combined");
    const incoming = git("rev-parse", "HEAD").trim();
    git("switch", "-q", "main");
    const pair = { target: "main", branch: "topic", incoming };
    expect(await act("mergeHistory", pair)).toMatchObject({
        commits: expect.arrayContaining([expect.objectContaining({ subject: "combined" })]),
        more: true,
    });
    expect(await act("mergeHistory", { ...pair, offset: 30 })).toMatchObject({
        commits: [{ subject: "step 1" }, { subject: "step 0" }],
        more: false,
    });
    expect(await act("mergeHistory", { ...pair, commit: incoming })).toMatchObject({
        files: 1,
        patch: expect.stringContaining("+from side"),
    });
});

it("keeps file patches aligned for empty, binary and deleted files", async () => {
    const { root, git, act } = fixture();
    writeFileSync(join(root, "deleted.txt"), "removed line\n");
    git("add", ".");
    git("commit", "-m", "base");
    git("switch", "-qc", "topic");
    git("rm", "deleted.txt");
    writeFileSync(join(root, "a binary"), new Uint8Array([0, 255]));
    writeFileSync(join(root, "b empty"), "");
    git("add", ".");
    git("commit", "-m", "changes");
    git("switch", "-q", "main");
    const { diff } = (await act("checkConflicts", {
        target: "main",
        branch: "topic",
        compare: true,
    })) as BranchConflicts;
    expect(
        diff?.changes.map(({ path, kind, start, end }) => [
            path,
            kind,
            diff.patch.slice(start, end),
        ]),
    ).toEqual([
        ["a binary", "new", expect.stringContaining("Binary files")],
        ["b empty", "new", expect.stringContaining("new file mode")],
        ["deleted.txt", "deleted", expect.stringContaining("-removed line")],
    ]);
    expect(diff).toMatchObject({ additions: 0, deletions: 1, files: 3 });
});

it("marks just the cut-off file and keeps full branch totals beyond the preview limit", async () => {
    const { root, git, act } = fixture();
    git("commit", "--allow-empty", "-m", "base");
    git("switch", "-qc", "topic");
    for (const name of ["a", "b", "c"]) writeFileSync(join(root, name), "x".repeat(60_000));
    git("add", ".");
    git("commit", "-m", "long lines");
    git("switch", "-q", "main");
    const { diff } = (await act("checkConflicts", {
        target: "main",
        branch: "topic",
        compare: true,
    })) as BranchConflicts;
    expect(diff).toMatchObject({ files: 3, additions: 3, deletions: 0, limited: true });
    expect(diff?.patch).toHaveLength(100_000);
    expect(diff?.changes[0]?.truncated).toBeUndefined();
    expect(diff?.changes[1]).toMatchObject({ path: "b", truncated: true, end: 100_000 });
    expect(diff?.changes[2]?.start).toBeUndefined();
});

it("protects the default branch even when a tag has the same name", async () => {
    const { git, root, handle, act } = fixture();
    const path = "page.md";
    writeFileSync(join(root, path), "base");
    git("add", ".");
    git("commit", "-m", "base");
    git("tag", "main");
    writeFileSync(join(root, path), "saved");
    const state = (await handle({ action: "branches" })) as GitState;
    expect(state).toMatchObject({
        branch: "main",
        branches: ["main"],
        branchSync: { defaultBranch: "main" },
    });
    await expect(
        act("autoCommit", { branch: state.branch, path, content: "saved" }),
    ).rejects.toThrow("Repository changed");
    expect(git("rev-parse", "HEAD").trim()).toBe(state.head);
    expect(git("status", "--porcelain")).toBe(" M page.md\n");
});

it("auto commits only the matching saved file on a non-default branch with a clean index", async () => {
    const { git, root, act, handle } = fixture();
    const path = "page.md";
    const write = (text: string) => writeFileSync(join(root, path), text);
    write("base");
    git("add", ".");
    git("commit", "-m", "base");
    const save = (branch: string) => act("autoCommit", { branch, path, content: "saved" });
    write("saved");
    await expect(save("main")).rejects.toThrow();
    git("switch", "-qc", "topic");
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/topic");
    expect(((await handle({ action: "branches" })) as GitState).branchSync?.defaultBranch).toBe(
        "topic",
    );
    await expect(save("topic")).rejects.toThrow();
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    write("external");
    await expect(save("topic")).rejects.toThrow();
    write("saved");
    writeFileSync(join(root, "notes.txt"), "private");
    git("add", "notes.txt");
    await expect(save("topic")).rejects.toThrow();
    git("restore", "--staged", "notes.txt");
    await save("topic");
    expect(git("show", "HEAD:page.md")).toBe("saved");
    expect(git("status", "--porcelain").trim()).toBe("?? notes.txt");
});

it("previews a three-way merge without changing either branch, then stages the resolution and clean files for a merge commit", async () => {
    const { root, git, check, act, read, file, pair } = conflictingBranches();
    const before = await read();
    const preview = await check();
    expect(preview.dates).toEqual({
        current: git("show", "-s", "--format=%cI", before.head).slice(0, 19),
        incoming: git("show", "-s", "--format=%cI", preview.incoming).slice(0, 19),
    });
    expect(preview.files).toEqual([
        {
            path: file,
            text: "updated title\n\n<<<<<<< main\ncurrent\n=======\nincoming\n>>>>>>> topic/one\n\nupdated end\n",
        },
    ]);
    expect(await read()).toEqual(before);
    const text = "updated title\n\ncombined\n\nupdated end\n";
    await act("resolveConflicts", {
        ...pair,
        incoming: preview.incoming,
        resolutions: [{ path: file, text }],
    });
    expect(git("rev-parse", "HEAD").trim()).toBe(before.head);
    expect(git("ls-files", "-u")).toBe("");
    expect(git("show", `:${file}`)).toBe(text);
    expect(readFileSync(join(root, file), "utf8")).toBe(text);
    expect(git("show", ":other.md")).toBe("new file\n");
    expect((await read()).mergeHead).toBe(preview.incoming);
    await act("commit", { message: "Merge topic" });
    expect(git("log", "-1", "--format=%P").trim()).toBe(`${before.head} ${preview.incoming}`);
    expect((await read()).changes).toEqual([]);
});

it("keeps the target's version of skipped files and commits without a message", async () => {
    const { root, git, check, act, file, pair } = conflictingBranches();
    const preview = await check();
    const text = "resolved\n";
    const resolve = (skip: unknown) =>
        act("resolveConflicts", {
            ...pair,
            incoming: preview.incoming,
            resolutions: [{ path: file, text }],
            skip,
        });
    for (const skip of [[file], [""], "other.md", [1]])
        await expect(resolve(skip)).rejects.toThrow("Invalid skipped files");
    await resolve(["other.md"]);
    expect(existsSync(join(root, "other.md"))).toBe(false);
    expect(git("ls-files", "--", "other.md")).toBe("");
    expect(git("show", `:${file}`)).toBe(text);
    await act("commit", {});
    expect(git("log", "-1", "--format=%P %s").trim()).toBe(
        `${git("rev-parse", "HEAD^1").trim()} ${preview.incoming} Merge ${preview.incoming.slice(0, 7)}`,
    );
    writeFileSync(join(root, "a.md"), "a\n");
    writeFileSync(join(root, "b.md"), "b\n");
    await expect(act("commit", {})).rejects.toThrow("No staged changes");
    await act("commit", { all: true });
    expect(git("log", "-1", "--format=%s").trim()).toBe("Update a.md and 1 more");
    expect(git("status", "--porcelain")).toBe("");
    await expect(act("commit", { all: true })).rejects.toThrow("No changes to commit");
});

it("rejects unsafe or outdated resolutions before changing the index or worktree", async () => {
    const { root, git, check, handle, read, pair, file } = conflictingBranches();
    const { version } = await read();
    const act = (action: string, args: Record<string, unknown>) =>
        handle({ action, version, ...args });
    for (const branch of ["main", "--help", "topic/one~1", "missing"])
        await expect(act("checkConflicts", { ...pair, branch })).rejects.toThrow(
            "different local branches",
        );
    const { incoming } = await check();
    const resolve = (path: string, text: string) =>
        act("resolveConflicts", { ...pair, incoming, resolutions: [{ path, text }] });
    await expect(resolve("../escape", "text")).rejects.toThrow("Resolve all");
    await expect(resolve(file, "<<<<<<< main\n")).rejects.toThrow("Resolve all");
    writeFileSync(join(root, file), "draft");
    expect((await check()).files).toHaveLength(1);
    await expect(resolve(file, "text")).rejects.toThrow("Repository changed");
    await expect(
        handle({
            action: "resolveConflicts",
            version: (await read()).version,
            ...pair,
            incoming,
            resolutions: [{ path: file, text: "text" }],
        }),
    ).rejects.toThrow("clean working tree");
    expect(readFileSync(join(root, file), "utf8")).toBe("draft");
    git("restore", file);
    git("branch", "-f", pair.branch, "HEAD");
    expect((await check()).files).toEqual([]);
    await expect(resolve(file, "text")).rejects.toThrow("Incoming branch changed");
    expect(git("status", "--porcelain")).toBe("");
});

it("reports binary conflicts and refuses to stage a partial resolution", async () => {
    const { root, git, read, act } = fixture();
    for (const [branch, value] of [
        ["main", 0],
        ["feature", 1],
        ["main", 2],
    ] as const) {
        if (value === 1) git("switch", "-qc", branch);
        if (value === 2) git("switch", "-q", branch);
        writeFileSync(join(root, "image.png"), Buffer.from([0, value]));
        writeFileSync(join(root, "file.txt"), String(value));
        git("add", ".");
        git("commit", "-m", String(value));
    }
    const before = await read();
    const pair = { target: "main", branch: "feature" };
    const preview = (await act("checkConflicts", pair)) as BranchConflicts;
    expect(preview.files).toContainEqual({ path: "image.png", text: null });
    await expect(
        act("resolveConflicts", {
            ...pair,
            incoming: preview.incoming,
            resolutions: preview.files.map(({ path }) => ({ path, text: "merged" })),
        }),
    ).rejects.toThrow("Resolve all");
    expect(await read()).toEqual(before);
});

it("stages a clean merge without moving HEAD and recognizes integrated tips", async () => {
    const { root, git, act, read } = fixture();
    writeFileSync(join(root, "base"), "keep");
    git("add", ".");
    git("commit", "-m", "base");
    const head = (await read()).head;
    git("switch", "-qc", "topic");
    writeFileSync(join(root, "new"), "incoming");
    git("add", ".");
    git("commit", "-m", "new");
    git("switch", "-q", "main");
    git("tag", "main");
    const pair = { target: "main", branch: "topic" };
    const preview = (await act("checkConflicts", pair)) as BranchConflicts;
    expect(preview.files).toEqual([]);
    expect(git("status", "--porcelain")).toBe("");
    const apply = () =>
        act("resolveConflicts", { ...pair, incoming: preview.incoming, resolutions: [] });
    writeFileSync(join(root, "base"), "draft");
    await expect(apply()).rejects.toThrow("clean working tree");
    git("restore", "base");
    await apply();
    expect(await read()).toMatchObject({ head, mergeHead: preview.incoming });
    expect(git("show", ":new")).toBe("incoming");
    await act("commit", { message: "merge topic" });
    expect(await act("checkConflicts", pair)).toMatchObject({ alreadyMerged: true });
    await expect(apply()).rejects.toThrow("Repository changed");
    expect((await read()).mergeHead).toBeUndefined();
});

it("imports a fetched origin branch, protects working branches and deletes only the local ref", async () => {
    const { root, git, handle, act } = fixture();
    const branches = () => handle({ action: "branches" }) as Promise<GitState>;
    writeFileSync(join(root, "dooc.yaml"), "document: {}");
    git("add", ".");
    git("commit", "-m", "base");
    expect((await branches()).branchActions?.fetch).toBe(false);
    const remote = join(root, ".git", "remote.git");
    git("init", "--bare", "--initial-branch=main", remote);
    git("push", remote, "HEAD:refs/heads/test/docs");
    git("remote", "add", "origin", remote);
    await act("fetch");
    const oid = git("rev-parse", "HEAD").trim();
    const tip = { branch: "test/docs", oid };
    expect((await branches()).branchActions).toEqual({ fetch: true, origin: [tip], removable: [] });
    await expect(act("trackBranch", { ...tip, oid: "stale" })).rejects.toThrow(
        "Repository changed",
    );
    await act("trackBranch", tip);
    expect(git("branch", "--show-current").trim()).toBe("main");
    expect(git("rev-parse", "--abbrev-ref", "test/docs@{upstream}").trim()).toBe(
        "origin/test/docs",
    );
    expect((await branches()).branchActions?.removable).toEqual([tip]);
    await expect(act("trackBranch", tip)).rejects.toThrow("Repository changed");
    await expect(act("deleteBranch", { branch: "main", oid })).rejects.toThrow(
        "Repository changed",
    );
    await expect(act("deleteBranch", { ...tip, oid: "stale" })).rejects.toThrow(
        "Repository changed",
    );
    await act("deleteBranch", tip);
    expect(git("branch", "--list", tip.branch)).toBe("");
    expect(git("rev-parse", "refs/remotes/origin/test/docs").trim()).toBe(oid);
    expect(git("--git-dir", remote, "rev-parse", "refs/heads/test/docs").trim()).toBe(oid);
    git("switch", "-qc", "unmerged");
    git("commit", "--allow-empty", "-m", "local");
    const unmerged = git("rev-parse", "HEAD").trim();
    git("switch", "-q", "main");
    await expect(act("deleteBranch", { branch: "unmerged", oid: unmerged })).rejects.toThrow();
    expect(git("rev-parse", "unmerged").trim()).toBe(unmerged);
    git("worktree", "add", "-q", join(root, ".git", "checkout"), "unmerged");
    expect((await branches()).branchActions?.removable).toEqual([]);
});
