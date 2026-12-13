import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkSite } from "./check.js";
import { createCompiler } from "./compile.js";
import { exportEntries } from "./export.js";
import { ignoredFiles, withIgnoredFilesCache } from "./ignored-files.js";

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
