import type { Code } from "mdast";
import { expect, it } from "vitest";
import { contentLinks, parseMdast } from "../core/markdown.js";
import { parseCallout, readCallout } from "./callouts.js";
import { parseContentCode } from "./code-blocks.js";
import { parsePage } from "./dialect.js";
import { toBlocks } from "./from-mdast.js";
import { withIgnoredFilesCache } from "./ignored-files.js";
import { prepareSources, withinRead } from "./read-scope.js";

it("bounds preloaded sources and releases them after a failed read", () => {
    const key = (s: string) => `test\0${s}`;
    const a = "a".repeat(16384);
    const b = "b".repeat(16384);
    const c = "c".repeat(32769);
    const batches: number[] = [];
    const read = (source: string) => withinRead(key(source), () => "absent");
    const prime = () =>
        prepareSources(
            [a, a, b, c, "d", "excluded"],
            key,
            (s) => s !== "excluded",
            (rows) => {
                batches.push(rows.length);
                return rows.map((s) => s[0]);
            },
        );
    prime();
    expect(batches).toEqual([]);
    expect(() =>
        withIgnoredFilesCache(() => {
            prime();
            prime();
            expect(batches).toEqual([2, 1]);
            expect([a, b, c, "d", "excluded"].map(read)).toEqual([
                "a",
                "b",
                "absent",
                "d",
                "absent",
            ]);
            throw new Error("stop read");
        }),
    ).toThrow(/stop read/);
    expect(read(a)).toBe("absent");
});

it("keeps repeated nested link positions relative to each enclosing fence", () => {
    const source =
        "An [example](file.md) and [term](v.termth).\n\n1. Parent\n   - Child [link](other.md)";
    const fence = `~~~callouth Title\n${source}\n~~~`;
    const text = `${fence}\n\n${fence}`;
    const cached = withIgnoredFilesCache(() => {
        const page = parsePage(text);
        expect(page.errors).toEqual([]);
        const links = () => contentLinks(page.root, readCallout).map((l) => l.position?.start.line);
        expect(links()).toEqual([2, 2, 5, 9, 9, 12]);
        expect(links()).toEqual([2, 2, 5, 9, 9, 12]);
        const inner = readCallout(source);
        expect(readCallout(source)).toBe(inner);
        expect(contentLinks(inner).map((l) => l.position?.start.line)).toEqual([1, 1, 4]);
        const { blocks, lines } = toBlocks(page.root, text);
        expect(lines).toEqual([1, 8]);
        expect(blocks[0]).toEqual(blocks[1]);
        expect(blocks[0]).toMatchObject({
            type: "callout",
            title: "Title",
            body: [
                { type: "p" },
                {
                    type: "list",
                    ordered: true,
                    items: [{ text: "Parent", children: ["Child [link](other.md)"] }],
                },
            ],
        });
        return inner;
    });
    expect(readCallout(source)).not.toBe(cached);
});

it("reuses only the same semantic source, language, line, caption and file during a read", () => {
    const raw = "~~~termth\nname: Term\ndefinition: Meaning\n~~~";
    const parse = (text: string, file = "file.md") => {
        const node = parseMdast(text).children[0] as Code;
        return parseContentCode(node, text, file);
    };
    const saved = withIgnoredFilesCache(() => {
        const first = parse(raw);
        expect(parse(raw)?.blocks).toBe(first?.blocks);
        expect(parse(raw, "other.md")?.blocks[0]).toMatchObject({ entry: { id: "other.md#L1" } });
        expect(parse(`\n\n${raw}`)?.blocks[0]).toMatchObject({ entry: { id: "file.md#L3" } });
        expect(parse(raw.replace("Meaning", "New"))?.blocks[0]).toMatchObject({
            entry: { definition: "New" },
        });
        expect(parse(raw.replace("termth", "csv"))?.blocks[0]).toMatchObject({ type: "table" });
        expect(parse(raw.slice(0, -4))?.errors[0]?.message).toBe("close the code fence");
        const note = raw.replace("termth", "callouth A");
        expect(parse(note)?.blocks[0]).toMatchObject({ title: "A" });
        expect(parse(note.replace("callouth A", "callouth B"))?.blocks[0]).toMatchObject({
            title: "B",
        });
        return first;
    });
    expect(parse(raw)?.blocks).not.toBe(saved?.blocks);
});

it("retains partial callout content and error order for unsupported structures", () => {
    const parsed = parseCallout("# Heading\n\n[bad](javascript:run)\n\n- First\n  > Quote");
    expect(parsed.body).toEqual([
        { type: "p", text: "[bad](javascript:run)" },
        { type: "list", items: ["First"] },
    ]);
    expect(parsed.errors.map((e) => e.line)).toEqual([0, 2, 5]);
    expect(parseCallout("   \n").errors).toEqual([{ line: 0, message: "callout is empty" }]);
});
