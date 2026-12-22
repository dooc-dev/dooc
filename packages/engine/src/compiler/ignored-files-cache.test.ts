import { execFileSync } from "node:child_process";
import {
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    symlinkSync,
    utimesSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { checkSite } from "./check.js";
import { createCompiler } from "./compile.js";
import { markdownResources, markdownTree, parseDoc, parsePage } from "./dialect.js";
import { exportEntries } from "./export.js";
import { filesSnapshot, projectFiles } from "./files.js";
import * as host from "./host.js";
import { ignoredFiles, withIgnoredFilesCache } from "./ignored-files.js";
import { resourceIndex } from "./resource-index.js";

it("reads file metadata once per snapshot and refreshes the revision on the next read", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-inventory-"));
    const file = join(realpathSync(root), "sample.txt");
    const stat = vi.spyOn(host, "statSync");
    try {
        writeFileSync(join(root, "dooc.yaml"), "document: { url: guide.md }\n");
        writeFileSync(join(root, "guide.md"), "Guide");
        writeFileSync(file, "hello");
        const calls = () => stat.mock.calls.filter(([name]) => name === file);
        const first = withIgnoredFilesCache(() => {
            const listed = projectFiles(root);
            listed.pop();
            const snapshot = filesSnapshot(root);
            expect(snapshot.files).toEqual([
                { path: "guide.md", size: 5, extension: "md" },
                { path: "sample.txt", size: 5, extension: "txt" },
            ]);
            expect(snapshot).toEqual(filesSnapshot(root));
            return snapshot;
        });
        expect(calls()).toHaveLength(1);

        const timestamp = new Date("2020-01-01T00:00:00Z");
        utimesSync(file, timestamp, timestamp);
        const next = filesSnapshot(root);
        expect(calls()).toHaveLength(2);
        expect(next.files).toEqual(first.files);
        expect(next.revision).not.toBe(first.revision);
        rmSync(file);
        expect(filesSnapshot(root).files.map(({ path }) => path)).toEqual(["guide.md"]);
    } finally {
        stat.mockRestore();
        rmSync(root, { recursive: true, force: true });
    }
});

it("shares exact Markdown sources only during the current read", () => {
    const original = parseDoc("[A](a.md)");
    withIgnoredFilesCache(() => {
        markdownTree(original);
        expect(parseDoc(original.source).root).toBe(original.root);
        expect(markdownResources(original.source)).toBe(original.root);
        expect(markdownTree("[A](b.md)")).not.toBe(original.root);
        expect(markdownTree("[A](nested/a.md)")).not.toBe(original.root);
    });
    expect(markdownTree(original.source)).not.toBe(original.root);
});

it("keeps compiler plans out of callers that need the complete syntax tree", () => {
    const raw = "# Hello\n\n- One\n- Two\n\n[Guide](guide.md)";
    withIgnoredFilesCache(() => {
        const page = parsePage(raw);
        expect(markdownResources(raw)).toBe(page.root);
        const parsed = parseDoc(raw);
        expect(parsed.root.children.map((node) => node.type)).toEqual([
            "heading",
            "list",
            "paragraph",
        ]);
        expect(parsePage(raw).root).toBe(parsed.root);
        expect(markdownResources(raw)).toBe(parsed.root);
    });
});

it("shares a resource projection only for identical text in the same synchronous read", () => {
    const raw = "[Book](guide.md)\n\n![Image](logo.png)";
    const scan = withIgnoredFilesCache(() => {
        const first = markdownResources(raw);
        expect(markdownResources(raw)).toBe(first);
        expect(markdownResources(`${raw} changed`)).not.toBe(first);
        const parsed = parseDoc(raw);
        expect(markdownResources(raw)).toBe(parsed.root);
        return first;
    });
    expect(markdownResources(raw)).not.toBe(scan);
});

it("batches listed Git paths and still checks tracked children, symlinks and changed rules", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-index-"));
    const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
    );
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env });
    const spawn = vi.spyOn(host, "spawnSync");
    const read = vi.spyOn(host, "readFileSync");
    try {
        mkdirSync(join(root, "nested"));
        writeFileSync(join(root, "dooc.yaml"), "document: { url: page0.md }\n");
        const paths = Array.from({ length: 20 }, (_, i) => `page${i}.md`);
        for (const name of paths) writeFileSync(join(root, name), "A guide.\n");
        writeFileSync(join(root, "nested/tracked.md"), "~~~text\nKEEP\n~~~\n");
        writeFileSync(join(root, "nested/secret.md"), "~~~text\nPRIVATE\n~~~\n");
        writeFileSync(join(root, "nested/.gitignore"), "*.md\n");
        symlinkSync("nested/secret.md", join(root, "alias.md"));
        git("init", "-q");
        git("add", "-f", "nested/tracked.md");
        paths.push("nested/tracked.md", "nested/secret.md", "alias.md");
        const first = resourceIndex(root, paths);
        expect(read.mock.calls.filter(([file]) => file === join(root, "page0.md"))).toHaveLength(1);
        expect(first.errors.join("\n")).toMatch(/nested\/secret\.md: .*ignored/);
        expect(first.errors.join("\n")).toMatch(/alias\.md: .*ignored/);
        const inline = (index: ReturnType<typeof resourceIndex>) =>
            index.codeblocks
                .filter((block) => block.inline !== false)
                .map((block) => block.content);
        expect(inline(first)).toEqual(["KEEP"]);
        expect(JSON.stringify(first)).not.toContain("PRIVATE");
        const calls = spawn.mock.calls.filter(([command]) => command === "git");
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.length).toBeLessThan(6);
        writeFileSync(join(root, "nested/.gitignore"), "");
        const second = resourceIndex(root, paths);
        expect(second.errors).toEqual([]);
        expect(inline(second)).toEqual(["KEEP", "PRIVATE", "PRIVATE"]);
    } finally {
        spawn.mockRestore();
        read.mockRestore();
        rmSync(root, { recursive: true, force: true });
    }
});

it("rechecks ignored dependencies between checks, incremental compiles and exports", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-ignore-reads-"));
    try {
        writeFileSync(join(root, "dooc.yaml"), "document: { url: guide.md }\n");
        writeFileSync(join(root, "guide.md"), "A local guide.\n");
        const compiler = createCompiler(root);
        const check = () => checkSite(root, { only: ["render"] }).summary.errors;
        const valid = () => {
            expect(check()).toBe(0);
            expect(compiler.compile().errors).toEqual([]);
            expect(exportEntries(root).map(({ name }) => name)).toContain("guide.md");
        };
        valid();
        writeFileSync(join(root, ".gitignore"), "guide.md\n");
        expect(check()).toBeGreaterThan(0);
        expect(compiler.compile().errors.join(" ")).toContain("ignored");
        expect(() => exportEntries(root)).toThrow(/ignored/);
        writeFileSync(join(root, ".gitignore"), "");
        valid();
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

it("reuses only the current read and rechecks ignore changes after success or failure", () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-ignore-cache-"));
    try {
        mkdirSync(join(root, "nested"));
        writeFileSync(join(root, ".gitignore"), "secret\n");
        withIgnoredFilesCache(() => {
            expect(ignoredFiles(root, ["secret", "public"])).toEqual(new Set(["secret"]));
            writeFileSync(join(root, ".gitignore"), "public\n");
            expect(withIgnoredFilesCache(() => ignoredFiles(root, ["secret", "public"]))).toEqual(
                new Set(["secret"]),
            );
            expect(ignoredFiles(join(root, "nested"), ["secret", "public"])).toEqual(new Set());
        });
        expect(ignoredFiles(root, ["secret", "public"])).toEqual(new Set(["public"]));
        expect(() =>
            withIgnoredFilesCache(() => {
                ignoredFiles(root, ["public"]);
                throw new Error("read failed");
            }),
        ).toThrow("read failed");
        writeFileSync(join(root, ".gitignore"), "secret\n");
        expect(withIgnoredFilesCache(() => ignoredFiles(root, ["public"]))).toEqual(new Set());
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
