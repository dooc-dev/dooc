import git from "isomorphic-git";
import { afterEach, expect, it } from "vitest";
import { createBrowserGit, gitOptions } from "./browser-git.js";
import { branchObjects } from "./browser-git-conflicts.js";
import { fs } from "./browser-host.js";
import { memoryFiles, replaceMemory } from "./browser-storage.js";
import type { GitState } from "./git-types.js";

const root = "/browser-git-test";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("defers only provider reads beyond the browser storage transaction", async () => {
    await git.init({ fs, dir: root, defaultBranch: "main" });
    const driver = createBrowserGit(root, { url: "https://github.com/owner/repo.git" });
    const { version } = await driver.state();
    const read = await driver.prepare({ action: "read", includePullRequests: false });
    expect(typeof read).toBe("function");
    expect(typeof (await driver.prepare({ action: "prFiles", version }))).toBe("function");
    await expect(driver.prepare({ action: "reviewPr", version })).rejects.toThrow(
        "Invalid pull request revision",
    );
    fs.writeFileSync(`${root}/later.md`, "Edit");
    expect((await driver.state()).changes).toHaveLength(1);
    if (typeof read === "function") expect(await read()).toMatchObject({ changes: [] });
});

it("keeps omitted dependency folders out of the local directory deletion list", async () => {
    const repo = { fs, dir: root };
    const dependency = "files/app/node_modules/pkg/index.js";
    fs.mkdirSync(`${root}/files/app/node_modules/pkg`, { recursive: true });
    await git.init(repo);
    for (const filepath of [dependency, "files/app/main.ts"]) {
        fs.writeFileSync(`${root}/${filepath}`, "source");
        await git.add({ ...repo, filepath });
    }
    await git.commit({
        ...repo,
        message: "Initial",
        author: { name: "Test", email: "test@example.com" },
    });
    fs.rmSync(`${root}/files/app`, { recursive: true });
    const directory = createBrowserGit(root, {}, "App", undefined, "directory");
    expect((await directory.state()).changes.map(({ path }) => path)).toEqual([
        "files/app/main.ts",
    ]);
    const full = createBrowserGit(root, {});
    expect((await full.state()).changes.map(({ path }) => path)).toContain(dependency);
});
it("reports working changes to HEAD-tracked files under the browser manifest folder", async () => {
    fs.mkdirSync(`${root}/docs`, { recursive: true });
    await git.init({ fs, dir: root });
    const driver = createBrowserGit(root, {});
    expect(await driver.changedTrackedFiles("docs")).toEqual(new Set());
    for (const file of ["docs/map.png", "docs/notes.md", "outside.md"]) {
        fs.writeFileSync(`${root}/${file}`, new Uint8Array([0, 255]));
        await git.add({ fs, dir: root, filepath: file });
    }
    await git.commit({
        fs,
        dir: root,
        message: "Initial",
        author: { name: "Test", email: "test@example.com" },
    });
    for (const file of ["docs/map.png", "docs/notes.md", "docs/new.md", "outside.md"])
        fs.writeFileSync(`${root}/${file}`, new Uint8Array([255, 42, 0]));
    await git.add({ fs, dir: root, filepath: "docs/notes.md" });
    expect(await driver.changedTrackedFiles("docs")).toEqual(new Set(["map.png", "notes.md"]));
    fs.writeFileSync(`${root}/docs/notes.md`, new Uint8Array([0, 255]));
    expect(await driver.changedTrackedFiles("docs")).toEqual(new Set(["map.png"]));
});
it("commits without a settings form and respects an existing repository identity", async () => {
    const repo = { fs, dir: root };
    await git.init({ ...repo, defaultBranch: "main" });
    const driver = createBrowserGit(root, {});
    const commit = async (message: string) => {
        fs.writeFileSync(`${root}/page.md`, message);
        await git.add({ ...repo, filepath: "page.md" });
        await driver.execute({
            action: "commit",
            message,
            version: (await driver.state()).version,
        });
        const { commit } = await git.readCommit({ ...repo, oid: (await driver.state()).head });
        return commit.author;
    };
    expect(await commit("First draft")).toMatchObject({ name: "dooc", email: "dooc@localhost" });
    await git.setConfig({ ...repo, path: "user.name", value: "Writer" });
    await git.setConfig({ ...repo, path: "user.email", value: "writer@example.com" });
    expect(await commit("Review")).toMatchObject({ name: "Writer", email: "writer@example.com" });
});
it("stages selected files, guards stale edits, commits and shows staged plus working changes", async () => {
    fs.mkdirSync(root, { recursive: true });
    await git.init({ fs, dir: root, defaultBranch: "main" });
    fs.writeFileSync(`${root}/a.md`, "one\n");
    fs.writeFileSync(`${root}/b.md`, "other\n");
    const driver = createBrowserGit(root, { author: { name: "Test", email: "test@example.com" } });
    const run = async (input: Record<string, unknown>) =>
        driver.execute({ ...input, version: (await driver.state()).version });
    await run({ action: "stage", path: "a.md" });
    const created = await run({ action: "commit", message: "Initial" });
    expect(created).toMatchObject({ ok: true, head: (await driver.state()).head });
    expect((await driver.state()).changes).toEqual([{ path: "b.md", index: "?", worktree: "?" }]);
    fs.writeFileSync(`${root}/a.md`, "two\n");
    const stale = await driver.state();
    fs.writeFileSync(`${root}/a.md`, "three\n");
    await expect(
        driver.execute({ action: "stage", path: "a.md", version: stale.version }),
    ).rejects.toThrow("Repository changed");
    await run({ action: "stage", path: "a.md" });
    fs.writeFileSync(`${root}/a.md`, "four\n");
    const diff = (await run({ action: "diff", path: "a.md" })) as { diff: string };
    expect(diff.diff).toContain("+three");
    expect(diff.diff).toContain("+four");
    const preview = async (side: string) =>
        ((await run({ action: "diff", path: "a.md", side })) as { diff: string }).diff;
    expect(await preview("staged")).toContain("-one\n+three");
    expect(await preview("staged")).not.toContain("four");
    expect(await preview("unstaged")).toContain("-three\n+four");
    expect(await preview("unstaged")).not.toContain("-one");
    await expect(preview("other")).rejects.toThrow("Invalid Git diff side");
    expect(((await driver.execute({ action: "read" })) as GitState).localCapabilities).toEqual([
        "checkConflicts",
    ]);
    await run({ action: "unstage", path: "a.md" });
    expect((await driver.state()).changes[0]?.index).toBe(" ");
});

it("directs unsupported remote configurations to the workspace server", async () => {
    await git.init({ fs, dir: root, defaultBranch: "main" });
    for (const url of ["https://user@example.invalid/repo.git", "git@example.invalid:repo.git"]) {
        const driver = createBrowserGit(root, { url });
        await expect(
            driver.execute({ action: "fetch", version: (await driver.state()).version }),
        ).rejects.toThrow("Use the workspace server");
    }
});

it("sends tokens only to the selected Git origin and requires an explicit proxy", () => {
    const options = gitOptions("/workspace", {
        url: "https://github.com/owner/repo.git",
        token: "secret",
    });
    expect(options.corsProxy).toBe("");
    expect(options.onAuth("https://github.com/owner/repo.git")).toEqual({
        username: "token",
        password: "secret",
    });
    expect(options.onAuth("https://other.example/repo.git")).toEqual({ cancel: true });
});

it.each([
    false,
    true,
])("checks and stages a merge from a committed browser branch (separate storage %s)", async (separate) => {
    const author = { name: "Test", email: "test@example.com" };
    const dir = root;
    fs.mkdirSync(dir, { recursive: true });
    await git.init({ fs, dir, defaultBranch: "main" });
    const write = async (filepath: string, text: string) => {
        fs.writeFileSync(`${dir}/${filepath}`, text);
        await git.add({ fs, dir, filepath });
    };
    const commit = (message: string, date = "2026-01-01T12:00:00Z", timezoneOffset = 0) =>
        git.commit({
            fs,
            dir,
            author,
            message,
            committer: { ...author, timestamp: Date.parse(date) / 1000, timezoneOffset },
        });
    await write("a.md", "base\n");
    await write("removed", "remove me\n");
    await commit("base");
    const base = memoryFiles(root);
    await git.branch({ fs, dir, ref: "other" });
    await git.checkout({ fs, dir, ref: "other" });
    await write("a.md", "incoming\n");
    await write("new", "added\n");
    fs.unlinkSync(`${dir}/removed`);
    await git.remove({ fs, dir, filepath: "removed" });
    const incoming = await commit("incoming", "2026-01-04T01:23:45Z", 480);
    const source = separate
        ? { branch: "other", head: incoming, objects: branchObjects(dir) }
        : undefined;
    if (separate) replaceMemory(dir, base);
    else await git.checkout({ fs, dir, ref: "main" });
    await write("a.md", "current\n");
    const head = await commit("current", "2026-01-04T17:34:56Z", -540);
    const driver = createBrowserGit(dir, { author });
    const run = async (action: string, input = {}) =>
        driver.execute({
            action,
            target: "main",
            branch: "other",
            source,
            version: (await driver.state()).version,
            ...input,
        });
    const before = memoryFiles(root);
    expect(await run("mergeHistory", { incoming })).toMatchObject({
        commits: [{ oid: incoming, subject: "incoming", date: "2026-01-03T17:23:45" }],
        more: false,
    });
    const detail = await run("mergeHistory", { incoming, commit: incoming });
    expect(detail).toMatchObject({ files: 3, patch: expect.stringContaining("-base") });
    expect(detail).not.toMatchObject({ patch: expect.stringContaining("-current") });
    await expect(run("mergeHistory", { incoming, commit: head })).rejects.toThrow("Invalid commit");
    await expect(run("mergeHistory", { incoming: head })).rejects.toThrow(
        "Incoming branch changed",
    );
    expect(await run("checkConflicts", { compare: true })).toMatchObject({
        diff: {
            files: 3,
            additions: 2,
            deletions: 2,
            patch: expect.stringContaining("+incoming"),
            changes: [
                { path: "a.md", kind: "updated", start: 0 },
                { path: "removed", kind: "deleted" },
                { path: "new", kind: "new" },
            ],
        },
    });
    expect(await run("checkConflicts")).toEqual({
        incoming,
        dates: { current: "2026-01-05T02:34:56", incoming: "2026-01-03T17:23:45" },
        files: [
            { path: "a.md", text: "<<<<<<< main\ncurrent\n=======\nincoming\n>>>>>>> other\n" },
        ],
    });
    expect(memoryFiles(root)).toEqual(before);
    const resolutions = [{ path: "a.md", text: "resolved\n" }];
    await expect(run("resolveConflicts", { incoming: head, resolutions })).rejects.toThrow(
        "Incoming branch changed",
    );
    await expect(
        run("resolveConflicts", { incoming, resolutions, skip: ["a.md"] }),
    ).rejects.toThrow("Invalid skipped files");
    await run("resolveConflicts", {
        incoming,
        resolutions,
        skip: separate ? [] : ["new", "removed"],
    });
    expect((await driver.state()).mergeHead).toBe(incoming);
    expect(fs.readFileSync(`${dir}/a.md`, "utf8")).toBe("resolved\n");
    expect(fs.existsSync(`${dir}/new`)).toBe(separate);
    expect(fs.existsSync(`${dir}/removed`)).toBe(!separate);
    await run("commit");
    const state = await driver.state();
    expect((await git.readCommit({ fs, dir, oid: state.head })).commit.message).toBe(
        `Merge ${incoming.slice(0, 7)}\n`,
    );
    expect(state.mergeHead).toBeUndefined();
    expect(state.changes).toEqual([]);
    expect((await git.readCommit({ fs, dir, oid: state.head })).commit.parent).toEqual([
        head,
        incoming,
    ]);
});

it.each([
    true,
    false,
])("materializes all files for a clean browser merge (fast forward %s)", async (fastForward) => {
    const author = { name: "Test", email: "test@example.com" };
    const repo = { fs, dir: root };
    fs.mkdirSync(root, { recursive: true });
    await git.init({ ...repo, defaultBranch: "main" });
    const add = async (filepath: string) => {
        fs.writeFileSync(`${root}/${filepath}`, filepath);
        await git.add({ ...repo, filepath });
        return git.commit({ ...repo, message: filepath, author });
    };
    await add("base");
    await git.branch({ ...repo, ref: "topic", checkout: true });
    const incoming = await add("other");
    await git.checkout({ ...repo, ref: "main" });
    if (!fastForward) await add("ours");
    const driver = createBrowserGit(root, { author });
    const { head, version } = await driver.state();
    const pair = { branch: "topic", target: "main", version };
    expect(await driver.execute({ action: "checkConflicts", ...pair })).toEqual({
        incoming,
        files: [],
    });
    expect(fs.existsSync(`${root}/other`)).toBe(false);
    await driver.execute({ action: "resolveConflicts", ...pair, incoming, resolutions: [] });
    expect(await driver.state()).toMatchObject({
        head,
        mergeHead: incoming,
        changes: [{ path: "other", index: "A" }],
    });
    expect(fs.readFileSync(`${root}/base`, "utf8")).toBe("base");
    expect(fs.readFileSync(`${root}/other`, "utf8")).toBe("other");
    if (!fastForward) expect(fs.readFileSync(`${root}/ours`, "utf8")).toBe("ours");
    await driver.execute({
        action: "commit",
        message: "merge",
        version: (await driver.state()).version,
    });
    expect(
        await driver.execute({
            action: "checkConflicts",
            ...pair,
            version: (await driver.state()).version,
        }),
    ).toMatchObject({ alreadyMerged: true });
});

it("marks a partial browser patch even when it is the last file", async () => {
    const repo = { fs, dir: root };
    const author = { name: "Test", email: "test@example.com" };
    await git.init({ ...repo, defaultBranch: "main" });
    await git.commit({ ...repo, author, message: "base" });
    await git.branch({ ...repo, ref: "topic", checkout: true });
    for (const filepath of ["a", "b"]) {
        fs.writeFileSync(`${root}/${filepath}`, "x".repeat(60_000));
        await git.add({ ...repo, filepath });
    }
    await git.commit({ ...repo, author, message: "long lines" });
    await git.checkout({ ...repo, ref: "main" });
    const driver = createBrowserGit(root, { author });
    const result = await driver.execute({
        action: "checkConflicts",
        target: "main",
        branch: "topic",
        version: (await driver.state()).version,
        compare: true,
    });
    expect(result).toMatchObject({
        diff: {
            additions: 2,
            limited: true,
            changes: [
                { path: "a", start: 0 },
                { path: "b", end: 100_000, truncated: true },
            ],
        },
    });
});

it("tracks a fetched browser ref and rejects stale, active and unmerged local deletions", async () => {
    const repo = { fs, dir: root };
    const author = { name: "Test", email: "test@example.com" };
    fs.mkdirSync(root, { recursive: true });
    await git.init({ ...repo, defaultBranch: "main" });
    const oid = await git.commit({ ...repo, message: "base", author });
    const ref = "refs/remotes/origin/test/docs";
    await git.writeRef({ ...repo, ref, value: oid });
    const driver = createBrowserGit(root, { url: "https://example.invalid/repo.git" });
    const run = async (action: string, input = {}) =>
        driver.execute({ action, version: (await driver.state()).version, ...input });
    const tip = { branch: "test/docs", oid };
    expect(((await run("branches")) as GitState).branchActions).toEqual({
        fetch: true,
        origin: [tip],
        removable: [],
    });
    await run("trackBranch", tip);
    expect((await driver.state()).branches).toContain(tip.branch);
    expect(await git.getConfig({ ...repo, path: "branch.test/docs.remote" })).toBe("origin");
    await expect(run("deleteBranch", { branch: "main", oid })).rejects.toThrow(
        "Repository changed",
    );
    await expect(run("deleteBranch", { ...tip, oid: "stale" })).rejects.toThrow(
        "Repository changed",
    );
    await run("deleteBranch", tip);
    expect((await driver.state()).branches).toEqual(["main"]);
    expect(await git.resolveRef({ ...repo, ref })).toBe(oid);
    await git.branch({ ...repo, ref: "topic", checkout: true });
    const other = await git.commit({ ...repo, message: "other", author });
    await git.checkout({ ...repo, ref: "main" });
    await expect(run("deleteBranch", { branch: "topic", oid: other })).rejects.toThrow("unmerged");
});

it("auto commits saved browser files only on non-default branches", async () => {
    const repo = { fs, dir: root };
    await git.init({ ...repo, defaultBranch: "main" });
    const path = "guide.md";
    fs.writeFileSync(`${root}/${path}`, "base");
    await git.add({ ...repo, filepath: path });
    const author = { name: "Test", email: "test@example.com" };
    await git.commit({ ...repo, author, message: "Initial" });
    const driver = createBrowserGit(root, { author });
    const save = async () => {
        const { branch, version } = await driver.state();
        return driver.execute({ action: "autoCommit", branch, version, path, content: "saved" });
    };
    fs.writeFileSync(`${root}/${path}`, "saved");
    await expect(save()).rejects.toThrow();
    fs.writeFileSync(`${root}/${path}`, "base");
    await git.branch({ ...repo, ref: "topic", checkout: true });
    fs.writeFileSync(`${root}/${path}`, "external");
    await expect(save()).rejects.toThrow();
    fs.writeFileSync(`${root}/${path}`, "saved");
    fs.writeFileSync(`${root}/notes.txt`, "other");
    await save();
    expect(await driver.base(path)).toBe("saved");
    expect((await driver.state()).changes.map(({ path }) => path)).toEqual(["notes.txt"]);
});
