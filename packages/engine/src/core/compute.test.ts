import { afterEach, describe, expect, it, vi } from "vitest";
import { parseContentSource } from "../compiler/code-blocks.js";
import { rankProse } from "../compiler/language-ranking.js";
import { markdownBlocks } from "../compiler/markdown-blocks.js";
import {
    type Adapter,
    compute,
    configureEngine,
    engineEnabled,
    loadedEngine,
    observeEngine,
    protocolVersion,
    selectRows,
} from "./compute.js";
import { parseTable } from "./delimited.js";
import { parseVersionSelection, selectVersions } from "./document-version.js";
import { inlineSegmenter } from "./inline.js";
import { aggregateIssues } from "./issues.js";
import { analyzeMdast, parseMdast } from "./markdown.js";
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

afterEach(() => {
    observeEngine();
    configureEngine("typescript", adapter);
});

describe("optional engine", () => {
    it("keeps mixed results out of automatic selection and respects explicit overrides", () => {
        const load = vi.fn(() => adapter());
        configureEngine("auto", load);
        for (const op of ["changes", "collection", "zip", "placement"] as const)
            expect(compute(op, {})).toBeUndefined();
        expect(load).not.toHaveBeenCalled();
        expect(engineEnabled("language")).toBe(true);
        configureEngine("auto", load, ["zip"]);
        expect(engineEnabled("zip")).toBe(true);
        expect(engineEnabled("language")).toBe(false);
        configureEngine("wasm", load);
        expect(engineEnabled("collection")).toBe(true);
    });

    it("sends version labels once and keeps entry identity on automatic recovery", () => {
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
        expect(selectVersions(rows, selection)[0]).toBe(rows[0]);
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
            expect(rankProse(samples)).toEqual([[["cmn", 1]]]);
        }
    });

    it("rejects malformed editor findings and retries only the pure merge in auto", () => {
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
            configureEngine("auto", load, ["issues"]);
            expect(aggregateIssues(input)).toEqual([
                { kind: "conflict", line: 3 },
                { kind: "validation", line: 2 },
            ]);
        }
    });

    it("keeps incomplete editor text and oversized line numbers in the host", () => {
        const load = vi.fn(() => adapter());
        configureEngine("native", load);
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
        expect(load).not.toHaveBeenCalled();
    });

    it("distinguishes a failed binding from a table authoring error", () => {
        configureEngine("native", () => adapter({ version: () => 0 }));
        expect(() => parseContentSource("tsv", "a\tb", "sample")).toThrow(/version/);
        configureEngine("auto", () => adapter({ version: () => 0 }));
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
        expect(render()).toBeUndefined();
        expect(loadedEngine()).toBeUndefined();
    });

    it("uses the host parser after a malformed nested segment", () => {
        const result = [{ kind: "strong", text: "ok", children: [{ kind: "link" }] }];
        configureEngine("auto", () =>
            adapter({ execute: (input) => encode({ ...decode(input), result }) }),
        );
        expect(inlineSegmenter()("ok")).toEqual([{ kind: "text", text: "ok" }]);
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
        expect(dependencyUrls("![a](here.png)")).toEqual({
            images: ["here.png"],
            embeds: ["here.png"],
            links: [],
        });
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
        expect(selectRows("versions", ["a", "b"], {})).toBeUndefined();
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
        configureEngine("auto", load, ["inventory"]);
        expect(run()).toBeUndefined();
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

    it("leaves incomplete UTF-16 on the host and still sends escaped text and emoji", () => {
        const load = vi.fn(() => adapter());
        const observe = vi.fn();
        observeEngine(observe);
        configureEngine("native", load);
        for (const prefix of ["", "\\", "\\\\", "\\\\ud800\\"]) {
            for (const unit of ["\ud800", "\udbff", "\udc00", "\udfff"]) {
                const input = prefix + unit;
                expect(compute("anchors", [input])).toBeUndefined();
                expect(compute("records", [{ [input]: 1 }])).toBeUndefined();
            }
        }
        expect(load).not.toHaveBeenCalled();
        expect(observe).not.toHaveBeenCalled();
        const valid = ["日🚀", "\\ud800", "\\\\udfff", "\ud800\udfff", "\\ud830\\ude00"];
        expect(compute("anchors", valid)).toEqual(valid);
        expect(load).toHaveBeenCalledOnce();
        expect(observe).toHaveBeenCalledOnce();
    });

    it("retains incomplete headings and callout titles after Markdown parsing", () => {
        const load = vi.fn(() => adapter());
        configureEngine("native", load, ["anchors", "render"]);
        const raw = "# A\ud800\n\n~~~callouth \udfff\nok\n~~~";
        const { blocks, toc } = markdownBlocks(parseMdast(raw), raw);
        expect(toc).toEqual([{ depth: 1, text: "A\ud800", slug: "a" }]);
        expect(blocks[1]).toMatchObject({ type: "callout", title: "\udfff" });
        expect(renderStatic(blocks)).toBeUndefined();
        expect(load).not.toHaveBeenCalled();
    });

    it.each([
        [["winner", "winner"]],
        [["valid", ""]],
        [["bad id", "valid"]],
        [["valid", "invalid-"]],
        [["valid", 42]],
    ])("rejects malformed anchor batches %j before assigning heading identifiers", (result) => {
        const load = () => adapter({ execute: (input) => encode({ ...decode(input), result }) });
        const raw = "# Hello\n\n# Hello";
        const run = () => markdownBlocks(parseMdast(raw), raw);
        configureEngine("native", load, ["anchors"]);
        expect(run).toThrow(/Invalid heading anchors/);
        configureEngine("auto", load, ["anchors"]);
        expect(run().toc.map((entry) => entry.slug)).toEqual(["hello", "hello-1"]);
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
        configureEngine("auto", load, ["collection"]);
        expect(run()).toEqual(records.slice(1));
        expect(loadedEngine()).toBeUndefined();
    });

    it("keeps unrepresentable collection values and excessive requests on the host", () => {
        const load = vi.fn(() => adapter());
        configureEngine("native", load);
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
        expect(load).not.toHaveBeenCalled();
    });

    it("never probes an unselected binding or an operation outside the allowlist", () => {
        const load = vi.fn(() => adapter());
        configureEngine("typescript", load);
        expect(compute("anchors", ["a"])).toBeUndefined();
        configureEngine("native", load, ["anchors"]);
        expect(engineEnabled("anchors")).toBe(true);
        expect(compute("markdown", [])).toBeUndefined();
        expect(load).not.toHaveBeenCalled();
        expect(compute("anchors", ["a"])).toEqual(["a"]);
        expect(compute("anchors", ["b"])).toEqual(["b"]);
        expect(load).toHaveBeenCalledOnce();
        expect(loadedEngine()?.target).toBe("native");
        expect(() => configureEngine("other", load)).toThrow(/selection/);
        expect(() => configureEngine("auto", load, ["no-such-op"])).toThrow(/selection/);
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
        save(parseMdast("# Hello"));
        expect(save).toHaveBeenCalledOnce();
        expect(save.mock.calls[0]?.[0].children[0].type).toBe("heading");
        expect(loadedEngine()).toBeUndefined();
        expect(record.mock.calls[0]?.[0]).toMatchObject({
            target: "typescript",
            fallback: "execution",
        });
        expect(parseMdast("another").children[0]?.type).toBe("paragraph");
        expect(load).toHaveBeenCalledOnce();
        expect(execute).toHaveBeenCalledOnce();
    });

    it.each([
        [{ id: "1", root: { type: "root", children: [] } }],
        [{ id: "0", root: { type: "broken" } }],
    ])("recovers from an invalid tree or document identifier", (doc) => {
        configureEngine("auto", () =>
            adapter({ execute: (input) => encode({ ...decode(input), result: [doc] }) }),
        );
        expect(parseMdast("# Title").children[0]?.type).toBe("heading");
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
        expect(analyzeMdast("text")).toMatchObject({
            type: "root",
            children: [{ type: "paragraph" }],
        });
        expect(loadedEngine()).toBeUndefined();
    });

    it("falls back on an input limit without poisoning subsequent requests", () => {
        const original = adapter();
        const execute = vi
            .fn(original.execute)
            .mockReturnValueOnce(encode({ v: 1, error: "limit" }));
        const engine = adapter({ execute });
        configureEngine("auto", () => engine);
        expect(compute("anchors", ["a"])).toBeUndefined();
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
