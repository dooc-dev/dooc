import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { parseManifest, serializeManifest } from "../core/content-metadata.js";
import { checkSite } from "./check.js";
import { createCompiler } from "./compile.js";
import { exportEntries } from "./export.js";
import { completeFilePaths, filesSnapshot, updateFiles } from "./files.js";
import { parseManifestText, projectRoot, readManifest } from "./manifest.js";
import { readTextfile } from "./textfile.js";

const roots: string[] = [];
const fixture = (rules = ".doocignore") => {
    const root = mkdtempSync(join(tmpdir(), "dooc-gitignore-"));
    roots.push(root);
    writeFileSync(
        join(root, "dooc.yaml"),
        `system: { gitignore: ${rules} }\ndocument: { url: guide.md }\n`,
    );
    writeFileSync(join(root, "guide.md"), "Guide content.\n");
    return root;
};
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it.each([
    ".gitignore",
    ".doocignore",
    "config/.gitignore.docs",
    "docs/ignore rules.txt",
])("round-trips system.gitignore %s", (gitignore) => {
    for (const pages of [{ document: {} }, { center_contents: [] }]) {
        const manifest = parseManifest({ system: { gitignore }, ...pages });
        expect(manifest).toMatchObject({ gitignore, errors: [] });
        expect(parseManifestText(serializeManifest(manifest.tree, manifest))).toEqual(manifest);
    }
});

it.each([
    false,
    [],
    null,
    "",
    " ",
    "../ignore",
    "/ignore",
    "a/../ignore",
    "a\\ignore",
    "https://example.com/ignore",
    ".env",
    ".dooc/user/ignore",
])("rejects invalid system.gitignore values %j", (gitignore) => {
    expect(parseManifest({ system: { gitignore }, document: {} }).errors.join(" ")).toContain(
        "system.gitignore",
    );
});

it("uses only the selected rules for tracked and untracked files, rooted at the manifest", () => {
    const root = fixture("config/.gitignore.docs");
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    git("init");
    mkdirSync(join(root, "config"));
    mkdirSync(join(root, "private"));
    writeFileSync(join(root, ".gitignore"), "guide.md\n");
    writeFileSync(join(root, "config/.gitignore"), "keep.txt\n");
    writeFileSync(
        join(root, "config/.gitignore.docs"),
        "/tracked.md\nprivate/\n*.txt\n!keep.txt\n",
    );
    for (const path of [
        "tracked.md",
        "config/tracked.md",
        "config/keep.txt",
        "private/keep.txt",
        "skip.txt",
    ])
        writeFileSync(join(root, path), path);
    git("add", "tracked.md");
    expect(filesSnapshot(root).files.map(({ path }) => path)).toEqual([
        "config/keep.txt",
        "config/tracked.md",
        "guide.md",
    ]);
    expect(completeFilePaths(root, "")).toEqual(["config/", "guide.md"]);
    expect(() => readTextfile(root, "tracked.md")).toThrow(/ignored/);
    expect(readTextfile(root, "guide.md")).toContain("Guide");
    expect(git("check-ignore", "guide.md").toString().trim()).toBe("guide.md");
    writeFileSync(join(root, "dooc.yaml"), "document: {}\n");
    const paths = filesSnapshot(root).files.map(({ path }) => path);
    expect(paths).toContain("tracked.md");
    expect(paths).not.toContain("guide.md");
});

it("applies the active named manifest's rules before resolving includes", () => {
    const root = fixture();
    writeFileSync(join(root, ".doocignore"), "guide.md\n");
    writeFileSync(
        join(root, "team.dooc.yaml"),
        "system: { gitignore: .teamignore }\ndocument: { url: dooc.yaml }\n",
    );
    projectRoot(join(root, "team.dooc.yaml"));
    writeFileSync(join(root, ".teamignore"), "dooc.yaml\n");
    expect(readManifest(root).errors.join(" ")).toMatch(/ignored.*dooc.yaml/);
    writeFileSync(join(root, ".teamignore"), "");
    expect(readManifest(root).errors).toEqual([]);
    expect(readTextfile(root, "guide.md")).toContain("Guide");
});

it("refreshes standalone checks, incremental compiles and source exports after changes", () => {
    const root = fixture();
    const compiler = createCompiler(root);
    writeFileSync(join(root, ".gitignore"), "guide.md\n");
    writeFileSync(join(root, ".doocignore"), "draft.md\n");
    expect(compiler.compile().errors).toEqual([]);
    expect(checkSite(root, { only: ["render"] }).exitCode).toBe(0);
    const entries = exportEntries(root);
    expect(entries).toContainEqual({ name: ".doocignore", data: Buffer.from("draft.md\n") });
    expect(entries.map(({ name }) => name)).not.toContain(".gitignore");
    const copy = fixture();
    for (const { name, data } of entries) writeFileSync(join(copy, name), data);
    writeFileSync(join(copy, "draft.md"), "Draft");
    expect(() => readTextfile(copy, "draft.md")).toThrow(/ignored/);
    writeFileSync(join(root, ".doocignore"), "guide.md\n");
    expect(compiler.compile().errors.join(" ")).toContain("ignored");
    expect(checkSite(root, { only: ["render"] }).exitCode).toBe(1);
    expect(() => exportEntries(root)).toThrow(/ignored/);
    writeFileSync(
        join(root, "dooc.yaml"),
        "system: { gitignore: .newignore }\ndocument: { url: guide.md }\n",
    );
    writeFileSync(join(root, ".newignore"), "");
    expect(compiler.compile().errors).toEqual([]);
});

it("follows moves of the configured file", () => {
    const root = fixture("rules.txt");
    writeFileSync(join(root, "rules.txt"), "draft.md\n");
    updateFiles(root, {
        action: "move",
        paths: ["rules.txt"],
        directory: "config",
        revision: filesSnapshot(root).revision,
    });
    expect(readManifest(root)).toMatchObject({ gitignore: "config/rules.txt", errors: [] });
    expect(exportEntries(root).map(({ name }) => name)).toContain("config/rules.txt");
});

it.each([
    "missing",
    "directory",
    "outside symlink",
    "binary",
])("reports a %s rules file and keeps the manifest editable", (kind) => {
    const root = fixture();
    const file = join(root, ".doocignore");
    if (kind === "directory") mkdirSync(file);
    if (kind === "outside symlink") symlinkSync(join(fixture(), "guide.md"), file);
    if (kind === "binary") writeFileSync(file, "invalid\0rules");
    expect(readManifest(root).errors.join(" ")).toContain("system.gitignore");
    const compiled = createCompiler(root).compile();
    expect(compiled.errors.join(" ")).toContain("system.gitignore");
    expect(compiled.docs).toEqual([]);
    expect(checkSite(root).exitCode).toBe(1);
    expect(() => exportEntries(root)).toThrow(/system.gitignore/);
    expect(readTextfile(root, "dooc.yaml")).toContain("gitignore");
});

it.each([
    undefined,
    "files/app/.gitignore",
])("discovers source code without walking dependency trees (system.gitignore %s)", (gitignore) => {
    const root = fixture();
    const source = "files/app/src/index.ts";
    const app = join(root, "files/app");
    for (const dir of ["src", "src/__pycache__", "node_modules/pkg", "dist"])
        mkdirSync(join(app, dir), { recursive: true });
    writeFileSync(
        join(root, "dooc.yaml"),
        "system:\n" +
            (gitignore ? `  gitignore: ${gitignore}\n` : "") +
            "  format:\n    ts: { folders: [files] }\ndocument: { url: guide.md }\n",
    );
    writeFileSync(join(root, "guide.md"), `![](${source})\n`);
    writeFileSync(join(app, "package.json"), '{"name":"example"}');
    writeFileSync(join(app, ".gitignore"), "dist/\n");
    writeFileSync(join(app, ".env"), "PRIVATE");
    expect(completeFilePaths(root, "files/app/.", true)).toEqual(["files/app/.gitignore"]);
    expect(() => completeFilePaths(root, ".git/.", true)).toThrow(/project path/);
    writeFileSync(join(root, source), 'import { x } from "pkg";\n');
    for (const file of ["node_modules/pkg/index.ts", "src/__pycache__/temp.ts", "dist/output.ts"])
        writeFileSync(join(app, file), "UNWANTED");
    writeFileSync(join(app, "node_modules/pkg/broken.svg"), "invalid svg");
    expect(filesSnapshot(root).files.map(({ path }) => path)).toEqual([
        source,
        "files/app/package.json",
        "guide.md",
    ]);
    expect(completeFilePaths(root, "files/app/")).toEqual([
        "files/app/src/",
        "files/app/package.json",
    ]);
    expect(() => completeFilePaths(root, "files/app/node_modules/")).toThrow(/project path/);
    const compiled = createCompiler(root).compile();
    expect(compiled.errors).toEqual([]);
    expect(JSON.stringify(compiled)).not.toContain("UNWANTED");
    const entries = exportEntries(root);
    expect(entries.filter(({ name }) => name.endsWith(".ts")).map(({ name }) => name)).toEqual([
        source,
    ]);
    expect(checkSite(root, { only: ["render"] }).exitCode).toBe(0);
});
