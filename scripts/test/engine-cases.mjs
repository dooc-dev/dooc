import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { unzipSync, zipSync } from "fflate";
import { francAll } from "franc";
import { assetReferences } from "../../dist/engine/compiler/asset-references.js";
import { readCallout } from "../../dist/engine/compiler/callouts.js";
import { checkProse, markdownProse } from "../../dist/engine/compiler/check-prose.js";
import { parseContentSource } from "../../dist/engine/compiler/code-blocks.js";
import { createCompiler } from "../../dist/engine/compiler/compile.js";
import { collectRefs, parseDoc, parsePage } from "../../dist/engine/compiler/dialect.js";
import { compareDocuments, diffHash } from "../../dist/engine/compiler/document-diff.js";
import { rebaseFileLinks, rewriteFileLinks } from "../../dist/engine/compiler/files.js";
import { formatMarkdown } from "../../dist/engine/compiler/format.js";
import { toBlocks } from "../../dist/engine/compiler/from-mdast.js";
import { rankProse } from "../../dist/engine/compiler/language-ranking.js";
import { readRecords } from "../../dist/engine/compiler/record-batch.js";
import { zip } from "../../dist/engine/compiler/zip.js";
import { compute, EngineError, loadedEngine } from "../../dist/engine/core/compute.js";
import { parseVersionSelection, selectVersions } from "../../dist/engine/core/document-version.js";
import { readExtensionZip } from "../../dist/engine/core/extension-package.js";
import {
    graphUid,
    layoutGraph,
    parseGraphSource,
    routeGraphEdges,
} from "../../dist/engine/core/graph.js";
import { blocksHtml } from "../../dist/engine/core/html.js";
import { inlineSegmenter } from "../../dist/engine/core/inline.js";
import { rustMarkdownSupported } from "../../dist/engine/core/markdown.js";
import { dependencyUrls, resourceEvents } from "../../dist/engine/core/markdown-resources.js";
import { defaultPreviewSettings } from "../../dist/engine/core/previewers.js";
import { documentPathErrors, documentRoutes } from "../../dist/engine/core/routing.js";
import {
    layoutSchemaGraph,
    parseSchemaSource,
    routeSchemaEdges,
    schemaGraphUid,
} from "../../dist/engine/core/schema-graph.js";
import {
    filterSubformatRecords,
    matchesSubformatRecord,
    sortSubformatRecords,
} from "../../dist/engine/core/subformats.js";

import { fileReferences } from "../../dist/frontend/file-references.js";
import { documentIssues } from "../../dist/frontend/page-issues.js";

const examples = [
    "",
    "\uFEFF# Title",
    "\tindented",
    "a\0b",
    "😀\tfoo [a](b)\r\n\r\n- list\r\n",
    "# hi\r# there",
    "---\na\n...\n",
    "+++\na\n+++\n",
    "[]()",
    "![]()",
    "[link][id]\n\n![alt][id]\n\n[id]: /path",
    "<http://a.com>",
    "https://abc.com/test",
    "www.a.com",
    "[Go to www.a.com here](b) and [**www.a.com**](x)",
    "[www.a.com][id]\n\n[id]: /x",
    "[www.a.com][id] here",
    "[a@a.com] ok",
    "[test **www.a.com**]",
    "[<http://example.com>](b)",
    "a@a.com",
    "Hello.\tHere.",
    "> hello\r\n> world",
    "2. [x] done",
    "- [ ] ok",
    "[^a]\n\n[^a]: yo",
    "| 1 | 2 |\r\n|---|---|\r\n| 甲 | 乙 |",
    "\n\n",
    "~~~csv\r\na,b\r\n~~~",
    "[**term**](v.termth) **[](v.termth)**",
    'A <script>alert(0)</script> & " \'"\n\n[bad](javascript:void)\n\n::old',
    "- first\n\n  next\n\n  1. sub\n\n- second\n\n# end",
    "- para\n  > quote\n  > - inner\n  >   - child\n\n- more\n",
    "~~~callouth Title\n> quote\n\n[Click](book.md)\n~~~",
    "# 甲\n# 乙\n# Section-1\n# Café\n# cafe\n# Cafe-1\n# Ｃafe\n",
    ":::alert\n\n- # title\n\n  ~~~csv\n  a,b\n  ~~~\n\n---\n\n~~deleted~~",
    "![a](a.png) ![b](b.png)\n\n> ![c](c.png)",
    "## **Example** with *markup* &amp; [nested *emphasis*](page.md#foo)",
    "  - parent\n    - \\*child 日本語😀\n\n  - next",
    "  ## Offset\r\n\r\n  > - quoted\r\n  >\r\n  > end",
    "   [Guide chapter]: page.md\nContents\n===\n[Guide chapter]",
    "![*Wide* name][]\n\n[*Wide* name]: chart.png",
    "[*Doc* heading]\n\n[*Doc* heading]: book.md",
    "Use \u0060\r\nsample 🚀\r\n\u0060 and \u0060 \n \u0060.",
    "  | Code | Name |\r\n  | --- | --- |\r\n  | \\| | 😀 |",
    "- [ ]  padded\n- [x] **bold**\n- [X] [link](book.md)",
    "> 1. [X] \t甲\r\n> 2. [ ] _italic_\r\n",
    "2) [ ]   \u0060code\u0060\n\n   other\n",
    "| Code | Description |\r\n| --- | --- |\r\n| 1 | [**日本語 🚀**](book-1.md) |",
    "A **🚀** and *🐾* in a paragraph.",
];

// These forms deliberately use remark. Include every downstream consumer
// in the same comparison, and ensure the next Rust request still succeeds.
const hostExamples = [
    "[section][part \n  one]\n\n[part one]: book.md",
    "[escaped \\* value]\n\n[escaped \\* value]: book.md",
    "![Icon ![label](small.svg)](large.svg)",
    "- nested\n  - <code>\n\n  - next",
    "1.\t\tindented example",
    "- [x]\r\n  continued",
    "UTF-8：www.example.org",
    "[Book](book.md)www.example.org",
    "www.example.org+name@site.example",
    "\\[、mail@site.example",
    "https://site.example/a⚡️\\*ok\\*",
    "~~~callouth Note\n🐾_italic_ <tag>\n~~~",
    ">  \t \tindented",
    "- parent\n  -     deeply indented",
    "- list\n\n\t\tcontinued",
    "/www.example.org",
    "- [ ] [、https://example.org/part、~removed~",
    "[**🚀*](file.md)",
    "[a*🚀*](file.md)",
];

export function verifyArchive(entries, archive) {
    assert.deepEqual(zip(entries), archive);
    assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
    assert.equal(archive.readUInt16LE(archive.length - 12), entries.length);
    let offset = archive.readUInt32LE(archive.length - 6);
    const extracted = unzipSync(archive);
    for (const { name, data } of entries) {
        assert.equal(archive.readUInt32LE(offset), 0x02014b50);
        assert.equal(archive.readUInt16LE(offset + 8), 0x0800);
        assert.equal(archive.readUInt16LE(offset + 10), 8);
        assert.equal(archive.readUInt16LE(offset + 12), 0);
        assert.equal(archive.readUInt16LE(offset + 14), 33);
        assert.equal(archive.readUInt32LE(offset + 38) >>> 16, 0o100644);
        const end = offset + 46 + archive.readUInt16LE(offset + 28);
        assert.equal(archive.toString("utf8", offset + 46, end), name);
        assert.deepEqual(Buffer.from(extracted[name]), data);
        offset = end;
    }
    assert.equal(offset, archive.length - 22);
}

export async function extensionCases(capture) {
    const inputs = {
        "package.json": Buffer.from(
            JSON.stringify({
                name: "@dooc/viewer",
                version: "1.0.0",
                type: "module",
                main: "lib/index.js",
                dooc: { fileViewer: true },
                icon: "assets/icon.svg",
            }),
        ),
        "lib/index.js": Buffer.from("export default {};"),
        "assets/icon.svg": Buffer.from("<svg/>"),
        "assets/東京🚀.bin": new Uint8Array([0, 255, 129, 8, 13, 10]),
        "empty.txt": new Uint8Array(),
    };
    for (const level of [0, 6]) {
        const archive = zipSync(inputs, { level });
        const buffer = new Uint8Array(archive.length + 11);
        buffer.set(archive, 7);
        let calls = 0;
        const inflate = async (packed, size) => {
            calls++;
            return inflateRawSync(packed, { maxOutputLength: Math.max(1, size) });
        };
        const result = await readExtensionZip(buffer.subarray(7, 7 + archive.length), inflate);
        for (const file of result.files) assert.deepEqual([...file.data], [...inputs[file.name]]);
        capture(`extension-${level}`, { ...result, calls });
        assert.equal(calls, level === 0 ? 0 : Object.keys(inputs).length);
        const invalid = /Invalid or unsupported plugin ZIP/;
        await assert.rejects(
            readExtensionZip(archive.subarray(0, archive.length - 1), inflate),
            invalid,
        );
        for (const extra of ["assets/ICON.svg", "lib", "nested/../entry.js"]) {
            const other = zipSync({ ...inputs, [extra]: new Uint8Array([1]) }, { level });
            await assert.rejects(readExtensionZip(other, inflate), invalid);
        }
    }
}

function recordCases(capture) {
    const samples = [
        "title: 詳細\r\nitems:\r\n  - A\r\n  - -12\r\nactive: true\r\n",
        "title: A\ntext: |\n  hello\n\n  world\n",
        "title: Broken\ntitle: Repeated\n",
        "title: 'example' # comment\nvalue: 1.25",
        "title: Alias\nvalues: &v [one, two]\ncopy: *v",
        "title: Unsafe\nvalue: 9007199254740993",
        "title: Schema",
        "title: Long\n  name\n  wrapped\nvalues:\n  mean: -12.75\n  checked: TRUE\n",
        "title: 2.4.2\nsummary: 2026-06-01T12:00:00.000Z\nfields: []\n",
        "title: Fallback\nfull: 4.2e-7\n",
        "title: Repeated\nrun:\n  trial: 2\n  trial: 3\n",
    ];
    const errors = [];
    const records = readRecords(
        Array.from({ length: 147 }, (_, i) => String(i)),
        "yaml",
        (file) => {
            if (file === "64") throw new Error("Missing record");
            return samples[Number(file) % samples.length];
        },
        (data) => {
            if (data.title === "Schema") throw new Error("Rejected record");
        },
        errors,
    );
    capture("yaml-records", { records, errors });
}

export function outlineCases(temp, capture) {
    const root = join(temp, "outline");
    const write = (name, value) => writeFileSync(join(root, name), value);
    mkdirSync(join(root, "content"), { recursive: true });
    write("dooc.yaml", "- alpha\n- beta\n");
    write("content/alpha.md", "# One\n\n**東京** 🚀\n");
    write("content/beta.md", "[Read](content/alpha.md#one)\n");
    const compiler = createCompiler(root);
    const snapshot = (label, draft) => {
        const current = compiler.compile(undefined, draft);
        assert.deepEqual(current, createCompiler(root).compile(undefined, draft));
        capture(`outline/${label}`, current);
    };
    snapshot("initial");
    write("dooc.yaml", "- beta:\n    - alpha\n");
    snapshot("reorder");
    snapshot("draft", { id: "alpha", raw: "# Two\n" });
    snapshot("reopened");
    write("content/alpha.md", "# Two\n\n**東京** 🚀\n");
    snapshot("edit");
    write("dooc.yaml", "- beta\n");
    rmSync(join(root, "content/alpha.md"));
    snapshot("missing");
    write("dooc.yaml", "- beta\n- alpha\n");
    write("content/alpha.md", "# One\n\nNew section\n");
    snapshot("restore");
}

// Compare the read-only projection with the complete mdast on the same host.
// The surrounding replay also compares the full results between hosts.
export function checkPage(doc, file) {
    const raw = doc.source;
    const page = parsePage(raw);
    assert.equal(
        page.root.type,
        process.env.DOOC_ENGINE !== "typescript" && rustMarkdownSupported(raw) ? "plan" : "root",
    );
    const output = ({ root, errors, terms }) => ({
        errors,
        terms,
        blocks: toBlocks(root, raw, undefined, file, true),
        refs: collectRefs(root),
        editor: fileReferences(raw, defaultPreviewSettings(), undefined, () => root),
        events: resourceEvents(root),
        urls: dependencyUrls(root),
        prose: markdownProse(root),
    });
    assert.deepEqual(output(page), output(doc), file);
}

export function cases(capture) {
    recordCases(capture);
    const body = [
        "~~~text",
        "<<<<<<< ignored",
        "~~~",
        "<<<<<<< ours",
        "",
        "[One](guide.md#part)",
        "",
        "![Lost](figures/lost.svg)",
        "",
        "[Two](guide.md#part)",
    ].join("\r\n");
    const missing = 'Document link "guide.md#part" refers to a missing heading';
    capture(
        "editor-issues",
        documentIssues(
            {
                body,
                errors: [
                    missing,
                    "L4: conflict",
                    '"lost.svg" is not in figures/',
                    "L6: duplicate",
                    missing,
                    missing,
                    "L9: broken FiLe PrEvIeW",
                    "L9: invalid",
                    "file",
                    "file",
                ],
            },
            { "figures/lost.svg": ["File not found"] },
            fileReferences(body),
        ),
    );
    const graph = parseGraphSource(
        "[A]: Start @One\n[B]: 途中 @One\n[C]: End\n[A]->[B]: run\n[A]--[C]\n[B]-->[C]: optional\n[C]->[A]",
    ).model;
    const diagram = layoutGraph(graph);
    const adjusted = diagram.nodes.map((node, i) => ({
        ...node,
        x: i === 2 ? 92.25 : -45.5,
        y: 12.25 + i * 71,
    }));
    capture("graph-layout", { diagram, moved: routeGraphEdges(adjusted, graph.edges) });
    const schema = parseSchemaSource(
        [
            "### Accounts",
            "User:",
            "  id: pk",
            "  owner: fk(User)",
            "### Books",
            "Book:",
            "  owner: fk(User)",
            "  title: string",
            "  unique(title)",
            "### Revisions",
            ...Array.from({ length: 25 }, (_, i) => [
                `Version${i}:`,
                "  book: fk(Book)",
                "  authors: fk[](User)",
                "  author: fk(User)",
            ]).flat(),
        ].join("\n"),
    ).model;
    const layout = layoutSchemaGraph(schema);
    const dragged = layout.tables.map((table, i) => ({
        ...table,
        x: table.x + (i % 2) * 18.5,
        y: table.y - 7.75,
    }));
    capture("schema-layout", { layout, moved: routeSchemaEdges(dragged, schema.edges) });
    const markdown = [
        "# 日本語🚀",
        '[a](book.md#heading "Do not edit this") and [b](book.md?view=grid)',
        "",
        "![caption](image.png)",
        "",
        "~~~callouth Note",
        "[a](book.md#heading)",
        "~~~",
        "",
        "~~~md",
        "[example](book.md)",
        "~~~",
    ].join("\r\n");
    const renamed = rewriteFileLinks(
        markdown,
        new Map([
            ["book.md", "new folder/guide.md"],
            ["image.png", "図.png"],
        ]),
    );
    const visits = [];
    const html = assetReferences(
        '<div>日本語🚀</div><img src="cover.png" srcset="a.png 1x, b.png 2x"><a href="chapter.md#top">See</a><style>body{background:url(bg.svg)}</style>',
        "html",
        (url, embedded) => {
            visits.push([url, embedded]);
            return embedded ? `saved/${url}?width=50&scale=2` : url;
        },
    );
    assert.equal(visits.length, 5);
    capture("rewrites", {
        renamed,
        rebased: rebaseFileLinks(markdown, "ebooks/dooc.yaml"),
        html,
        visits,
    });
    const pages = [
        { id: "root", root: true, url: "redirect:first" },
        { id: "first", name: "東京 👋", parent: "root" },
        { id: "repeat", name: "東京 👋", parent: "root" },
        { id: "missing", parent: "unknown" },
        { id: "loop-a", parent: "loop-b" },
        { id: "loop-b", parent: "loop-a" },
        { id: "api" },
        { id: "sub", parent: "first", subformat: { ext: "test" } },
        { id: "redirect", url: "/missing?foo=1#token" },
    ];
    const routes = documentRoutes(pages);
    capture("routes", {
        errors: documentPathErrors(pages),
        values: pages.map(({ id }) => [
            routes.path(id),
            routes.ancestors(id),
            routes.resolve(routes.path(id)),
            routes.href(id),
        ]),
    });
    const fields = [
        { name: "date", format: "date" },
        { name: "count", type: "number" },
    ];
    const records = [
        { date: "2020-01-01", count: 12, value: "ＦＯＯ" },
        { date: "invalid", count: 2, value: ["a", false, 2, null, {}] },
        { date: "2010-01-01", count: 0, value: [] },
        { value: null },
        { value: false },
        {},
        { value: "" },
        { value: {} },
        { value: 0.00000001 },
    ].map((data, i) => ({ file: `test${i}.row`, content: JSON.stringify(data), data }));
    const queries = [
        { q: " test   foo " },
        { filters: [["value", "foo", "contains"]] },
        {
            filters: [
                ["count", "1", "gt"],
                ["date", "2019-01-01", "gte"],
            ],
        },
        { filters: [["date", "invalid", "lte"]] },
        { filters: [["value", "false", "contains"]] },
        ...["eq", "ne", "in", "empty", "contains"].flatMap((op) =>
            ["true", "false", "null", "1e-8", "false, null", ""].map((v) => ({
                filters: [["value", v, op]],
            })),
        ),
    ];
    capture(
        "collections",
        queries.map((options) => {
            const filtered = filterSubformatRecords(records, options, fields);
            assert.deepEqual(
                filtered,
                records.filter((record) => matchesSubformatRecord(record, options, fields)),
            );
            return sortSubformatRecords(filtered, fields[1], true);
        }),
    );
    const host = process.env.DOOC_ENGINE;
    if (host !== "typescript") {
        const text = "日😀\r\nA";
        const points = compute("positions", [
            { id: "mixed", text, bytes: [0, 3, 7, 9, 10], utf16: [0, 1, 3, 5, 6] },
        ]);
        assert.equal(points[0].id, "mixed");
        assert.deepEqual(points[0].points.slice(0, 5), points[0].points.slice(5));
        assert.deepEqual(points[0].points[3], { line: 2, column: 1, offset: 5, byte: 9 });
        assert.throws(
            () => compute("positions", [{ id: "bad", text, bytes: [], utf16: [2] }]),
            (error) => error instanceof EngineError && error.code === "position",
        );
        assert.throws(
            () => compute("positions", [], AbortSignal.abort()),
            (error) => error.code === "cancelled",
        );
        const batch = examples.map((text, i) => ({ id: String(i), text }));
        assert.ok(examples.every(rustMarkdownSupported));
        assert.ok(hostExamples.every((source) => !rustMarkdownSupported(source)));
        assert.throws(
            () => compute("markdown", [{ id: "complex-label", text: hostExamples[0] }]),
            (error) => error instanceof EngineError && error.code === "invalid",
        );
        const docs = compute("markdown", batch);
        assert.deepEqual(
            docs.map((d) => d.id),
            batch.map((d) => d.id),
        );
        const binding = loadedEngine();
        assert.equal(binding.target, host);
        assert.equal(binding.version(), 1);
        if (host === "wasm") {
            const previous = binding.memory();
            for (let i = 0; i < 20; i++) compute("markdown", batch);
            assert.ok(binding.memory() <= previous + 2 * 1024 * 1024);
        }
    }
    const segment = inlineSegmenter({
        terms: [{ id: "v.termth", name: "Value", definition: "Meaning" }],
    });
    const note = "Use *emphasis* and [**labels**](book.md#first).\r\n\r\n1. First\r\n   - Next";
    assert.equal(readCallout(note).type, host === "typescript" ? "root" : "plan");
    assert.equal(readCallout("- One\n  > Two").type, "root");
    capture(
        "callout-bodies",
        [
            note,
            "A [link](javascript:run) and [empty]() and [term](../bad.termth)",
            "- [x] Item\n  1. Nested\n  2. Another\n\n     Continued",
            "> A quote\n\n# Title\n\n**text**\n\n- Item\n  > Inner quote",
            "~~~termth\nname: Nested\ndefinition: Value\n~~~",
            "![bad](figure.png)\n\n[Doc](./guide.md)\n\n<bad>",
            "",
            "   \t",
            "::old\n\n[reference][id]\n\n[id]: book.md",
            ...examples,
            ...hostExamples,
        ].map((source) => parseContentSource("callouth", source, "note.callouth", "A title")),
    );
    for (const [index, raw] of [...examples, ...hostExamples].entries()) {
        const doc = parseDoc(raw);
        checkPage(doc, "edge.md");
        const blocks = toBlocks(doc.root, raw, undefined, "edge.md", true);
        capture(`markdown-${index}`, {
            doc,
            blocks,
            html: blocksHtml(blocks.blocks),
            prose: markdownProse(doc.root),
            refs: collectRefs(doc.root),
            events: resourceEvents(raw),
            inline: segment(raw),
            format: formatMarkdown(raw),
        });
    }
    capture(
        "export-dependencies",
        [...examples, ...hostExamples].map((source) => dependencyUrls(source)),
    );
    const phrasing = [
        "Use __bold__ and `foo_bar`. 🚀",
        "A `  padded  ` span.",
        "**日本語** (a *label*).",
        "\\# text",
        "1\\. item",
        "***nested***",
        "Characters &amp; a\\*b",
        "Prefix **!** suffix",
        "[doc](./doc.md) with `code`",
        "See `x` for /a/b.",
        "See [Book](guide/book.md#chapter-1) and [Next](other.md).",
        "0.0.53",
        "See [Doc](./book.md) and [Note](file.md#).",
        "A link\\![alt](topic.md) and [**label**](other.md).",
        "[Guide](https://example.org/docs/first) and [term](abc.termth)",
    ];
    for (const raw of phrasing) checkPage(parseDoc(raw), "phrasing.md");
    capture(
        "phrasing",
        phrasing.map((raw) => toBlocks(parseDoc(raw).root, raw)),
    );
    const hostile = '><" & <script> 日本語';
    const content = [
        { type: "h", level: 3, slug: hostile, text: "**Hello** [**go**](book.md)" },
        { type: "p", text: `[](v.termth) [click](javascript:hello) ${hostile}` },
        {
            type: "table",
            headers: [hostile],
            rows: [["**[](v.termth)**"]],
            caption: hostile,
            collapsible: true,
        },
        { type: "table", headers: [], rows: [], caption: hostile },
        {
            type: "callout",
            title: hostile,
            alt: hostile,
            body: [
                {
                    type: "list",
                    ordered: true,
                    items: [
                        {
                            text: "go",
                            children: ["**wow**", { blocks: [{ type: "p", text: "more" }] }],
                        },
                    ],
                },
                { type: "p", text: hostile },
            ],
        },
        {
            type: "quote",
            blocks: [
                { type: "code", lines: [hostile] },
                { type: "p", text: "text" },
            ],
        },
    ];
    const ctx = {
        figures: new Map(),
        terms: [{ id: "v.termth", name: hostile, definition: "Meaning" }],
    };
    capture("dynamic-markup", [
        blocksHtml(content, ctx),
        blocksHtml(content, { ...ctx, sectionUrl: hostile, linkHref: (url) => url + hostile }),
    ]);
    for (const [i, text] of [
        "[A]-->[B] -- [C]\n[A] @web\n[B]: label @web\n[C]: 東京 🚀\n[B] -- [A]: name\n[C] -> [B]",
        "[]\n[A]: \n[B]->[C]:\n[B]--[C]\n[C]--[B]\n[A]->[A]\n[A] -> [B] --> [C]: chain",
        "not a graph\r\n[ui]: app @front\r\n[db] @back\n[ui] -> unknown\n[ui] -> [db]\n[ui] --> [db]\n[ui]",
    ].entries()) {
        const value = parseGraphSource(text);
        capture(`graph-${i}`, { ...value, uid: graphUid(value.model) });
    }
    for (const [i, text] of [
        'unique(T.b)\nT:\n  a: string\n  b: fk[](T|T|x)\n  pk(a,b)\n  unique(b,a)\n  unique(b)\n  state: enum(On|"Off")',
        '### 日本語\nuser:\n  id: pk\n  tags: fk[](tag)\n  st: "a" | "b"\n  unique(user.tags)\n###\ntag:\n  title: string // value\n  note 🚀\n',
        'unique(a,b)\nunique(a.b,c.d)\nT:\n  pk(a)\n  pk(a,b)\n  a: number\n  b: fk()\n  bad: enum(a|"a")\n  unique(x.a)\n/* unclosed',
        "  no table\nwrong name:\n  ignored: pk\nT:\n  id: pk\n  id: bool\n  x: unknown\nT:\n  other: pk\nempty:\n",
    ].entries()) {
        const value = parseSchemaSource(text);
        capture(`schema-${i}`, { ...value, uid: schemaGraphUid(value.model) });
    }
    const history = [
        "1.3.4",
        "1.2.5",
        "1.3.4",
        "2.0.0",
        "1.0.3",
        "0.0.0",
        "2.0.10",
        "9007199254740991.0.1",
    ].map((version, id) => ({ version, id }));
    for (const query of [
        "latest",
        "*",
        "*.latest.latest",
        "1.*.latest",
        ">=1.0.0 <2.0.10",
        "=1.3.4",
        "*.0.*",
        "<0.0.0",
    ]) {
        const selected = selectVersions(history, parseVersionSelection(query));
        assert.ok(selected.every((row) => history.includes(row)));
        capture(`history-${query}`, selected);
    }
    const snapshot = (files) => ({
        contentHash: diffHash(JSON.stringify(files)),
        files: new Map(
            files.map(([path, text, mode = "100644", link]) => [
                path,
                { data: Buffer.from(text), hash: diffHash(text), mode, link },
            ]),
        ),
    });
    const endpoint = (revision) => ({ selector: revision, revision });
    const shifted = Array.from({ length: 18 }, (_, i) => `paragraph ${i} 🚀\r\n`);
    const repeated = ["x\nz\nx\n", "z\nx\nz\n"];
    const changed = [
        ["", "added"],
        ["deleted\n", ""],
        ["a\r\nb\r\n", "a\nb\r\n"],
        ["old", "new"],
        repeated,
        [
            shifted.join(""),
            shifted.map((s, i) => ([0, 7, 15].includes(i) ? "edited\n" : s)).join(""),
        ],
        ["large\n".repeat(1100), `${"large\n".repeat(1099)}last`],
    ];
    const revision = (side) => snapshot(changed.map((pair, i) => [`part-${i}.md`, pair[side]]));
    capture(
        "text-changes",
        compareDocuments("dooc.yaml", endpoint("base"), revision(0), endpoint("next"), revision(1)),
    );
    capture(
        "document-changes",
        compareDocuments(
            "dooc.yaml",
            endpoint("v1"),
            snapshot([
                ["old.md", "same"],
                ["d", "repeated"],
                ["e", "repeated"],
                ["link", "x", "120000", "a"],
                ["lib", "x"],
                ["edit.md", "a\nb\n"],
                ["static", "x"],
                ["binary", "\0a"],
            ]),
            endpoint("v2"),
            snapshot([
                ["new.md", "same"],
                ["😀", "repeated"],
                ["\uE000", "repeated"],
                ["link", "x", "120000", "b"],
                ["lib", "x", "100755"],
                ["edit.md", "a\nc\n"],
                ["static", "x"],
                ["binary", "\0b"],
            ]),
        ),
    );
    const samples = [
        "",
        "a",
        "0123456789",
        "🌐".repeat(80),
        "abc".repeat(900),
        "Hello there, this is a short test sentence.",
        "Русский текст для проверки оценки языка.",
        "هل أنت بخير اليوم",
        "日本語の文です",
        "漢字の混ざった文章です。",
        "हिन्दी में लिखी गई यह एक पंक्ति है",
        "זו דוגמה לשפה",
        "Γεια σου κόσμε",
        "한국어를 확인하는 문장입니다",
        `${"a".repeat(2047)}😀`,
        "مرحبا بك",
        "ဤသည်မှာ စမ်းသပ်မှုတစ်ခုဖြစ်သည်။",
        "ሰላም ለሁላችሁ",
        "   a A !? \n 🐾   ",
    ];
    const inputs = Array.from({ length: 300 }, (_, i) => ({
        text: samples[i % samples.length],
        minimum: i % 2 ? 1 : 10,
    }));
    inputs.push(
        { text: "English ".repeat(400), minimum: 2500 },
        { text: "a\ud800a\ud800a\udbffa\udbffaa", minimum: 1 },
        { text: `${"abc".repeat(681)}a� a😀`, minimum: 1 },
    );
    const rankings = rankProse(inputs);
    for (const [i, { text, minimum }] of inputs.entries())
        assert.deepEqual(rankings[i], francAll(text, { minLength: minimum }));
    const segments = samples.map((text, i) => ({ text, line: i + 1, column: i + 5 }));
    for (const language of ["eng", "ara", "zho", "mon", "jpn", "fas"])
        capture(`language-${language}`, checkProse(segments, language));
    const csv = [
        "",
        "\r\n\n",
        '""',
        'a,"b""c"\r\n,d\r\n',
        'a,"b\rc"\r\n',
        'a,"b"c',
        "a,b\n1",
        '\uFEFFa,"b',
        ",",
        "日,😀\n1,2\n",
    ];
    capture("table-unicode", [
        parseContentSource("csv", '\uFEFF"\uFEFF🚀\u0000a",1\r\n値,"last"', "data"),
        parseContentSource("tsv", "🥬\t🍆\r\n日本語\t\t", "data"),
    ]);
    for (const lang of ["csv", "tsv"])
        capture(
            lang,
            csv.map((text) =>
                parseContentSource(
                    lang,
                    lang === "tsv" ? text.replaceAll(",", "\t") : text,
                    "fixture",
                ),
            ),
        );
    for (const entries of [
        [],
        [
            { name: "日本語/🚀.txt", data: Buffer.from("abc") },
            { name: "empty", data: Buffer.alloc(0) },
        ],
    ])
        verifyArchive(entries, zip(entries));
}
