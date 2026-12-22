import { expect, it } from "vitest";
import { compareDocuments, type DiffFile, type DiffSnapshot, diffHash } from "./document-diff.js";

it("preserves unique renames across shared, equal and mode-only file snapshots", () => {
    const data = Buffer.from("# Handbook\n");
    const file = { data, hash: diffHash(data), mode: "100644" };
    const snapshot = (entries: [string, DiffFile][]): DiffSnapshot => ({
        manifest: { tree: [], errors: [] },
        contentHash: diffHash(JSON.stringify(entries)),
        files: new Map(entries),
    });
    const before = snapshot([
        ["shared.md", file],
        ["same.md", file],
        ["source.md", file],
        ["mode.md", file],
    ]);
    const after = snapshot([
        ["shared.md", file],
        ["same.md", { ...file }],
        ["asset.bin", file],
        ["mode.md", { ...file, mode: "100755" }],
    ]);
    const endpoint = (revision: string) => ({ selector: revision, revision });
    const report = compareDocuments("dooc.yaml", endpoint("a"), before, endpoint("b"), after);
    expect(report.changes).toMatchObject([
        {
            kind: "modified",
            fromPath: "mode.md",
            toPath: "mode.md",
            binary: false,
            afterMode: "100755",
        },
        { kind: "renamed", fromPath: "source.md", toPath: "asset.bin", binary: true },
    ]);
});
