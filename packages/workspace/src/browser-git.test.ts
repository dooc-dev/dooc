import git from "isomorphic-git";
import { afterEach, expect, it } from "vitest";
import { createBrowserGit, gitOptions } from "./browser-git.js";
import { branchObjects } from "./browser-git-conflicts.js";
import { fs } from "./browser-host.js";
import { memoryFiles, replaceMemory } from "./browser-storage.js";
import type { GitState } from "./git-types.js";

const root = "/browser-git-test";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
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
    await run("resolveConflicts", { incoming, resolutions });
    expect((await driver.state()).mergeHead).toBe(incoming);
    expect(fs.readFileSync(`${dir}/a.md`, "utf8")).toBe("resolved\n");
    expect(fs.readFileSync(`${dir}/new`, "utf8")).toBe("added\n");
    expect(fs.existsSync(`${dir}/removed`)).toBe(false);
    await run("commit", { message: "merged" });
    const state = await driver.state();
    expect(state.mergeHead).toBeUndefined();
    expect(state.changes).toEqual([]);
    expect((await git.readCommit({ fs, dir, oid: state.head })).commit.parent).toEqual([
        head,
        incoming,
    ]);
});
