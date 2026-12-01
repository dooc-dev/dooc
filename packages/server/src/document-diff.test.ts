import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { projectRoot } from "../../engine/src/compiler/manifest.js";
import { prepareStoredVersion } from "../../engine/src/compiler/stored-versions.js";
import { parseVersionConfig } from "../../engine/src/core/document-version.js";
import { diffCommand } from "./document-diff-cli.js";
import { diffHtml, diffText } from "./document-diff-report.js";
import { documentComparison } from "./document-diff-sources.js";

const roots: string[] = [];
const setup = () => {
    const directory = mkdtempSync(join(tmpdir(), "dooc-diff-"));
    roots.push(directory);
    const root = join(directory, "book");
    mkdirSync(root);
    writeFileSync(
        join(root, "book.dooc.yaml"),
        "document: {url: intro.md, children: [{document: {url: notes.md}}]}",
    );
    writeFileSync(join(root, "notes.md"), "Notes\n");
    writeFileSync(join(root, "intro.md"), "First\n");
    return projectRoot(join(root, "book.dooc.yaml"));
};
afterEach(() => {
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("compares a named manifest below the Git root using exact committed blobs and saved files", async () => {
    const root = setup();
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    git("init", "..");
    writeFileSync(join(root, ".gitattributes"), "intro.md export-ignore\n");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "Before");
    writeFileSync(join(root, "intro.md"), "Second\n");
    renameSync(join(root, "notes.md"), join(root, "todo.md"));
    const manifest = join(root, "book.dooc.yaml");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace("notes.md", "todo.md"));
    writeFileSync(join(root, "unrelated.md"), "Outside the document graph\n");
    const { report, before, after } = await documentComparison(root, []);
    expect(report.changes.map((change) => [change.kind, change.fromPath, change.toPath])).toEqual([
        ["modified", "book.dooc.yaml", "book.dooc.yaml"],
        ["modified", "intro.md", "intro.md"],
        ["renamed", "notes.md", "todo.md"],
    ]);
    expect(diffText(report, false)).toContain("-First\n+Second");
    expect(diffHtml(report, before, after)).toContain("Content-Security-Policy");
    expect(
        await diffCommand([
            "git:HEAD",
            "git:HEAD",
            "--project",
            manifest,
            "--out",
            join(root, "report.json"),
            "--format",
            "json",
            "--exit-code",
        ]),
    ).toBe(0);
    expect(JSON.parse(readFileSync(join(root, "report.json"), "utf8")).changes).toEqual([]);
    await expect(
        diffCommand(["--project", manifest, "--out", join(root, "intro.md")]),
    ).rejects.toThrow("Cannot overwrite");
    expect(
        await diffCommand([
            "--project",
            manifest,
            "--out",
            join(root, "review.txt"),
            "--exit-code",
        ]),
    ).toBe(1);
    await expect(documentComparison(root, ["git:HEAD"])).rejects.toThrow("first parent");
});

it("uses retained baselines outside Git and resolves the predecessor of latest", async () => {
    const root = setup();
    await expect(documentComparison(root, [])).rejects.toThrow("baseline");
    const config = parseVersionConfig({ minor: "hash", patch: "hash" });
    prepareStoredVersion(root, config).commit();
    writeFileSync(join(root, "intro.md"), "Retained second\n");
    prepareStoredVersion(root, config).commit();
    writeFileSync(join(root, "intro.md"), "Unpublished\n");
    const { report } = await documentComparison(root, ["latest"]);
    expect(report.from.revision).toMatch(/^hash-/);
    expect(report.from.revision).not.toBe(report.to.revision);
    expect(report.changes[0]?.hunks[0]?.lines).toContain("+Retained second");
    expect((await documentComparison(root, [])).report.changes[0]?.hunks[0]?.lines).toContain(
        "+Unpublished",
    );
});
