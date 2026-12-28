import git from "isomorphic-git";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../engine/src/compiler/host.js", () => import("./browser-host.js"));

import { manifestFile, projectRoot } from "../../engine/src/compiler/manifest.js";
import { resolveVersionSelection } from "../../engine/src/compiler/version-history.js";
import { parseVersionSelection } from "../../engine/src/core/document-version.js";
import { gitDiffHtml } from "../../frontend/src/document-diff-report.js";
import { createBrowserGit } from "./browser-git.js";
import { fs } from "./browser-host.js";
import { createBrowserVersions } from "./browser-versions.js";

const root = "/browser-version-test";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("distinguishes a Git draft from an unversioned folder and missing hash snapshots", async () => {
    fs.mkdirSync(root, { recursive: true });
    const file = `${root}/dooc.yaml`;
    fs.writeFileSync(file, "document: {}\n");
    const versions = createBrowserVersions(root, root);
    const latest = (preview = true) =>
        resolveVersionSelection(versions, parseVersionSelection("latest"), "latest", preview);
    try {
        expect((await latest()).gitDraft).toBeFalsy();
        await git.init({ fs, dir: root, defaultBranch: "main" });
        expect(await latest()).toMatchObject({ rows: [], gitDraft: true });
        await expect(latest(false)).rejects.toThrow("No published document versions");
        fs.writeFileSync(file, "version: { minor: hash, patch: hash }\ndocument: {}\n");
        await expect(latest()).rejects.toThrow("No published document versions");
        fs.writeFileSync(file, "version: { major: 1, minor: 4, patch: git }\ndocument: {}\n");
        expect((await latest()).gitDraft).toBe(true);
        await git.add({ fs, dir: root, filepath: "dooc.yaml" });
        await git.commit({
            fs,
            dir: root,
            message: "First",
            author: { name: "Test", email: "test@example.com" },
        });
        expect((await latest()).rows[0]?.version).toBe("1.4.0");
    } finally {
        versions.close();
    }
});

it("reads first-parent versions in memory without checking out or changing working files", async () => {
    fs.mkdirSync(`${root}/docs`, { recursive: true });
    await git.init({ fs, dir: root, defaultBranch: "main" });
    fs.writeFileSync(
        `${root}/docs/dooc.yaml`,
        "version: { major: 1, minor: git, patch: git }\nsystem: { gitignore: .gitignore }\ndocument:\n  children: [ { document: { url: guide.md } } ]\n",
    );
    fs.writeFileSync(`${root}/docs/.gitignore`, "draft.md\n");
    fs.writeFileSync(`${root}/docs/guide.md`, "Original\n");
    const commit = async () => {
        await git.add({ fs, dir: root, filepath: "." });
        return git.commit({
            fs,
            dir: root,
            message: "Change",
            author: { name: "Test", email: "test@example.com" },
        });
    };
    const first = await commit();
    fs.writeFileSync(`${root}/docs/guide.md`, "Updated\n");
    const head = await commit();
    fs.writeFileSync(`${root}/docs/guide.md`, "Unsaved\n");
    const prepare = vi.fn(async () => {});
    const versions = createBrowserVersions(
        root,
        projectRoot(`${root}/docs/dooc.yaml`),
        "dooc.yaml",
        prepare,
    );
    try {
        const opened = await versions.openCommit(first);
        expect(await versions.list()).toEqual([
            { version: "1.0.1", revision: head, current: true },
            { version: "1.0.0", revision: first, current: false },
        ]);
        expect(String(fs.readFileSync(`${opened}/guide.md`))).toBe("Original\n");
        const snapshot = await versions.open(first);
        expect(String(fs.readFileSync(`${snapshot}/.gitignore`))).toBe("draft.md\n");
        expect(String(fs.readFileSync(`${snapshot}/guide.md`))).toBe("Original\n");
        expect(String(fs.readFileSync(`${root}/docs/guide.md`))).toBe("Unsaved\n");
        expect(await git.resolveRef({ fs, dir: root, ref: "HEAD" })).toBe(head);
        await expect(versions.open("../workspace")).rejects.toThrow("not available");
        const next = await commit();
        expect((await versions.list())[0]).toEqual({
            version: "1.0.2",
            revision: next,
            current: true,
        });
        expect(prepare).toHaveBeenCalledTimes(3);
        expect(String(fs.readFileSync(`${snapshot}/guide.md`))).toBe("Original\n");
    } finally {
        versions.close();
    }
});

it("retries unreadable blobs but skips revisions before the browser document existed", async () => {
    fs.mkdirSync(root, { recursive: true });
    const local = { fs, dir: root };
    await git.init({ ...local, defaultBranch: "main" });
    const commit = async (file: string, contents: string) => {
        fs.writeFileSync(`${root}/${file}`, contents);
        await git.add({ ...local, filepath: file });
        return git.commit({
            ...local,
            message: file,
            author: { name: "Test", email: "test@example.com" },
        });
    };
    const absent = await commit("guide.md", "Guide");
    const head = await commit("dooc.yaml", "document: { url: guide.md }\n");
    const versions = createBrowserVersions(root, root);
    const read = vi.spyOn(git, "readBlob").mockRejectedValueOnce(new Error("Read failed"));
    try {
        await expect(versions.list()).rejects.toThrow("Read failed");
        expect(await versions.list()).toEqual([
            { version: "0.0.0", revision: head, current: true },
        ]);
        await expect(versions.openCommit(absent)).rejects.toThrow("not available");
    } finally {
        read.mockRestore();
        versions.close();
    }
});

it("keeps same-folder manifests and manual snapshots independent in browser storage", async () => {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
        `${root}/dooc.yaml`,
        "version: { major: 1, minor: 0, patch: 0 }\ndocument: {}\n",
    );
    fs.writeFileSync(
        `${root}/child.dooc.yaml`,
        "version: { major: 5, minor: 2, patch: 1 }\ndocument: { url: guide.md }\n",
    );
    fs.writeFileSync(`${root}/guide.md`, "Child content.\n");
    projectRoot(`${root}/dooc.yaml`);
    const versions = createBrowserVersions(root, root, "child.dooc.yaml");
    try {
        expect(await versions.list()).toEqual([
            { version: "5.2.1", revision: "current", current: true },
        ]);
        const historical = await versions.open("current");
        expect(manifestFile(historical)).toBe("child.dooc.yaml");
        expect(manifestFile(root)).toBe("dooc.yaml");
        expect(String(fs.readFileSync(`${historical}/guide.md`))).toBe("Child content.\n");
    } finally {
        versions.close();
    }
});

it("generates a Git card review of saved files in the selected browser document", async () => {
    fs.mkdirSync(`${root}/docs`, { recursive: true });
    await git.init({ fs, dir: root, defaultBranch: "main" });
    fs.writeFileSync(`${root}/docs/team.dooc.yaml`, "document: {url: guide.md}\n");
    fs.writeFileSync(`${root}/docs/guide.md`, "Delivery at 20:00\n");
    const doc = projectRoot(`${root}/docs/team.dooc.yaml`);
    const driver = createBrowserGit(root, {}, "Team", (head, input) =>
        gitDiffHtml(doc, head, createBrowserVersions(root, doc), input),
    );
    const report = async (view?: string) =>
        driver.execute({ action: "diffReport", view, version: (await driver.state()).version });
    await expect(report()).rejects.toThrow("first commit");
    await git.add({ fs, dir: root, filepath: "." });
    const head = await git.commit({
        fs,
        dir: root,
        message: "Initial",
        author: { name: "Test", email: "test@example.com" },
    });
    expect(await report()).toContain("No changes.");
    fs.writeFileSync(`${root}/docs/guide.md`, "Staged\n");
    await git.add({ fs, dir: root, filepath: "docs/guide.md" });
    fs.writeFileSync(`${root}/docs/guide.md`, "Delivery at 18:00\n");
    fs.writeFileSync(`${root}/outside.md`, "Outside the document\n");
    const state = await driver.state();
    const html = await report();
    expect(html).toContain('class="only"');
    expect(html).toContain(
        '<mark data-line="1">Delivery at <span class="edit">20</span>:00</mark>',
    );
    expect(html).toContain(
        '<mark data-line="1">Delivery at <span class="edit">18</span>:00</mark>',
    );
    expect(html).not.toMatch(/Staged|Outside the document/);
    const full = await report("all");
    expect(full).toContain('id="sidebar"');
    expect(full).toContain('Delivery at <span class="edit">18</span>:00');
    expect(full).not.toContain("Outside the document");
    await expect(report("invalid")).rejects.toThrow("Expected diff view");
    expect(await driver.state()).toMatchObject({ head, version: state.version });
});

it("uses the origin default branch and ignores unfinished commits in the version display", async () => {
    fs.mkdirSync(root, { recursive: true });
    const local = { fs, dir: root };
    await git.init({ ...local, defaultBranch: "trunk" });
    fs.writeFileSync(
        `${root}/dooc.yaml`,
        "version: { major: 0, minor: 4, patch: 1 }\ndocument: {}\n",
    );
    const commit = async () => {
        await git.add({ ...local, filepath: "." });
        return git.commit({
            ...local,
            message: "Change",
            author: { name: "Test", email: "test@example.com" },
        });
    };
    const first = await commit();
    await git.writeRef({ ...local, ref: "refs/remotes/origin/trunk", value: first });
    await git.writeRef({
        ...local,
        ref: "refs/remotes/origin/HEAD",
        value: "refs/remotes/origin/trunk",
        symbolic: true,
    });
    const versions = createBrowserVersions(root, root);
    try {
        expect(await versions.workingVersion()).toBeUndefined();
        await git.branch({ ...local, ref: "main", checkout: true });
        const base = await versions.workingVersion();
        expect(base).toMatchObject({ workingBranch: true, selected: "0.4.1", showSelector: false });
        fs.writeFileSync(`${root}/dooc.yaml`, "version: [unfinished");
        await commit();
        expect(await createBrowserVersions(root, root).workingVersion()).toEqual(base);
    } finally {
        versions.close();
    }
});
