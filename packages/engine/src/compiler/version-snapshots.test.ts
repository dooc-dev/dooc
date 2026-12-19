import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { manifestFile, projectRoot, readManifest } from "./manifest.js";
import { createVersionSnapshots } from "./version-snapshots.js";

const extract = async (revision: string, folder: string) => {
    mkdirSync(folder, { recursive: true });
    const file = join(folder, "guide.dooc.yaml");
    writeFileSync(file, `document: { title: ${revision}, url: guide.md }\n`);
    return projectRoot(file);
};

it("releases scan state while keeping an open version independent until close", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dooc-snapshots-"));
    const snapshots = createVersionSnapshots(() => dir, extract);
    try {
        const opened = await snapshots.openCommit("first");
        const scratch = await snapshots.scan("first", async (path) => {
            expect(readManifest(path).errors).toEqual([]);
            expect(manifestFile(path)).toBe("guide.dooc.yaml");
            return path;
        });
        if (!scratch) throw new Error("Expected a scanned version");
        expect(existsSync(scratch)).toBe(false);
        expect(manifestFile(scratch)).toBe("dooc.yaml");
        expect(manifestFile(opened)).toBe("guide.dooc.yaml");
        expect(await snapshots.openCommit("first")).toBe(opened);
        snapshots.close();
        expect(manifestFile(opened)).toBe("dooc.yaml");
        expect(existsSync(dir)).toBe(false);
    } finally {
        snapshots.close();
    }
});

it("disposes of late extractions after a catalog is closed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dooc-snapshots-"));
    const read = vi.fn(async (revision: string, path: string) => {
        await Promise.resolve();
        return extract(revision, path);
    });
    const snapshots = createVersionSnapshots(() => dir, read);
    const first = snapshots.openCommit("first");
    const same = snapshots.openCommit("first");
    snapshots.close();
    await Promise.all([first, same].map((task) => expect(task).rejects.toThrow("closed")));
    await expect(snapshots.openCommit("second")).rejects.toThrow("closed");
    expect(read).toHaveBeenCalledOnce();
    expect(existsSync(dir)).toBe(false);
});
