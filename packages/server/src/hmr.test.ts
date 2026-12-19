import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { classifyChange, watchProject } from "./hmr.js";

const assets = vi.hoisted(() => ({ prebuilt: false }));
vi.mock("./assets.js", () => assets);
vi.mock("node:fs", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs")>();
    return { ...actual, watch: vi.fn(actual.watch) };
});

describe("classifyChange", () => {
    it("content bodies / manifest and figures count as content", () => {
        expect(classifyChange("content/setup.md")).toBe("content");
        expect(classifyChange("dooc.yaml")).toBe("content");
        expect(classifyChange("team.dooc.yaml")).toBe("content");
        expect(classifyChange("locales/eng/content/setup.md")).toBe("content");
        expect(classifyChange("figures/shot.png")).toBe("content");
        expect(classifyChange("figures/system-overview.svg")).toBe("content");
        expect(classifyChange("figures/anim.html")).toBe("content");
    });

    it("the edit client bundle (edit-client.ts) and *.tsx (schema graph bundle sources) count as client (re-fetching the bundle needs a reload)", () => {
        expect(classifyChange("packages/frontend/src/edit-client.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/nav-focus.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/nav-update.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/language-picker.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/edit-schema-completion.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/edit-git-diff.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/preview-update.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/plugin-resize.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/code-worker.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/subformats-ui.ts")).toBe("client");
        expect(classifyChange("packages/frontend/src/schema-graph-global.tsx")).toBe("client");
        expect(classifyChange("packages/frontend/src/schema-graph-flow.tsx")).toBe("client");
        expect(classifyChange("packages/frontend/src/schema-graph-mount.tsx")).toBe("client");
    });

    it("ignores server sources (picked up by tsx watch restarting) and out-of-scope files", () => {
        // src/*.ts is imported = tsx watch restarts → the client picks it up via the bootId diff.
        expect(classifyChange("packages/server/src/serve.ts")).toBeUndefined();
        expect(classifyChange("packages/engine/src/core/html.ts")).toBeUndefined();
        expect(classifyChange("packages/engine/src/core/schema-graph.ts")).toBeUndefined();
        // Editor temp files / generated output.
        expect(classifyChange("content/guide/setup.md.swp")).toBeUndefined();
        expect(classifyChange("dist/index.js")).toBeUndefined();
    });

    it("resolves Windows separators too", () => {
        expect(classifyChange("content\\guide\\setup.md")).toBe("content");
    });
});

describe("watchProject", () => {
    it("can ignore application TypeScript while still refreshing the handbook", async () => {
        const root = mkdtempSync(join(tmpdir(), "dooc-watch-handbook-"));
        const seen: string[] = [];
        mkdirSync(join(root, "packages/frontend/src"), { recursive: true });
        mkdirSync(join(root, "dooc-docs/contents/ts"), { recursive: true });
        vi.stubEnv("DOOC_WATCH_SOURCE", "0");
        const project = watchProject(root, "", (_kind, files) => seen.push(...files), 10);
        try {
            writeFileSync(join(root, "packages/frontend/src/editor.ts"), "export {};");
            writeFileSync(join(root, "packages/frontend/src/view.tsx"), "export {};");
            writeFileSync(join(root, "dooc-docs/contents/ts/preview.ts"), "export {};");
            writeFileSync(join(root, "guide.md"), "# Guide");
            writeFileSync(join(root, "dooc.yaml"), "document: { url: guide.md }");
            await expect
                .poll(() => seen.sort())
                .toEqual(["dooc-docs/contents/ts/preview.ts", "dooc.yaml", "guide.md"]);
        } finally {
            project.close();
            vi.unstubAllEnvs();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("keeps watching after a staging directory disappears without hiding other errors", async () => {
        const root = mkdtempSync(join(tmpdir(), "dooc-watch-staging-"));
        mkdirSync(join(root, "content"));
        const seen: string[] = [];
        const project = watchProject(root, root, (_kind, files) => seen.push(...files), 10);
        const watcher = vi.mocked(fs.watch).mock.results.at(-1)?.value as fs.FSWatcher;
        try {
            expect(() =>
                watcher.emit(
                    "error",
                    Object.assign(new Error("Removed directory"), { code: "ENOENT" }),
                ),
            ).not.toThrow();
            writeFileSync(join(root, "content/guide.md"), "Still watching\n");
            await expect.poll(() => seen, { timeout: 2000 }).toContain("content/guide.md");
            expect(() =>
                watcher.emit(
                    "error",
                    Object.assign(new Error("Permission denied"), { code: "EACCES" }),
                ),
            ).toThrow("Permission denied");
        } finally {
            project.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("refreshes the workspace when a branch changes outside the document root", async () => {
        const root = mkdtempSync(join(tmpdir(), "dooc-hmr-branch-"));
        const docs = join(root, "docs");
        mkdirSync(docs);
        mkdirSync(join(root, ".git"));
        const head = join(root, ".git/HEAD");
        writeFileSync(head, "ref: refs/heads/main\n");
        const seen: string[] = [];
        const watcher = watchProject(docs, docs, (_kind, files) => seen.push(...files), 10);
        const changed = async (change: () => void, expected = ".git/HEAD") => {
            seen.length = 0;
            change();
            await expect.poll(() => seen, { timeout: 2000 }).toContain(expected);
        };
        try {
            writeFileSync(`${head}.lock`, "ref: refs/heads/docs/update\n");
            await changed(() => renameSync(`${head}.lock`, head));
            const refs = join(root, ".git/refs");
            await changed(() => {
                mkdirSync(join(refs, "heads"), { recursive: true });
                writeFileSync(join(refs, "heads/main"), `${"a".repeat(40)}\n`);
            });
            await changed(() => renameSync(refs, `${refs}.old`));
            await changed(() => renameSync(`${refs}.old`, refs));
            await changed(() => writeFileSync(join(refs, "heads/main"), `${"b".repeat(40)}\n`));
            const info = join(root, ".git/info");
            await changed(() => {
                mkdirSync(info);
                writeFileSync(join(info, "exclude"), "drafts/\n");
            }, ".git/info/exclude");
            await changed(() => renameSync(info, `${info}.old`), ".git/info/exclude");
            const git = join(root, ".git");
            await changed(() => renameSync(git, `${git}.old`));
            await changed(() => renameSync(`${git}.old`, git));
            await changed(() => writeFileSync(head, "ref: refs/heads/main\n"));
        } finally {
            watcher.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("starts watching a repository initialized after the workspace opened", async () => {
        const root = mkdtempSync(join(tmpdir(), "dooc-hmr-init-"));
        const git = join(root, ".git");
        const seen: string[] = [];
        const project = watchProject(root, "", (_kind, files) => seen.push(...files), 10);
        try {
            // Git can create the directory before writing HEAD.
            mkdirSync(git);
            await expect.poll(() => seen).toContain(".git/HEAD");
            seen.length = 0;
            writeFileSync(join(git, "HEAD"), "ref: refs/heads/main\n");
            await expect.poll(() => seen).toContain(".git/HEAD");
            seen.length = 0;
            writeFileSync(join(git, "index"), "tracked");
            await expect.poll(() => seen).toContain(".git/index");
            seen.length = 0;
            renameSync(git, join(root, ".previous"));
            await expect.poll(() => seen).toContain(".git/HEAD");
            seen.length = 0;
            mkdirSync(join(root, ".next/refs/heads"), { recursive: true });
            writeFileSync(join(root, ".next/HEAD"), "ref: refs/heads/topic\n");
            writeFileSync(git, "gitdir: .next\n");
            await expect.poll(() => seen).toContain(".git/HEAD");
            seen.length = 0;
            writeFileSync(join(root, ".previous/index"), "detached");
            writeFileSync(join(root, ".next/refs/heads/topic"), `${"a".repeat(40)}\n`);
            await expect.poll(() => seen).toEqual([".git/HEAD"]);
        } finally {
            project.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("limits linked worktree watches to relevant Git directories and closes them", async () => {
        const root = fs.realpathSync(mkdtempSync(join(tmpdir(), "dooc-hmr-worktree-")));
        const docs = join(root, "docs");
        const common = join(root, "store");
        const local = join(common, "worktrees/docs");
        mkdirSync(docs);
        for (const dir of [
            "objects/00",
            "dooc-worktrees/other/node_modules",
            "refs/heads/topic",
            "info/packs",
            "reftable",
            "worktrees/docs",
        ])
            mkdirSync(join(common, dir), { recursive: true });
        fs.symlinkSync(join(common, "objects"), join(common, "refs/linked"), "junction");
        writeFileSync(join(docs, ".git"), "gitdir: ../store/worktrees/docs\n");
        writeFileSync(join(local, "HEAD"), "ref: refs/heads/topic/docs\n");
        writeFileSync(join(local, "commondir"), "../..\n");
        const seen: string[] = [];
        const watch = vi.mocked(fs.watch);
        watch.mockClear();
        const project = watchProject(docs, "", (_kind, files) => seen.push(...files), 10);
        try {
            expect(watch.mock.calls.map(([path]) => path).sort()).toEqual(
                [
                    docs,
                    local,
                    common,
                    ...["refs", "refs/heads", "refs/heads/topic", "info", "reftable"].map((path) =>
                        join(common, path),
                    ),
                ].sort(),
            );
            for (const [path, expected] of [
                [join(local, "index"), ".git/index"],
                [join(common, "config"), ".git/config"],
                [join(common, "info/exclude"), ".git/info/exclude"],
                [join(common, "refs/heads/topic/docs"), ".git/HEAD"],
                [join(common, "packed-refs"), ".git/HEAD"],
                [join(common, "reftable/tables.list"), ".git/HEAD"],
            ] as const) {
                seen.length = 0;
                writeFileSync(path, "changed\n");
                await expect.poll(() => seen).toContain(expected);
            }
            const closed = vi.fn();
            for (const { value } of watch.mock.results) value.once("close", closed);
            project.close();
            await expect.poll(() => closed.mock.calls.length).toBe(watch.mock.calls.length);
        } finally {
            project.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("batches each changed path once in first-seen order", async () => {
        const root = mkdtempSync(join(tmpdir(), "dooc-hmr-batch-"));
        const seen: string[][] = [];
        const project = watchProject(root, "", (_kind, files) => seen.push(files), 10);
        try {
            const watcher = vi.mocked(fs.watch).mock.results.at(-1)?.value as fs.FSWatcher;
            const paths = Array.from({ length: 500 }, (_, index) => `guide-${index}.md`);
            for (const path of [...paths, ...paths]) watcher.emit("change", "change", path);
            await expect.poll(() => seen).toEqual([paths]);
        } finally {
            project.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it.each([
        true,
        false,
    ])("watches application sources only in development (prebuilt=%s)", (prebuilt) => {
        const root = mkdtempSync(join(tmpdir(), "dooc-watch-mode-"));
        const docs = join(root, "docs");
        mkdirSync(docs);
        mkdirSync(join(root, "packages"));
        assets.prebuilt = prebuilt;
        const watch = vi.mocked(fs.watch);
        watch.mockClear();
        const watcher = watchProject(docs, root, () => {});
        try {
            const paths = watch.mock.calls.map(([path]) => path);
            expect(paths).toContain(docs);
            expect(paths.includes(join(root, "packages"))).toBe(!prebuilt);
        } finally {
            watcher.close();
            assets.prebuilt = false;
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("watches new code directories without subscribing to dependencies", async () => {
        const root = mkdtempSync(join(tmpdir(), "docs-code-hmr-"));
        const modules = join(root, "files/app/node_modules");
        mkdirSync(join(modules, "pkg"), { recursive: true });
        const seen: string[] = [];
        const watched = () => vi.mocked(fs.watch).mock.calls.map(([path]) => path);
        const watcher = watchProject(root, "", (_kind, files) => seen.push(...files), 10);
        try {
            expect(watched()).not.toContain(modules);
            writeFileSync(join(modules, "pkg/index.js"), "dependency");
            const src = join(root, "files/app/src");
            mkdirSync(src);
            await expect.poll(watched).toContain(src);
            writeFileSync(join(src, "index.ts"), "export const n = 1;");
            await expect.poll(() => seen).toContain("files/app/src/index.ts");
            expect(seen.some((file) => file.includes("node_modules"))).toBe(false);
        } finally {
            watcher.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("watches referenced files through edits, atomic replacement, deletion and creation", async () => {
        const root = mkdtempSync(join(tmpdir(), "docs-hmr-files-"));
        // Keep recursive directory events from satisfying the polling assertions.
        mkdirSync(join(root, "src"));
        const path = join(root, "src/hello.rs");
        const seen: string[] = [];
        const watcher = watchProject(root, root, (_kind, files) => seen.push(...files), 10);
        watcher.watchTextfiles(["src/hello.rs", "../outside", "https://example.com/x"]);
        const changed = async (change: () => void) => {
            seen.length = 0;
            change();
            await expect.poll(() => seen, { timeout: 2000 }).toContain("src/hello.rs");
        };
        try {
            // The initial missing-file notification confirms the stat watcher is ready.
            await expect.poll(() => seen, { timeout: 2000 }).toContain("src/hello.rs");
            await changed(() => writeFileSync(path, "old"));
            await changed(() => writeFileSync(path, "edited"));
            await changed(() => {
                writeFileSync(`${path}.tmp`, "replaced");
                renameSync(`${path}.tmp`, path);
            });
            await changed(() => rmSync(path));
            await changed(() => writeFileSync(path, "created"));
        } finally {
            watcher.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("refreshes Files when the configured ignore path or its contents change", async () => {
        const root = mkdtempSync(join(tmpdir(), "docs-custom-ignore-hmr-"));
        const configure = (file: string) =>
            writeFileSync(
                join(root, "dooc.yaml"),
                `system: { gitignore: ${file} }\ndocument: {}\n`,
            );
        configure(".doocignore");
        mkdirSync(join(root, "src/rules"), { recursive: true });
        const seen: string[] = [];
        const watcher = watchProject(root, "", (_kind, files) => seen.push(...files), 20);
        try {
            writeFileSync(join(root, ".doocignore"), "private/\n");
            await expect.poll(() => seen).toContain(".doocignore");
            configure("src/rules/.teamignore");
            await expect.poll(() => seen).toContain("dooc.yaml");
            seen.length = 0;
            writeFileSync(join(root, ".doocignore"), "unused/\n");
            writeFileSync(join(root, "src/rules/.teamignore"), "drafts/\n");
            await expect.poll(() => seen).toEqual(["src/rules/.teamignore"]);
            seen.length = 0;
            renameSync(join(root, "src/rules"), join(root, "src/old"));
            await expect.poll(() => seen).toContain("src/rules/.teamignore");
            seen.length = 0;
            renameSync(join(root, "src/old"), join(root, "src/rules"));
            await expect.poll(() => seen).toContain("src/rules/.teamignore");
        } finally {
            watcher.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("refreshes Files when a parent repository's ignore rules change", async () => {
        const root = mkdtempSync(join(tmpdir(), "docs-ignore-hmr-"));
        mkdirSync(join(root, ".git"));
        mkdirSync(join(root, "docs"));
        writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
        writeFileSync(join(root, ".gitignore"), "");
        const seen: string[] = [];
        const watcher = watchProject(
            join(root, "docs"),
            root,
            (_kind, files) => seen.push(...files),
            20,
        );
        try {
            const ignore = join(root, ".gitignore");
            const changed = async (change: () => void) => {
                seen.length = 0;
                change();
                await expect.poll(() => seen, { timeout: 2000 }).toContain(".gitignore");
            };
            await changed(() => writeFileSync(ignore, "docs/private.txt\n"));
            await changed(() => {
                writeFileSync(`${ignore}.tmp`, "docs/hidden.txt\n");
                renameSync(`${ignore}.tmp`, ignore);
            });
            await changed(() => rmSync(ignore));
            await changed(() => writeFileSync(ignore, "docs/private.txt\n"));
        } finally {
            watcher.close();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("notifies batched per kind (out-of-scope files are not notified)", async () => {
        const root = mkdtempSync(join(tmpdir(), "docs-hmr-"));
        for (const dir of ["content/dev", "figures", "src"]) {
            mkdirSync(join(root, dir), { recursive: true });
        }
        const seen: { kind: string; files: string[] }[] = [];
        const stop = watchProject(root, root, (kind, files) => seen.push({ kind, files }), 20);
        try {
            writeFileSync(join(root, "content/dev/10-a.md"), "");
            writeFileSync(join(root, "figures/x.svg"), "<svg/>");
            writeFileSync(join(root, ".gitignore"), "cache/\n");
            writeFileSync(join(root, "figures/.gitignore"), "generated.svg\n");
            writeFileSync(join(root, "src/serve.ts"), "// ignored");
            writeFileSync(join(root, "manifest.tmp"), "- a\n");
            renameSync(join(root, "manifest.tmp"), join(root, "dooc.yaml"));
            writeFileSync(join(root, "manifest.tmp"), "docs: []\n");
            renameSync(join(root, "manifest.tmp"), join(root, "team.dooc.yaml"));
            await new Promise((r) => setTimeout(r, 400));
            const content = seen.filter((e) => e.kind === "content").flatMap((e) => e.files);
            expect(new Set(content)).toEqual(
                new Set([
                    "content/dev/10-a.md",
                    "figures/x.svg",
                    "dooc.yaml",
                    "team.dooc.yaml",
                    ".gitignore",
                    "figures/.gitignore",
                ]),
            );
            expect(seen.some((e) => e.files.some((f) => f.endsWith("serve.ts")))).toBe(false);
        } finally {
            stop.close();
            rmSync(root, { recursive: true, force: true });
        }
    });
});
