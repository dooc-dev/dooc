import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readManifest } from "../../dist/engine/compiler/manifest.js";
import { subformatDirectory } from "../../dist/engine/compiler/subformats.js";
import { handbookSources } from "../../dist/server/handbook-sources.js";
import { sourceFiles } from "../dev-workspace.ts";

// Build the same two source trees regardless of previous measurements and ignored reports.
export function fixtures(temp) {
    const root = process.cwd();
    const manifest = readManifest(root);
    const excluded = ["performance", "speed", "migration"].map((ext) =>
        subformatDirectory(manifest, ext),
    );
    const hash = createHash("sha256");
    const sample = "sample/dooc-sample-project";
    for (const file of sourceFiles(root, [...handbookSources, sample]).sort()) {
        if (excluded.some((folder) => file.startsWith(`${folder}/`))) continue;
        assert.ok(lstatSync(file).isFile(), `Expected a regular input file: ${file}`);
        const target = file.startsWith(`${sample}/`)
            ? join(temp, "project", file.slice(sample.length + 1))
            : join(temp, "handbook", file);
        const data = readFileSync(file);
        hash.update(`${file}\0${data.length}\0`).update(data);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data);
    }
    return hash.digest("hex");
}
