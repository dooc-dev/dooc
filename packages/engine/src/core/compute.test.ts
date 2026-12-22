import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { parseContentSource } from "../compiler/code-blocks.js";
import { rankProse } from "../compiler/language-ranking.js";
import { readManifest } from "../compiler/manifest.js";
import { markdownBlocks } from "../compiler/markdown-blocks.js";
import {
    type Adapter,
    compute,
    configureEngine,
    loadedEngine,
    observeEngine,
    protocolVersion,
    requireEngine,
    selectRows,
} from "./compute.js";
import { parseTable } from "./delimited.js";
import { parseVersionSelection, selectVersions } from "./document-version.js";
import { inlineSegmenter } from "./inline.js";
import { aggregateIssues } from "./issues.js";
import { analyzeMdast, parseMdast, rustMarkdownSupported } from "./markdown.js";
import { dependencyUrls } from "./markdown-resources.js";
import { renderStatic } from "./render-static.js";
import { filterSubformatRecords } from "./subformats.js";
import { wasmBinding } from "./wasm.js";

const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj));
const decode = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
const adapter = (overrides: Partial<Adapter> = {}): Adapter => ({
    target: "native",
    toolchain: "test",
    profile: "native",
    digest: "test",
    version: () => protocolVersion,
    execute(input) {
        const { v, id, op } = decode(input);
        return encode({ v, id, result: op.anchors });
    },
    ...overrides,
});

let real: Adapter;
beforeAll(() => {
    real = requireEngine();
});
afterEach(() => {
    observeEngine();
    configureEngine("auto", () => real);
});

describe("Rust engine", () => {
    it("accounts for UTF-8 width before requesting a Markdown tree", () => {
        const near = "日".repeat(Math.floor((1 << 20) / 3));
        expect(rustMarkdownSupported(`${near}x`)).toBe(true);
        expect(rustMarkdownSupported(`${near}日`)).toBe(false);
        expect(rustMarkdownSupported("a".repeat((1 << 20) + 1))).toBe(false);
    });

    it("uses one Rust binding across all operations by default", () => {
        const load = vi.fn(() => real);
        configureEngine("auto", load);
        expect(compute("changes", { files: [] })).toEqual([]);
        expect(compute("collection", { text: { query: "one", rows: ["one"] } })).toEqual([0]);
        expect(parseTable("one,two", ",")).toEqual([["one", "two"]]);
        expect(load).toHaveBeenCalledOnce();
        expect(loadedEngine()).toBe(real);
    });

    it("reads labels once and reports invalid replies without retrying", () => {
        const read = vi.fn(() => "1.2.3");
        const rows = [
            {
                get version() {
                    return read();
                },
            },
            { version: "0.0.8" },
        ];
        const selection = parseVersionSelection("latest");
        const execute = vi.fn((bytes: Uint8Array) => {
            const { v, id, op } = decode(bytes);
            expect(op.versions).toEqual({ labels: ["1.2.3", "0.0.8"], selection });
            return encode({ v, id, error: "invalid" });
        });
        configureEngine("auto", () => adapter({ execute }));
        expect(() => selectVersions(rows, selection)).toThrow(/engine \(invalid\)/);
        expect(read).toHaveBeenCalledOnce();
        configureEngine("native", () => adapter({ execute }));
        expect(() => selectVersions(rows, selection)).toThrow(/engine \(invalid\)/);
        expect(execute).toHaveBeenCalledTimes(2);
    });

    it("never treats malformed language scores as an absence of warnings", () => {
        const samples = [{ text: "日本語", minimum: 1 }];
        for (const row of [[], [["jpn"]], [["", 0]], [["eng", null]], [["eng", "1"]]]) {
            const load = () =>
                adapter({
                    execute(bytes) {
                        const { v, id } = decode(bytes);
                        return encode({ v, id, result: [row] });
                    },
                });
            configureEngine("native", load);
            expect(() => rankProse(samples)).toThrow(/Invalid ranking batch/);
            configureEngine("auto", load);
            expect(() => rankProse(samples)).toThrow(/Invalid ranking batch/);
        }
    });

    it("rejects malformed editor findings with both engine selections", () => {
        const input = { conflicts: [3], files: [], failed: [], links: [], errors: ["L2: invalid"] };
        for (const result of [
            [],
            [{ kind: "conflict", line: 4 }],
            [
                { kind: "conflict", line: 3 },
                { kind: "validation", line: -1 },
            ],
            [
                { kind: "conflict", line: 3 },
                { kind: "validation", line: Number.MAX_SAFE_INTEGER + 1 },
            ],
            [
                { kind: "conflict", line: 3 },
                { kind: "unknown", line: 2 },
            ],
        ]) {
            const load = () =>
                adapter({
                    execute(bytes) {
                        const { v, id } = decode(bytes);
                        return encode({ v, id, result });
                    },
                });
            configureEngine("native", load);
            expect(() => aggregateIssues(input)).toThrow(/Invalid page issues/);
            configureEngine("auto", load);
            expect(() => aggregateIssues(input)).toThrow(/Invalid page issues/);
        }
    });

    it("preserves incomplete editor text and large line numbers in Rust", () => {
        for (const error of ["L1: \ud800", "L4294967297: invalid"]) {
            const issues = aggregateIssues({
                conflicts: [],
                files: [],
                failed: [],
                links: [],
                errors: [error],
            });
            expect(issues).toEqual([
                { kind: "validation", line: Number(error.slice(1, error.indexOf(":"))) },
            ]);
        }
        expect(loadedEngine()).toBe(real);
    });

    it("propagates a failed routing binding when reading a valid manifest", () => {
        configureEngine("auto", () => adapter({ version: () => 0 }));
        expect(() => readManifest(process.cwd())).toThrow(/dooc engine \(version\)/);
    });

    it("distinguishes a failed binding from a table authoring error", () => {
        configureEngine("native", () => adapter({ version: () => 0 }));
        expect(() => parseContentSource("tsv", "a\tb", "sample")).toThrow(/version/);
        configureEngine("auto", () => adapter({ version: () => 0 }));
        expect(() => parseContentSource("tsv", '"a', "sample")).toThrow(/version/);
        configureEngine("auto", () => real);
        expect(parseContentSource("tsv", '"a', "sample")?.errors).toEqual([
            { line: 0, message: "Unclosed quoted field" },
        ]);
    });

    it.each([
        null,
        { section: 1 },
        { kind: "term", id: "unknown", text: "label" },
        { kind: "link", url: 123, text: "label" },
        { kind: "link", url: "p.md", text: "label", children: [null] },
        { kind: "link", url: "p.md", text: "label", section: "mixed" },
    ])("rejects malformed HTML slots %j before resolving them", (piece) => {
        const load = () =>
            adapter({ execute: (input) => encode({ ...decode(input), result: [[piece]] }) });
        const render = () => renderStatic([{ type: "h", level: 2, text: "title", slug: "title" }]);
        configureEngine("native", load);
        expect(render).toThrow(/response/);
        configureEngine("auto", load);
        expect(render).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it("rejects a malformed nested segment", () => {
        const result = [{ kind: "strong", text: "ok", children: [{ kind: "link" }] }];
        configureEngine("auto", () =>
            adapter({ execute: (input) => encode({ ...decode(input), result }) }),
        );
        expect(() => inlineSegmenter()("ok")).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it("rejects malformed references before the host follows any URLs", () => {
        const load = () =>
            adapter({
                execute(input) {
                    const scan = { events: [null], direct: [0], embeds: [0] };
                    return encode({ ...decode(input), result: [scan] });
                },
            });
        configureEngine("native", load);
        expect(() => dependencyUrls("![a](here.png)")).toThrow(/response/);
        configureEngine("auto", load);
        expect(() => dependencyUrls("![a](here.png)")).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it.each([
        "order",
        "stale",
        "count",
        "truncated",
    ])("rejects a malformed table reply (%s)", (kind) => {
        configureEngine("native", () =>
            adapter({
                execute(request) {
                    const result = new Uint8Array(29);
                    result.set(request.subarray(0, 12));
                    const view = new DataView(result.buffer);
                    if (kind === "stale") result[8] = (result[8] ?? 0) ^ 1;
                    view.setUint32(12, 2, true);
                    view.setUint32(16, kind === "count" ? 1 : 2, true);
                    result[20] = 65;
                    view.setUint32(21, 1, true);
                    view.setUint32(25, kind === "order" ? 0 : 1, true);
                    return kind === "truncated" ? result.subarray(0, 15) : result;
                },
            }),
        );
        expect(() => parseTable("A,", ",")).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it.each([
        [[-1]],
        [[1.5]],
        [[2]],
        [[0, 0]],
        [["0"]],
    ])("rejects invalid or repeated result indices %j before mapping a snapshot", (result) => {
        const load = () => adapter({ execute: (input) => encode({ ...decode(input), result }) });
        configureEngine("native", load);
        expect(() => selectRows("versions", ["a", "b"], {})).toThrow(/response/);
        configureEngine("auto", load);
        expect(() => selectRows("versions", ["a", "b"], {})).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it.each([
        [[]],
        [[0]],
        [[1, 1]],
        [[1, 2]],
    ])("requires a complete permutation for a file inventory, rejecting %j", (result) => {
        const load = () => adapter({ execute: (input) => encode({ ...decode(input), result }) });
        const run = () => selectRows("inventory", ["b", "a"], [[1], [0]]);
        configureEngine("native", load);
        expect(run).toThrow(/response/);
        configureEngine("auto", load);
        expect(run).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it("maps reordered file indices to the original entries", () => {
        const rows = [{ name: "b" }, { name: "a" }];
        configureEngine("native", () =>
            adapter({ execute: (input) => encode({ ...decode(input), result: [1, 0] }) }),
        );
        const sorted = selectRows("inventory", rows, [[1], [0]]);
        expect(sorted?.[0]).toBe(rows[1]);
        expect(sorted?.[1]).toBe(rows[0]);
    });

    it("retains the canonical parser for multiline references and incomplete surrogate pairs", () => {
        const load = vi.fn(() => adapter());
        configureEngine("native", load);
        expect(parseMdast("[x][guide\n  part]\n\n[guide part]: /chapter").children[0]?.type).toBe(
            "paragraph",
        );
        expect(parseMdast("editing \uD800").children[0]?.type).toBe("paragraph");
        expect(load).not.toHaveBeenCalled();
    });

    it("keeps incomplete containers and postprocessed links out of the binding", () => {
        const load = vi.fn(() => adapter());
        configureEngine("native", load);
        for (const input of [
            "\uFEFF--- \r\n\r\n- next",
            "1) ~~~\n- next",
            "> - ```js\n> 1. next",
            "- hello\n  ---\nOutside",
            "> - a\n> \n>  ",
            "See www.",
            "## WWW. ",
            "//www.example.org",
            "https://.example",
            "[https://x]",
            "- note\n\n  ~~~\n1. next",
            "Escaped user\\@example.org",
            "mailto:team@site.test",
        ]) {
            expect(analyzeMdast(input).type, input).toBe("root");
            expect(parseMdast(input).children.length, input).toBeGreaterThan(0);
        }
        expect(load).not.toHaveBeenCalled();
    });

    it("round trips incomplete UTF-16, escaped units, reserved scalars and emoji", () => {
        const load = vi.fn(() => adapter());
        const observe = vi.fn();
        observeEngine(observe);
        configureEngine("native", load);
        for (const prefix of ["", "\\", "\\\\", "\\\\ud800\\"]) {
            for (const unit of ["\ud800", "\udbff", "\udc00", "\udfff"]) {
                const input = prefix + unit;
                const labels = [input, "\ue000", "\ue001", "\\ud800", "\ud800", "\\\udfff"];
                expect(compute("anchors", labels)).toEqual(labels);
            }
        }
        const valid = ["日🚀", "\\ud800", "\\\\udfff", "\ud800\udfff", "\\ud830\\ude00"];
        expect(compute("anchors", valid)).toEqual(valid);
        expect(load).toHaveBeenCalledOnce();
        expect(observe).toHaveBeenCalledTimes(17);
    });

    it("retains incomplete headings and callout titles after Markdown parsing", () => {
        const raw = "# A\ud800\n\n~~~callouth \udfff\nok\n~~~";
        const { blocks, toc } = markdownBlocks(parseMdast(raw), raw);
        expect(toc).toEqual([{ depth: 1, text: "A\ud800", slug: "a" }]);
        expect(blocks[1]).toMatchObject({ type: "callout", title: "\udfff" });
        const rendered = renderStatic(blocks);
        expect(rendered?.get(blocks[1] as (typeof blocks)[number])?.join("")).toContain("\udfff");
        expect(loadedEngine()).toBe(real);
    });

    it.each([
        [["winner", "winner"]],
        [["valid", ""]],
        [["bad id", "valid"]],
        [["valid", "invalid-"]],
        [["valid", 42]],
    ])("rejects malformed anchor batches %j before assigning heading identifiers", (result) => {
        const load = () =>
            adapter({
                execute: (input) =>
                    decode(input).op.anchors
                        ? encode({ ...decode(input), result })
                        : real.execute(input),
            });
        const raw = "# Hello\n\n# Hello";
        const run = () => markdownBlocks(parseMdast(raw), raw);
        configureEngine("native", load);
        expect(run).toThrow(/Invalid heading anchors/);
        configureEngine("auto", load);
        expect(run).toThrow(/Invalid heading anchors/);
    });

    it("only transfers text surviving field filters and rejects reordered collection results", () => {
        const records = ["hidden", "First", "Second"].map((content, i) => ({
            file: `${i}.issue`,
            content,
            data: { points: i },
        }));
        const run = () =>
            filterSubformatRecords(records, { q: "issue", filters: [["points", "1", "gte"]] }, []);
        const load = () =>
            adapter({
                execute(input) {
                    const { v, id, op } = decode(input);
                    const { fields, text } = op.collection;
                    if (fields) {
                        expect(fields.columns[0].numeric.cells).toEqual([0, 1, 2]);
                        return encode({ v, id, result: [1, 2] });
                    }
                    expect(text.rows).toEqual(["1.issue first", "2.issue second"]);
                    return encode({ v, id, result: [1, 0] });
                },
            });
        configureEngine("native", load);
        expect(run).toThrow(/Invalid selection indices/);
        configureEngine("auto", load);
        expect(run).toThrow(/Invalid selection indices/);
        expect(loadedEngine()).toBeUndefined();
    });

    it("batches excessive filters and preserves isolated UTF-16 units", () => {
        const records = [{ file: "draft.issue", content: "x\ud800", data: { title: "\ud800" } }];
        expect(filterSubformatRecords(records, { q: "x" }, [])).toEqual(records);
        expect(filterSubformatRecords(records, { filters: [["title", "\ud800"]] }, [])).toEqual(
            records,
        );
        expect(
            filterSubformatRecords(
                records,
                { filters: Array(257).fill(["title", "true", "empty"]) },
                [],
            ),
        ).toEqual([]);
        expect(loadedEngine()).toBe(real);
    });

    it("rejects removed engine modes and loads valid adapters lazily", () => {
        const load = vi.fn(() => adapter());
        expect(() => configureEngine("typescript", load)).toThrow(/selection/);
        configureEngine("native", load);
        expect(load).not.toHaveBeenCalled();
        expect(compute("anchors", ["a"])).toEqual(["a"]);
        expect(compute("anchors", ["b"])).toEqual(["b"]);
        expect(load).toHaveBeenCalledOnce();
        expect(loadedEngine()?.target).toBe("native");
        expect(() => configureEngine("other", load)).toThrow(/selection/);
    });

    it.each([
        ["version", () => adapter({ version: () => 7 })],
        ["target", () => adapter({ target: "wasm" })],
        [
            "unavailable",
            () => {
                throw new Error("module missing");
            },
        ],
        [
            "execution",
            () =>
                adapter({
                    execute() {
                        throw new Error("trap");
                    },
                }),
        ],
        ["execution", () => adapter({ execute: () => new Uint8Array([255]) })],
        ["response", () => adapter({ execute: () => encode({ v: 1, id: -1, result: [] }) })],
        [
            "response",
            () => adapter({ execute: (bytes) => encode({ ...decode(bytes), result: [] }) }),
        ],
        [
            "response",
            () => adapter({ execute: (bytes) => encode({ ...decode(bytes), result: null }) }),
        ],
    ] as const)("keeps strict failures visible (%s)", (code, load) => {
        const record = vi.fn();
        observeEngine(record);
        configureEngine("native", load);
        expect(() => compute("anchors", ["a"])).toThrow(new RegExp(code));
        expect(loadedEngine()).toBeUndefined();
        expect(record).not.toHaveBeenCalled();
    });

    it("discards a failed instance and never retries a side effect", () => {
        const execute = vi.fn(() => {
            throw new Error("trap");
        });
        const load = vi.fn(() => adapter({ execute }));
        const record = vi.fn();
        const save = vi.fn();
        observeEngine(record);
        configureEngine("auto", load);
        expect(() => save(parseMdast("# Hello"))).toThrow(/trap/);
        expect(save).not.toHaveBeenCalled();
        expect(loadedEngine()).toBeUndefined();
        expect(record).not.toHaveBeenCalled();
        expect(load).toHaveBeenCalledOnce();
        expect(execute).toHaveBeenCalledOnce();
        load.mockReturnValueOnce(real);
        expect(parseMdast("another").children[0]?.type).toBe("paragraph");
        expect(load).toHaveBeenCalledTimes(2);
        expect(execute).toHaveBeenCalledOnce();
    });

    it.each([
        [{ id: "1", root: { type: "root", children: [] } }],
        [{ id: "0", root: { type: "broken" } }],
    ])("rejects an invalid tree or document identifier", (doc) => {
        configureEngine("auto", () =>
            adapter({ execute: (input) => encode({ ...decode(input), result: [doc] }) }),
        );
        expect(() => parseMdast("# Title")).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it.each([
        { count: 100_001 },
        { fragments: [[3, { type: "text", value: "out of bounds" }]] },
        {
            fragments: [
                [1, { type: "paragraph", children: [{ type: "text", value: "p" }] }],
                [2, { type: "image", url: "duplicate" }],
            ],
        },
        { blocks: [{ type: "p", line: 1, text: 1 }] },
        { checks: [{ index: 2, top: true }] },
        { embeds: [1] },
        { links: [1] },
        { prose: [1] },
        { scan: { events: [], direct: [0], embeds: [] } },
    ])("rejects an inconsistent compiler plan %j before consuming it", (change) => {
        const analysis = {
            count: 3,
            fragments: [],
            blocks: [],
            checks: [],
            links: [],
            embeds: [],
            prose: [],
            scan: { events: [], direct: [], embeds: [] },
            ...change,
        };
        const result = [{ id: "0", analysis }];
        const load = () => adapter({ execute: (input) => encode({ ...decode(input), result }) });
        configureEngine("native", load);
        expect(() => analyzeMdast("text")).toThrow(/response/);
        configureEngine("auto", load);
        expect(() => analyzeMdast("text")).toThrow(/response/);
        expect(loadedEngine()).toBeUndefined();
    });

    it("reports an input limit without poisoning subsequent requests", () => {
        const original = adapter();
        const execute = vi
            .fn(original.execute)
            .mockReturnValueOnce(encode({ v: 1, error: "limit" }));
        const engine = adapter({ execute });
        configureEngine("auto", () => engine);
        expect(() => compute("anchors", ["a"])).toThrow(/limit/);
        expect(loadedEngine()).toBe(engine);
        expect(compute("anchors", ["b"])).toEqual(["b"]);
    });

    it("propagates cancellation before loading and after a call", () => {
        const controller = new AbortController();
        const load = vi.fn(() =>
            adapter({
                execute(bytes) {
                    controller.abort();
                    return adapter().execute(bytes);
                },
            }),
        );
        configureEngine("auto", load);
        expect(() => compute("anchors", [], AbortSignal.abort())).toThrow(/cancelled/);
        expect(load).not.toHaveBeenCalled();
        expect(() => compute("anchors", [], controller.signal)).toThrow(/cancelled/);
        expect(load).toHaveBeenCalledOnce();
    });

    it("reacquires Wasm memory after growth and releases buffers on success and traps", () => {
        const memory = new WebAssembly.Memory({ initial: 1 });
        const release = vi.fn();
        const execute = vi.fn(() => {
            memory.grow(1);
            new Uint8Array(memory.buffer, 100000, 2).set([12, 13]);
            return 100000;
        });
        const binding = wasmBinding({
            exports: {
                memory,
                release,
                execute,
                reserve: () => 4,
                length: () => 2,
                version: () => 1,
            },
        });
        const output = binding.execute(new Uint8Array([1]));
        new Uint8Array(memory.buffer).fill(0);
        expect([...output]).toEqual([12, 13]);
        execute.mockImplementationOnce(() => {
            throw new Error("trap");
        });
        expect(() => binding.execute(new Uint8Array([1]))).toThrow(/trap/);
        expect(release).toHaveBeenCalledTimes(2);
    });
});
