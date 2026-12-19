import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { type SubformatCollection, subformatChange } from "../../engine/src/core/subformats.js";
import {
    changedTrackedFiles,
    gitBaseText,
    gitFileChanges,
    readSubformatChanges,
} from "./git-diff.js";

it("reads HEAD from a nested docs folder, keeping staged changes and new files distinct", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-git-diff-"));
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    try {
        mkdirSync(join(root, "docs"));
        const docs = join(root, "docs");
        expect(await gitBaseText(docs, "a.md")).toBeNull();
        expect((await gitFileChanges(docs)).size).toBe(0);
        expect(await changedTrackedFiles(docs)).toEqual(new Set());
        git("init");
        expect(await changedTrackedFiles(docs)).toEqual(new Set());
        expect(await gitBaseText(docs, "a.md")).toBe("");
        writeFileSync(join(docs, "a.md"), "Before\n");
        git("add", ".");
        git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "base");
        writeFileSync(join(docs, "a.md"), "After\n");
        git("add", ".");
        expect(await gitBaseText(docs, "a.md")).toBe("Before\n");
        writeFileSync(join(docs, "new.issue"), "title: New\n");
        writeFileSync(join(docs, "staged.issue"), "title: Staged\n");
        git("add", "docs/staged.issue");
        expect(await changedTrackedFiles(docs)).toEqual(new Set(["a.md"]));
        writeFileSync(join(root, "outside.issue"), "title: Outside\n");
        expect(Object.fromEntries(await gitFileChanges(docs))).toEqual({
            "a.md": "modified",
            "new.issue": "added",
            "staged.issue": "added",
        });
        expect(await gitBaseText(docs, "new.md")).toBe("");
        expect(await gitBaseText(docs, "../outside.md")).toBeNull();
        // With a tree revision the status is reused until the files, the index or HEAD change.
        const status = await gitFileChanges(docs, "r1");
        expect(await gitFileChanges(docs, "r1")).toBe(status);
        expect(await gitFileChanges(docs, "r2")).not.toBe(status);
        git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "update");
        expect(await gitBaseText(docs, "a.md")).toBe("After\n");
        expect((await gitFileChanges(docs, "r2")).has("a.md")).toBe(false);
        expect(Object.fromEntries(await gitFileChanges(docs))).toEqual({ "new.issue": "added" });
        writeFileSync(join(docs, "map[1].png"), Buffer.from([0, 255]));
        git("add", "docs/map[1].png");
        git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "map");
        writeFileSync(join(docs, "map[1].png"), Buffer.from([255, 0, 1]));
        writeFileSync(join(docs, "a.md"), "Staged only");
        git("add", "docs/a.md");
        writeFileSync(join(docs, "a.md"), "After\n");
        expect(await changedTrackedFiles(docs)).toEqual(new Set(["map[1].png"]));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

it("colors subformats by definition, schema and record changes until they are committed", async () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-subformat-git-"));
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    const issue: SubformatCollection = {
        ext: "issue",
        format: "json",
        schema: "schema.json",
        fields: [],
        records: [{ file: "a.issue", content: "{}", data: {} }],
    };
    const note: SubformatCollection = { ...issue, ext: "note", records: [] };
    const saveManifest = (configs: SubformatCollection[]) =>
        writeFileSync(
            join(root, "dooc.yaml"),
            `docs: []\nsubformats: ${JSON.stringify(configs.map(({ ext, format, schema, layouts }) => ({ ext, format, schema, layouts })))}\n`,
        );
    try {
        (await readSubformatChanges(root))([issue]);
        expect(issue.baseLayouts).toBeUndefined();
        git("init");
        saveManifest([issue]);
        writeFileSync(join(root, "schema.json"), "{}");
        writeFileSync(join(root, "a.issue"), "{}");
        const commit = () => {
            git("add", ".");
            git(
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "commit",
                "-m",
                "snapshot",
            );
        };
        commit();
        saveManifest([issue, note]);
        writeFileSync(join(root, "new.issue"), "{}");
        issue.records.push({ file: "new.issue", content: "{}", data: {} });
        (await readSubformatChanges(root))([issue, note]);
        expect(subformatChange(issue)).toBe("added");
        expect(note.change).toBe("added");
        expect(note.baseLayouts).toEqual({});
        writeFileSync(join(root, "a.issue"), '{"title":"Changed"}');
        (await readSubformatChanges(root))([issue, note]);
        expect(subformatChange(issue)).toBe("modified");
        writeFileSync(join(root, "schema.json"), '{"type":"object"}');
        (await readSubformatChanges(root))([issue, note]);
        expect(issue.change).toBe("modified");
        commit();
        (await readSubformatChanges(root))([issue, note]);
        expect(subformatChange(issue)).toBeUndefined();
        expect(note.change).toBeUndefined();
        issue.layouts = { card_title: "subject" };
        (await readSubformatChanges(root))([issue]);
        expect(issue.change).toBe("modified");
        expect(issue.baseLayouts).toEqual({});
        saveManifest([issue, note]);
        git("add", ".");
        (await readSubformatChanges(root))([issue]);
        expect(issue.baseLayouts).toEqual({});
        commit();
        (await readSubformatChanges(root))([issue]);
        expect(issue.baseLayouts).toEqual({ card_title: "subject" });
        expect(issue.change).toBeUndefined();
        issue.layouts = { card_title: "title" };
        (await readSubformatChanges(root))([issue]);
        expect(issue.baseLayouts).toEqual({ card_title: "subject" });
        expect(issue.change).toBe("modified");
        delete issue.layouts;
        issue.format = "yaml";
        (await readSubformatChanges(root))([issue]);
        expect(issue.change).toBe("modified");
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
