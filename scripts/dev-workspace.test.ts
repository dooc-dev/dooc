import { execFileSync, spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { checkSite } from "../packages/engine/src/compiler/check.js";
import { loadCodeLanguages } from "../packages/engine/src/compiler/code-languages.js";
import { collectDocLinks, compileSite } from "../packages/engine/src/compiler/compile.js";
import { exportEntries } from "../packages/engine/src/compiler/export.js";
import { walkBlocks } from "../packages/engine/src/core/blocks.js";
import { FORMAT_TRAITS } from "../packages/engine/src/core/format-collections.js";
import { docHref } from "../packages/engine/src/core/routing.js";
import { createDocumentVersions } from "../packages/server/src/document-versions.js";
import { copyDocsWorkspace, createDevWorkspace, syncDevWorkspace } from "./dev-workspace.js";

it("copies the current documentation sources into independent editable sessions", async () => {
    const parent = mkdtempSync(join(tmpdir(), "dooc-tmp-test-"));
    const docs = join(parent, "checkout");
    const contents = "dooc-docs/contents";
    const first = join(parent, "first");
    const second = join(parent, "second");
    try {
        mkdirSync(join(docs, contents), { recursive: true });
        writeFileSync(join(docs, "package.json"), "{}");
        execFileSync("git", ["-C", parent, "init", "-q"]);
        writeFileSync(join(parent, ".gitignore"), "local.txt\n");
        writeFileSync(join(docs, "dooc.yaml"), "document: {}\n");
        writeFileSync(join(docs, contents, "deleted.md"), "Deleted from disk");
        execFileSync("git", ["-C", parent, "add", "checkout"]);
        const pages = ["editor", "markdown", "media", "quickstart"];
        const manifest = [
            "document:",
            "  title: Working copy",
            "  children:",
            ...pages.map(
                (page) => `    - document: { title: ${page}, url: ${contents}/md/${page}.md }`,
            ),
            "",
        ].join("\n");
        writeFileSync(join(docs, "dooc.yaml"), manifest);
        rmSync(join(docs, contents, "deleted.md"));
        writeFileSync(join(docs, contents, "new.md"), "Untracked page");
        mkdirSync(join(docs, contents, "md"));
        for (const page of [...pages, "workspaces", "AGENTS"])
            writeFileSync(
                join(docs, contents, "md", `${page}.md`),
                `Introduction to ${page}.\n\n## Details\n\nOriginal body.\n`,
            );
        writeFileSync(join(docs, contents, "local.txt"), "Ignored local state");
        symlinkSync(join(docs, contents, "new.md"), join(docs, contents, "linked.md"));
        symlinkSync(join(parent, ".gitignore"), join(docs, contents, "outside.md"));
        mkdirSync(join(docs, contents, "assets"));
        writeFileSync(join(docs, contents, "assets", "label.txt"), "Source label");
        symlinkSync(join(docs, contents, "assets"), join(docs, contents, "linked-assets"), "dir");

        const drafts = copyDocsWorkspace(docs, first);
        const git = (...args: string[]) =>
            execFileSync("git", ["-C", first, ...args], { encoding: "utf8" }).trim();
        expect(git("branch", "--show-current")).toBe("main");
        expect(git("status", "--porcelain")).toBe("");
        expect(git("remote")).toBe("origin");
        expect(git("remote", "get-url", "origin")).toBe(join(first, ".git", "demo-origin.git"));
        expect(git("symbolic-ref", "refs/remotes/origin/HEAD")).toBe("refs/remotes/origin/main");
        expect(git("rev-list", "--count", "test..origin/test")).toBe("1");
        expect(git("rev-parse", "--abbrev-ref", "notes@{upstream}")).toBe("origin/notes");
        expect(git("rev-parse", "notes")).toBe(git("rev-parse", "origin/notes"));
        expect(git("branch", "--list", "example")).toBe("");
        expect(git("branch", "-r", "--list", "origin/example")).toBe("origin/example");
        const files = drafts.toSorted();
        expect(files).toHaveLength(3);
        for (const file of files) {
            expect(pages).toContain(basename(file, ".md"));
            expect(git("show", `main:${file}`)).toBe(readFileSync(join(docs, file), "utf8").trim());
            expect(git("show", `test:${file}`)).toMatch(
                /\n1\. .+\n2\. .+\n\n## Details\n\nOriginal body\.$/,
            );
            expect(git("show", `review:${file}`)).toMatch(
                /\n- .+\n- .+\n\n## Details\n\nOriginal body\.$/,
            );
        }
        for (const [target, incoming] of [
            ["main", "test"],
            ["main", "review"],
            ["main", "notes"],
            ["test", "review"],
            ["test", "notes"],
            ["review", "notes"],
            ["main", "origin/example"],
            ["test", "origin/example"],
            ["review", "origin/example"],
            ["notes", "origin/example"],
            ["main", "origin/test"],
        ] as const) {
            const changes = git("diff", "--no-renames", "--name-status", target, incoming).split(
                "\n",
            );
            const source = incoming.replace("origin/", "");
            expect(changes).toContain(`A\tmerge-examples/${source}/checklist.md`);
            expect(changes).toContain(`D\tmerge-examples/${source}/reminder.md`);
            expect(changes).toContain(`M\tmerge-examples/${source}/plan.md`);
            expect(changes.filter((row) => row.startsWith("A\t"))).toHaveLength(3);
            expect(changes.filter((row) => row.startsWith("D\t"))).toHaveLength(3);
            expect(changes.filter((row) => row.startsWith("M\t"))).toHaveLength(5);

            const conflicts = spawnSync(
                "git",
                [
                    "-C",
                    first,
                    "merge-tree",
                    "--write-tree",
                    "--name-only",
                    "--no-messages",
                    target,
                    incoming,
                ],
                { encoding: "utf8" },
            );
            expect(conflicts.status).toBe(1);
            const [tree, ...paths] = conflicts.stdout.trim().split("\n");
            expect(paths).toEqual(files);
            const merged = git("ls-tree", "--name-only", "-r", String(tree)).split("\n");
            for (const branch of [target, source]) {
                const folder = `merge-examples/${branch}`;
                expect(merged).toContain(`${folder}/checklist.md`);
                expect(merged).toContain(`${folder}/pages.md`);
                expect(merged).not.toContain(`${folder}/reminder.md`);
                expect(git("show", `${tree}:${folder}/plan.md`)).toContain("Ready for review");
            }
            for (const file of files)
                expect(git("show", `${tree}:${file}`).match(/^<<<<<<< /gm)).toHaveLength(1);
        }
        expect(existsSync(join(docs, "merge-examples"))).toBe(false);
        expect(existsSync(join(first, "package.json"))).toBe(false);
        expect(readFileSync(join(first, "dooc.yaml"), "utf8")).toBe(manifest);
        expect(readFileSync(join(first, contents, "new.md"), "utf8")).toBe("Untracked page");
        for (const name of ["deleted.md", "local.txt", "outside.md"])
            expect(existsSync(join(first, contents, name))).toBe(false);
        writeFileSync(join(first, contents, "linked.md"), "Session edit");
        writeFileSync(join(first, contents, "linked-assets/label.txt"), "Session label");
        writeFileSync(join(first, "dooc.yaml"), "Session manifest");
        copyDocsWorkspace(docs, second);
        expect(readFileSync(join(docs, contents, "new.md"), "utf8")).toBe("Untracked page");
        expect(readFileSync(join(second, contents, "linked.md"), "utf8")).toBe("Untracked page");
        expect(readFileSync(join(second, contents, "linked-assets/label.txt"), "utf8")).toBe(
            "Source label",
        );
        expect(readFileSync(join(second, "dooc.yaml"), "utf8")).toBe(manifest);
    } finally {
        rmSync(parent, { recursive: true, force: true });
    }
}, 20_000);

it("syncs generated changes without overwriting local edits, deletions or redirected files", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-dev-sync-"));
    const snapshot = (files: Record<string, string>) =>
        new Map(Object.entries(files).map(([file, body]) => [file, Buffer.from(body)]));
    const before = snapshot({
        "updated.md": "Old source",
        "edited.md": "Old source",
        "deleted.md": "Old source",
        "removed.md": "Old source",
        "redirected.md": "Old source",
    });
    const after = snapshot({
        "updated.md": "New source",
        "edited.md": "New source",
        "deleted.md": "New source",
        "redirected.md": "New source",
        "added.md": "New page",
        "collision.md": "New page",
    });
    try {
        for (const [file, body] of before) writeFileSync(join(root, file), body);
        writeFileSync(join(root, "edited.md"), "Local edit");
        writeFileSync(join(root, "collision.md"), "Local page");
        writeFileSync(join(root, "private.txt"), "Keep runtime data");
        rmSync(join(root, "deleted.md"));
        rmSync(join(root, "redirected.md"));
        symlinkSync(join(root, "private.txt"), join(root, "redirected.md"));
        const result = syncDevWorkspace(root, before, after);
        expect(result.updated.sort()).toEqual(["added.md", "removed.md", "updated.md"]);
        expect(result.conflicts.sort()).toEqual([
            "collision.md",
            "deleted.md",
            "edited.md",
            "redirected.md",
        ]);
        expect(readFileSync(join(root, "updated.md"), "utf8")).toBe("New source");
        expect(readFileSync(join(root, "added.md"), "utf8")).toBe("New page");
        expect(readFileSync(join(root, "edited.md"), "utf8")).toBe("Local edit");
        expect(readFileSync(join(root, "collision.md"), "utf8")).toBe("Local page");
        expect(readFileSync(join(root, "private.txt"), "utf8")).toBe("Keep runtime data");
        expect(existsSync(join(root, "deleted.md"))).toBe(false);
        expect(existsSync(join(root, "removed.md"))).toBe(false);
        expect(syncDevWorkspace(root, after, after)).toEqual({ updated: [], conflicts: [] });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

it("generates a complete feature playground and resets only the selected workspace", async () => {
    const parent = mkdtempSync(join(tmpdir(), "dooc-dev-workspace-"));
    const localReport = mkdtempSync(
        fileURLToPath(new URL("../dooc-docs/contents/dooc-test-report-", import.meta.url)),
    );
    const root = join(parent, "editor");
    const testPageUrl = "http://127.0.0.1:2002/";
    try {
        writeFileSync(join(parent, "keep.txt"), "Keep this\n");
        writeFileSync(join(localReport, "local.md"), "Local verification output\n");
        createDevWorkspace(root, testPageUrl);
        expect(existsSync(join(root, "contents", basename(localReport)))).toBe(false);
        for (const artifact of [
            "contents/md/progress.md",
            "contents/md/icon-variants.md",
            "contents/md/theme-variants.md",
            "contents/html/icon-variants.html",
            "contents/html/theme-variants.html",
            "contents/png/theme-variants",
            "contents/svg/icon-variants",
        ])
            expect(existsSync(join(root, artifact)), artifact).toBe(false);
        const generated = ["", "nested/"].flatMap((directory) =>
            [
                "build/index.html",
                "dist/bundle.zip",
                "dooc-reader/index.html",
                ".dooc/user/login.json",
            ].map((file) => directory + file),
        );
        expect(
            execFileSync("git", ["-C", root, "check-ignore", "--stdin"], {
                input: generated.join("\n"),
                encoding: "utf8",
            })
                .trim()
                .split("\n"),
        ).toEqual(generated);
        const before = readFileSync(join(root, "contents/md/start.md"), "utf8");
        const report = checkSite(root, { only: ["render"] });
        expect(report.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
        expect(report.languages).toEqual(expect.arrayContaining(["eng", "jpn", "zho"]));
        const site = compileSite(root);
        expect(site.errors).toEqual([]);
        const home = site.docs.find((doc) => doc.root);
        expect(home?.file).toBe("contents/md/start.md");
        expect(home && docHref(site.docs, home.id)).toBe("/");
        const sections = site.docs.filter((doc) => doc.parent === home?.id);
        expect(sections[0]?.file).toBe("README.md");
        expect(sections.map((doc) => doc.title)).toEqual([
            "README.md",
            "Concept",
            "Usage",
            "Specification",
            "Catalog",
            "UseCases",
            "AGENTS.md",
            "Features",
            "Project delivery",
            "Formats",
            "Library",
        ]);
        const homeLinks = collectDocLinks(before).map((url) => url.split("#")[0]);
        expect(
            site.docs
                .filter(
                    (doc) => doc.file.endsWith(".md") && !doc.root && !homeLinks.includes(doc.file),
                )
                .map((doc) => doc.file),
        ).toEqual([]);
        for (const lang of ["jpn", "zho"]) {
            const translated = readFileSync(
                join(root, `locales/${lang}/contents/md/start.md`),
                "utf8",
            );
            const links = collectDocLinks(translated);
            const files = links.map((url) => url.split("#")[0]);
            for (const section of sections)
                expect(files, `${lang}: ${section.title}`).toContain(section.file);
        }
        const formats = sections.find((doc) => doc.title === "Formats");
        expect(
            site.docs.filter((doc) => doc.parent === formats?.id).map((doc) => doc.format),
        ).toEqual(["all", ...Object.keys(FORMAT_TRAITS)]);
        expect(site.docs.map((doc) => doc.library)).toEqual(
            expect.arrayContaining(["urls", "url-previews", "skills"]),
        );
        const features = site.docs.find((doc) => doc.subformat?.ext === "feature")?.subformat;
        const featureFiles = readdirSync(new URL("../dooc-docs/contents/feature/", import.meta.url))
            .filter((file) => file.endsWith(".feature"))
            .map((file) => `contents/feature/${file}`);
        expect(features?.records.map((record) => record.file).sort()).toEqual(featureFiles.sort());
        const benchmarks = site.docs.find((doc) => doc.subformat?.ext === "performance")?.subformat;
        const speeds = site.docs.find((doc) => doc.subformat?.ext === "speed")?.subformat;
        expect(speeds?.records.length).toBeGreaterThan(0);
        for (const speed of speeds?.records ?? []) {
            expect(benchmarks?.records.some(({ file }) => file === speed.data.class)).toBe(true);
        }
        for (const benchmark of benchmarks?.records ?? []) {
            if (!benchmark.data.latest_speed) continue;
            const latest = speeds?.records.find(({ file }) => file === benchmark.data.latest_speed);
            expect(latest?.data.class).toBe(benchmark.file);
        }
        expect(site.docs.find((doc) => doc.url === testPageUrl)?.title).toBe("Iframe test page");
        expect(new Set(site.subformats?.map((format) => format.format))).toEqual(
            new Set(["json", "yaml", "toml"]),
        );
        expect(new Set(site.figures.map((figure) => figure.kind))).toEqual(
            new Set(["svg", "image", "video", "html", "pdf"]),
        );
        const blocks = site.docs.flatMap((doc) => [...walkBlocks(doc.blocks)]);
        expect([...new Set(blocks.map((block) => block.type))]).toEqual(
            expect.arrayContaining([
                "table",
                "code",
                "callout",
                "term",
                "graph",
                "schemaGraph",
                "themeVariants",
                "external",
            ]),
        );
        expect((await loadCodeLanguages(root)).codeLanguages).toContain("taskplan");
        const exported = exportEntries(root).map((entry) => entry.name);
        expect(exported).toEqual(
            expect.arrayContaining([
                "contents/task/first.task",
                "contents/md/atlas.md",
                "contents/md/atlas-records.md",
                "contents/md/features.md",
                "contents/md/collections.md",
                "contents/md/library.md",
                "contents/md/code-and-docs.md",
                "contents/skills/sync/SKILL.md",
                "contents/skills/struct/SKILL.md",
                "contents/skills/struct/assets/workers/dooc.yaml",
                "contents/skills/struct/assets/workers/preview.pool",
                "contents/skills/struct/assets/workers/main.tf",
                "contents/skills/import/SKILL.md",
                "contents/skills/d2c/SKILL.md",
                "contents/skills/c2d/SKILL.md",
                "contents/skills/code-docs-diff/SKILL.md",
                "skills/review-playground/SKILL.md",
                "contents/dxf/mounting-plate.dxf",
                "contents/svg/code-docs-workflow.svg",
                "contents/svg/semantic-diff.svg",
                "contents/svg/hosting.drawio.svg",
                "locales/jpn/contents/md/start.md",
                "locales/zho/contents/md/start.md",
                "themes/dark/contents/svg/workflow.svg",
                ".dooc/fonts/udev-gothic-regular.woff2",
                ".dooc/fonts/LICENSE.txt",
                ".dooc/code-languages/taskplan.json",
                ".dooc/editor-tools/json.json",
                ".dooc/editor-tools/json.mjs",
            ]),
        );
        const versions = createDocumentVersions(root);
        try {
            expect((await versions.list()).map((row) => row.version)).toEqual(["1.0.1", "1.0.0"]);
        } finally {
            await versions.close();
        }
        const previousTask = execFileSync(
            "git",
            ["-C", root, "show", "example:contents/task/first.task"],
            { encoding: "utf8" },
        );
        expect(JSON.parse(previousTask).status).toBe("Todo");
        expect(
            JSON.parse(readFileSync(join(root, "contents/task/first.task"), "utf8")).status,
        ).toBe("Doing");
        expect(
            execFileSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" }),
        ).toBe("");
        expect(
            execFileSync("git", ["-C", root, "rev-parse", "--show-toplevel"], {
                encoding: "utf8",
            }).trim(),
        ).toBe(root);
        writeFileSync(join(root, "extra.txt"), "Disposable edit\n");
        writeFileSync(join(root, "contents/md/start.md"), "Changed\n");
        createDevWorkspace(root, testPageUrl);
        expect(readFileSync(join(root, "contents/md/start.md"), "utf8")).toBe(before);
        expect(existsSync(join(root, "extra.txt"))).toBe(false);
        expect(readFileSync(join(parent, "keep.txt"), "utf8")).toBe("Keep this\n");
    } finally {
        rmSync(parent, { recursive: true, force: true });
        rmSync(localReport, { recursive: true, force: true });
    }
}, 60_000);

it("ships a working JSON formatter and linter for the editing playground", () => {
    const script = new URL("fixtures/dev-workspace/.dooc/editor-tools/json.mjs", import.meta.url);
    const run = (mode: string, input: string) =>
        spawnSync(process.execPath, [script.pathname, mode], { input, encoding: "utf8" });
    const formatted = run("format", '{"debug":false,"items":[1,2]}');
    expect(formatted.status).toBe(0);
    expect(formatted.stdout).toBe(`${JSON.stringify({ debug: false, items: [1, 2] }, null, 2)}\n`);
    expect(JSON.parse(run("lint", '{"debug":false}').stdout)).toEqual([]);
    expect(JSON.parse(run("lint", '{"debug":true}').stdout)[0].severity).toBe("warning");
    const invalid = run("lint", "{");
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout)[0].severity).toBe("error");
    expect(run("format", "{").status).toBe(1);
});
