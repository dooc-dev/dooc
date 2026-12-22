// Construct deterministic inputs once. Time public operations including the
// host boundary, and check the result outside the timed section.
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { zipSync } from "fflate";
import { parseContentSource } from "../../dist/engine/compiler/code-blocks.js";
import { parsePage } from "../../dist/engine/compiler/dialect.js";
import { compareDocuments, diffHash } from "../../dist/engine/compiler/document-diff.js";
import { rewriteFileLinks } from "../../dist/engine/compiler/files.js";
import { formatMarkdown } from "../../dist/engine/compiler/format.js";
import { toBlocks } from "../../dist/engine/compiler/from-mdast.js";
import { withIgnoredFilesCache } from "../../dist/engine/compiler/ignored-files.js";
import { rankProse } from "../../dist/engine/compiler/language-ranking.js";
import { readRecords } from "../../dist/engine/compiler/record-batch.js";
import { parseVersionSelection, selectVersions } from "../../dist/engine/core/document-version.js";
import { readExtensionZip } from "../../dist/engine/core/extension-package.js";
import { parseGraphSource, routeGraphEdges } from "../../dist/engine/core/graph.js";
import { blocksHtml } from "../../dist/engine/core/html.js";
import { parseMdast } from "../../dist/engine/core/markdown.js";
import {
    layoutSchemaGraph,
    parseSchemaSource,
    routeSchemaEdges,
} from "../../dist/engine/core/schema-graph.js";
import { filterSubformatRecords, sortSubformatRecords } from "../../dist/engine/core/subformats.js";
import { documentIssues } from "../../dist/frontend/page-issues.js";
import { searchIndex, searchSections } from "../../dist/frontend/search.js";

const range = (n, generate) => Array.from({ length: n }, (_, i) => generate(i));

export function engineWorkloads(selected) {
    const workloads = [];
    function add(id, prepare) {
        if (!selected.has(id)) return;
        const { run, check } = prepare();
        workloads.push(async (time) => check(await time(id, run)));
    }
    if (selected.has("search-index") || selected.has("search-query")) {
        const site = {
            entries: range(60, (i) => ({
                id: `doc-${i}`,
                file: `guide/doc-${i}.md`,
                frontmatter: { title: `Guide ${i}` },
                blocks: range(8, (j) => [
                    { type: "h", text: `設定 ${j}`, slug: `setup-${j}`, level: 2 },
                    { type: "p", text: `ＡＰＩ ${i} **token** [詳細](guide-${i}.md) 🚀` },
                    { type: "list", items: ["*Example*", "[](key.termth)"] },
                ]).flat(),
            })),
            ctx: { figures: new Map(), terms: [{ id: "key.termth", name: "鍵" }] },
        };
        add("search-index", () => ({
            run: () => searchIndex(site),
            check(sections) {
                assert.equal(sections.length, 600);
                assert.equal(sections.at(-1).text, "ＡＰＩ 59 token 詳細 🚀 Example 鍵");
            },
        }));
        add("search-query", () => {
            const index = searchIndex(site);
            const queries = ["ＡＰＩ token", "設定", "詳細 鍵", "doc-42.md", "absent"];
            return {
                run: () => queries.map((query) => searchSections(index, query, "/doc-1")),
                check(results) {
                    assert.deepEqual(
                        results.map((rows) => rows.length),
                        [67, 67, 67, 1, 0],
                    );
                    assert.equal(results[0][0].path, "/doc-1");
                },
            };
        });
    }
    add("issue-aggregation", () => {
        const files = range(500, (i) => ({
            line: i + 1,
            file: `figures/図-${i}.svg`,
            kind: "figure",
        }));
        const previews = Object.fromEntries(files.map(({ file }) => [file, ["Missing"]]));
        const entry = {
            body: "",
            errors: [
                ...files.map(({ file }) => `${file}: missing`),
                ...range(5000, (i) => `L${(i % 2500) + 1}: invalid`),
                "File preview failed",
                "Unknown section",
            ],
        };
        return {
            run: () => documentIssues(entry, previews, files),
            check(issues) {
                assert.equal(issues.length, 2502);
                assert.deepEqual(issues.slice(499, 501), [
                    { kind: "reference", line: 500 },
                    { kind: "validation", line: 501 },
                ]);
                assert.deepEqual(issues.slice(-3), [
                    { kind: "validation", line: 2500 },
                    { kind: "reference", line: 0 },
                    { kind: "validation", line: 0 },
                ]);
            },
        };
    });
    add("nested-fences", () => {
        const raw = range(80, (i) =>
            [
                `~~~callouth Note ${i}`,
                `Read [Guide ${i}](doc.md#part-${i}) and **compare**. 東京 🚀`,
                "",
                "1. Parent",
                "   - *Child*",
                "   - Next",
                "~~~",
                "",
                "~~~termth",
                `name: Term ${i}`,
                `definition: Meaning ${i}`,
                "~~~",
            ].join("\r\n"),
        ).join("\r\n\r\n");
        return {
            run: () =>
                withIgnoredFilesCache(() => {
                    const doc = parsePage(raw, undefined, "notes.md");
                    return {
                        ...toBlocks(doc.root, raw, undefined, "notes.md"),
                        errors: doc.errors,
                        terms: doc.terms,
                    };
                }),
            check({ blocks, errors, terms, lines }) {
                assert.deepEqual(errors, []);
                assert.equal(blocks.length, 160);
                assert.equal(lines[2], 14);
                assert.deepEqual(blocks[0].body[1], {
                    type: "list",
                    ordered: true,
                    items: [{ text: "Parent", children: ["*Child*", "Next"] }],
                });
                assert.equal(terms.at(-1).name, "Term 79");
                assert.equal(blocks.at(-1).entry.id, `notes.md#L${lines.at(-1)}`);
            },
        };
    });
    add("markdown-parse", () => {
        const table = [
            "| Code | Description |",
            "| --- | --- |",
            ...range(480, (i) => `| ${i} | [**日本語 🚀**](book-${i}.md) |`),
        ].join("\r\n");
        const text = [
            "---",
            "title: Pilot",
            "---",
            "# Example",
            table,
            "",
            "> 1. first",
            ">    * child",
            "",
            "~~~csv",
            "unclosed",
        ].join("\r\n");
        return {
            run: () => parseMdast(text),
            check(root) {
                assert.equal(root.position.end.offset, text.length);
                assert.deepEqual(
                    root.children.map((n) => n.type),
                    ["yaml", "heading", "table", "blockquote", "code"],
                );
                assert.equal(root.children[2].children.length, 481);
            },
        };
    });
    add("language-ranking", () => {
        const sentences = [
            "Short sentence.",
            "日本語の文章を確認します。",
            "У этого текста есть несколько предложений.",
            "A longer document with repeated words and punctuation. ".repeat(48),
            "資料と English words. This document mixes languages.",
            "أي لغة تستخدم في هذا الدليل؟",
        ];
        const inputs = range(300, (i) => ({ text: sentences[i % sentences.length], minimum: 10 }));
        return {
            run: () => rankProse(inputs),
            check(rows) {
                assert.equal(rows.length, inputs.length);
                assert.ok(rows.every((row) => row[0]?.[0] && Number.isFinite(row[0][1])));
            },
        };
    });
    add("table-parse", () => {
        const data = [",", "\t"].map((separator) =>
            range(5000, (i) =>
                [String(i), '"a,b"', '"日\n本"', '"say ""hello"""'].join(separator),
            ).join("\r\n"),
        );
        return {
            run: () =>
                data.map((text, i) => parseContentSource(i === 0 ? "csv" : "tsv", text, "table")),
            check(results) {
                for (const { blocks, errors } of results) {
                    assert.deepEqual(errors, []);
                    assert.equal(blocks[0].rows.length, 4999);
                    assert.deepEqual(blocks[0].rows.at(-1), [
                        "4999",
                        "a,b",
                        "日\n本",
                        'say "hello"',
                    ]);
                }
            },
        };
    });
    add("block-render", () => {
        const blocks = range(120, (i) => [
            { type: "h", slug: `section-${i}`, level: 2, text: `Page ${i}` },
            { type: "p", text: "A **bold** label and a [link](book.md) with <script>." },
            { type: "list", items: ["A *nested* item", { text: "more", children: ["日本語 🚀"] }] },
            { type: "table", headers: ["Name", "Type"], rows: [["A & B", "**Text**"]] },
        ]).flat();
        return {
            run: () => blocksHtml(blocks),
            check(html) {
                assert.equal(html.match(/<h2 /g).length, 120);
                assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
            },
        };
    });
    add("format-markdown", () => {
        const source = [
            "---",
            "id: sample",
            "---",
            "# Edited",
            "# Next",
            "",
            "<!-- keep -->",
            "",
            ...range(120, (i) => `*   **Item ${i}** [page](doc-${i}.md)`),
            "",
            "~~~csv",
            "a,b",
            "1,2",
            "~~~",
            "",
        ].join("\r\n");
        return {
            run: () => {
                const clean = formatMarkdown(source);
                return [clean, formatMarkdown(clean)];
            },
            check([first, second]) {
                assert.equal(first, second);
                assert.ok(first.includes("<!-- keep -->") && first.includes("~~~csv"));
            },
        };
    });
    add("extension-inspect", () => {
        const entries = {
            "package.json": Buffer.from(
                JSON.stringify({
                    name: "@dooc/example",
                    version: "1.0.0",
                    type: "module",
                    main: "index.js",
                    dooc: { fileViewer: true },
                }),
            ),
            "index.js": Buffer.from("export default {};"),
            ...Object.fromEntries(
                range(128, (i) => [
                    `assets/icon-${i}.svg`,
                    Buffer.from(`<svg><title>Icon ${i}</title></svg>`),
                ]),
            ),
            "assets/large.bin": Buffer.alloc(8 << 20, 97),
        };
        const archive = zipSync(entries);
        const inflate = async (bytes, size) =>
            inflateRawSync(bytes, { maxOutputLength: Math.max(1, size) });
        return {
            run: () => readExtensionZip(archive, inflate),
            check(pkg) {
                assert.equal(pkg.fileViewer, true);
                assert.equal(pkg.files.length, Object.keys(entries).length);
                assert.equal(pkg.files.at(-1).data.length, 8 << 20);
                assert.equal(pkg.files.at(-1).data.at(-1), 97);
            },
        };
    });
    add("document-diff", () => {
        const files = range(2400, (i) => {
            const data = Buffer.from(`# Page ${i}\n`);
            return [`page-${i}.md`, { data, mode: "100644", hash: diffHash(data) }];
        });
        const endpoint = (revision) => ({ selector: revision, revision });
        const before = { files: new Map(files), contentHash: diffHash("before") };
        const after = {
            files: new Map(
                files.map(([path, f], i) => [i % 4 === 0 ? `book/${path}` : path, f]).reverse(),
            ),
            contentHash: diffHash("after"),
        };
        const data = Buffer.from("# Edited\n");
        after.files.set("page-1.md", { data, mode: "100644", hash: diffHash(data) });
        return {
            run: () =>
                compareDocuments("dooc.yaml", endpoint("first"), before, endpoint("last"), after),
            check(report) {
                assert.equal(report.changes.length, 601);
                assert.equal(report.changes.filter((c) => c.kind === "renamed").length, 600);
                assert.equal(report.changes.filter((c) => c.hunks.length).length, 1);
            },
        };
    });
    add("structured-graphs", () => {
        const size = 320;
        const graph = range(size, (i) => `[T${i}]: Table ${i}\n[T${i}]->[T${(i + 1) % size}]`).join(
            "\n",
        );
        const schema = range(
            size,
            (i) =>
                `T${i}:\n  id: pk\n  name: string\n  next: fk(T${(i + 1) % size})\n  unique(name)`,
        ).join("\n");
        return {
            run: () => [parseGraphSource(graph), parseSchemaSource(schema)],
            check([links, tables]) {
                assert.deepEqual(links.errors, []);
                assert.deepEqual(tables.errors, []);
                assert.equal(links.model.nodes.length, size);
                assert.equal(links.model.edges.length, size);
                assert.equal(tables.model.tables.length, size);
                assert.equal(tables.model.edges.at(-1).to, "T0");
            },
        };
    });
    add("diagram-layout", () => {
        const diagrams = [12, 80, 240].map((count) => {
            const model = parseSchemaSource(
                range(count, (i) =>
                    [
                        ...(i % 8 === 0 ? [`### Group${i}`] : []),
                        `T${i}:`,
                        "  id: pk",
                        `  next: fk(T${(i + 1) % count})`,
                        "  owners: fk[](T0)",
                    ].join("\n"),
                ).join("\n"),
            );
            assert.deepEqual(model.errors, []);
            return model.model;
        });
        return {
            run: () =>
                diagrams.map((model) => {
                    const layout = layoutSchemaGraph(model);
                    const boxes = layout.tables.map((t, i) => ({
                        ...t,
                        id: t.name,
                        x: t.x + (i % 3) * 5.25,
                    }));
                    const links = model.edges.map(({ from, to, field, list }) => ({
                        from,
                        to,
                        label: field,
                        kind: list ? "dashed" : "solid",
                    }));
                    return [
                        layout.edges,
                        routeSchemaEdges(boxes, model.edges),
                        routeGraphEdges(boxes, links),
                    ];
                }),
            check(results) {
                for (const [i, rows] of results.entries())
                    for (const paths of rows) {
                        assert.equal(paths.length, diagrams[i].edges.length);
                        assert.ok(paths.every(({ d }) => d.startsWith("M") && !d.includes("NaN")));
                    }
            },
        };
    });
    add("line-patches", () => {
        const source = range(144, (i) => `日本語 文書 ${i % 12} 🚀\r\n`);
        const snapshot = (edited) => ({
            contentHash: String(edited),
            files: new Map(
                range(90, (n) => {
                    const data = Buffer.from(
                        source
                            .map((line, i) => (edited && (i + n) % 23 === 0 ? "Edited\r\n" : line))
                            .join(""),
                    );
                    return [`chapter-${n}.md`, { data, mode: "100644", hash: diffHash(data) }];
                }),
            ),
        });
        const before = snapshot(false),
            after = snapshot(true);
        const base = { revision: "v1", selector: "v1" },
            current = { revision: "v2", selector: "v2" };
        return {
            run: () => compareDocuments("dooc.yaml", base, before, current, after),
            check(report) {
                assert.equal(report.changes.length, 90);
                for (const change of report.changes) {
                    assert.ok(change.hunks.length >= 6);
                    assert.ok(change.hunks.every((h) => h.lines.includes("+Edited\r")));
                }
            },
        };
    });
    add("rewrite-links", () => {
        const doc = range(180, (i) => `日本語 🚀 [Part ${i}](section.md#p-${i} "Title")`).join(
            "\r\n\r\n",
        );
        const moves = new Map([["section.md", "guide/intro.md"]]);
        return {
            run: () => rewriteFileLinks(doc, moves),
            check(result) {
                assert.equal(result, doc.replaceAll("section.md", "guide/intro.md"));
            },
        };
    });
    add("record-decode", () => {
        const files = range(1800, (i) => String(i));
        const rows = files.map((id) =>
            [
                `name: Issue ${id}`,
                `rank: ${id}`,
                "changes:",
                "  - Update documentation",
                "  - Write tests",
                "summary: |",
                "  現在の状態を確認します。",
                "  Second paragraph.",
                "",
            ].join("\r\n"),
        );
        return {
            run: () =>
                readRecords(
                    files,
                    "yaml",
                    (id) => rows[Number(id)],
                    () => {},
                ),
            check(result) {
                assert.equal(result.length, rows.length);
                assert.ok(result.every(({ data }, i) => data.rank === i));
                assert.equal(result[100].data.changes.length, 2);
                assert.equal(
                    result[1799].data.summary,
                    "現在の状態を確認します。\nSecond paragraph.\n",
                );
            },
        };
    });
    add("collection-query", () => {
        const fields = [{ name: "rank", type: "number" }];
        const records = range(6000, (rank) => ({
            file: `docs/${rank}.entry`,
            content: "Ｔｅｓｔ 日本語",
            data: { rank, tags: [rank % 3 ? "review" : "open", "doc"] },
        }));
        const query = {
            q: "test 日本語",
            filters: [
                ["tags", "open", "contains"],
                ["rank", "3000", "gte"],
            ],
        };
        return {
            run: () =>
                sortSubformatRecords(
                    filterSubformatRecords(records, query, fields),
                    fields[0],
                    true,
                ),
            check(rows) {
                assert.equal(rows.length, 1000);
                assert.equal(rows[0], records[5997]);
                assert.equal(rows.at(-1), records[3000]);
            },
        };
    });
    add("history-select", () => {
        const versions = range(10000, (i) => ({
            version: `${Math.floor(i / 1000)}.${Math.floor(i / 10) % 100}.${i % 10}`,
        }));
        const selection = parseVersionSelection("*.*.latest");
        return {
            run: () => selectVersions(versions, selection),
            check(rows) {
                assert.equal(rows.length, 1000);
                assert.equal(rows[0], versions.at(-1));
                assert.equal(rows.at(-1), versions[9]);
            },
        };
    });
    return workloads;
}
