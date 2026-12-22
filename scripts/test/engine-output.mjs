// A fresh process owns the compiler caches, loaded engine and host for each replay.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    decodeApplicationArchive,
    encodeApplicationArchive,
} from "../../dist/engine/compiler/application-archive.js";
import { checkSite } from "../../dist/engine/compiler/check.js";
import { checkProse, markdownProse } from "../../dist/engine/compiler/check-prose.js";
import { createCompiler } from "../../dist/engine/compiler/compile.js";
import { collectRefs, parseDoc, parsePage } from "../../dist/engine/compiler/dialect.js";
import { exportEntries } from "../../dist/engine/compiler/export.js";
import { filesSnapshot } from "../../dist/engine/compiler/files.js";
import { toBlocks } from "../../dist/engine/compiler/from-mdast.js";
import { withIgnoredFilesCache } from "../../dist/engine/compiler/ignored-files.js";
import { resourceIndex } from "../../dist/engine/compiler/resource-index.js";
import { zip } from "../../dist/engine/compiler/zip.js";
import { observeEngine, operations } from "../../dist/engine/core/compute.js";
import { blocksHtml } from "../../dist/engine/core/html.js";
import { createMcpOperations } from "../../dist/frontend/mcp-operations.js";
import { searchIndex, searchSections } from "../../dist/frontend/search.js";
import { cases, checkPage, extensionCases, outlineCases, verifyArchive } from "./engine-cases.mjs";

const [temp, target] = process.argv.slice(2);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const snapshot = {};
function capture(name, value) {
    snapshot[name] = JSON.parse(
        JSON.stringify(value, (_key, item) =>
            item instanceof Map ? [...item] : item instanceof Set ? [...item] : item,
        ),
    );
}

const observed = new Set();
const calls = [];
observeEngine((event) => {
    assert.equal(event.target, process.env.DOOC_ENGINE);
    observed.add(event.operation);
    if (calls.length < 6) calls.push(event.operation);
});
withIgnoredFilesCache(() => {
    const raw = Array.from({ length: 130 }, (_, i) =>
        [
            "~~~callouth A note",
            `- Parent ${i}\n  - [Nested](page.md)`,
            "~~~",
            "",
            "~~~termth",
            `name: Term ${i}\ndefinition: Meaning ${i}`,
            "~~~",
        ].join("\r\n"),
    ).join("\r\n\r\n");
    const page = parsePage(raw);
    const blocks = toBlocks(page.root, raw);
    assert.deepEqual(page.errors, []);
    assert.equal(blocks.blocks.length, 260);
    assert.deepEqual(calls, ["markdown", "markdown", "markdown", "records", "records"]);
    capture("batched-fences", { blocks, terms: page.terms });
});
cases(capture);
outlineCases(temp, capture);
await extensionCases(capture);
for (const folder of ["handbook", "project", "edge"]) {
    const root = join(temp, folder);
    const compiler = createCompiler(root);
    const site = compiler.compile();
    if (folder !== "edge") assert.deepEqual(site.errors, []);
    else assert.ok(site.errors.length);
    const files = filesSnapshot(root).files.map(({ path }) => path);
    for (const file of files.filter((path) => path.endsWith(".md"))) {
        const raw = readFileSync(join(root, file), "utf8");
        const doc = parseDoc(raw);
        checkPage(doc, file);
        const prose = markdownProse(doc.root);
        const blocks = toBlocks(doc.root, raw);
        capture(`${folder}/${file}`, {
            doc,
            blocks,
            prose,
            refs: collectRefs(doc.root),
            warnings: checkProse(prose, "eng"),
            html: blocksHtml(blocks.blocks),
        });
    }
    capture(`${folder}/compile`, site);
    const index = searchIndex(
        {
            entries: site.docs.map((doc) => ({ ...doc, frontmatter: doc })),
            ctx: { terms: site.terms, figures: new Map(site.figures.map((f) => [f.name, f])) },
        },
        files,
    );
    capture(`${folder}/search`, {
        index,
        results: ["workspace", "日本語", "ＡＰＩ", "html", "not-in-the-index", "Guide"].map(
            (query) => searchSections(index, query, index[0]?.path),
        ),
    });
    const mcp = createMcpOperations(root);
    capture(`${folder}/mcp`, {
        documents: mcp.list_docs({}),
        matches: ["workspace", "日本語", "Guide"].map((query) => mcp.search_docs({ query })),
        files: mcp.list_files({}).files,
        resources: mcp.list_resources({}),
        missing: mcp.read_doc({ id: "nonexistent-page-id" }),
    });
    capture(`${folder}/index`, resourceIndex(root, files));
    capture(`${folder}/check`, checkSite(root));
    const page = site.docs.find((doc) => doc.file.endsWith(".md") && site.sources.has(doc.file));
    assert.ok(page);
    const draft = { id: page.id, raw: `${site.sources.get(page.file).raw}\n# Edited 🚀 日本語\n` };
    capture(`${folder}/draft`, compiler.compile(new Set([page.id]), draft));
    capture(`${folder}/reopen`, compiler.compile());
    if (folder === "edge") continue;
    const entries = exportEntries(root);
    const archive = zip(entries);
    verifyArchive(entries, archive);
    const htmlBytes = encodeApplicationArchive(archive);
    assert.ok(!htmlBytes.includes("<"));
    assert.ok(archive.equals(decodeApplicationArchive(htmlBytes)));
    const inventory = entries.map(({ name, data }) => {
        return [name, digest(data)];
    });
    capture(`${folder}/export`, inventory);
}
assert.deepEqual(observed, new Set(operations));
writeFileSync(target, JSON.stringify(snapshot));
