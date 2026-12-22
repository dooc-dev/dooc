import { structuredPatch } from "diff";
import { expect, it } from "vitest";
import { documentEdits } from "./document-diff-edits.js";

const compare = (left: string, right: string) => {
    const { hunks } = structuredPatch("a", "b", left, right);
    const edits = documentEdits(left, right, hunks);
    let result = left;
    for (const { from, to } of edits.toReversed()) {
        for (const [source, range] of [
            [left, from],
            [right, to],
        ] as const) {
            expect(source.slice(range.start, range.end)).toBe(range.text);
            const prefix = source.slice(0, range.start);
            expect(range.line).toBe(prefix.split("\n").length);
            expect(range.column).toBe(prefix.length - prefix.lastIndexOf("\n"));
        }
        result = result.slice(0, from.start) + to.text + result.slice(from.end);
    }
    expect(result).toBe(right);
    return edits;
};

it("keeps combining marks and joined emoji together and counts UTF-16 offsets", () => {
    const edits = compare("👤 **20:00** か\u3099 👩‍💻", "👤 **18:00** き\u3099 👩‍🔬");
    expect(edits.map(({ from, to }) => [from.text, to.text])).toEqual([
        ["20", "18"],
        ["か\u3099", "き\u3099"],
        ["👩‍💻", "👩‍🔬"],
    ]);
    expect(edits[0]?.from).toMatchObject({ start: 5, end: 7, line: 1, column: 6 });
});

it("preserves ordered changes across hunks, empty files, whitespace and final newlines", () => {
    const anchor = "same\r\n".repeat(10);
    const result = compare(
        `Start 20:00\r\n\r\nCall first.\r\n${anchor}Done.`,
        `Start 18:00\r\n${anchor}Done.\n`,
    );
    expect(result.map((edit) => edit.kind)).toEqual(["replace", "delete", "insert"]);
    expect(result[1]?.from.text).toBe("\r\nCall first.\r\n");
    expect(result[2]?.to.text).toBe("\n");
    expect(compare("", "first")[0]?.kind).toBe("insert");
    expect(compare("last", "")[0]?.kind).toBe("delete");
    expect(compare("a\r\nb\r\n", "a\nb\n")[0]?.from.text).toBe("\r\n");
    expect(compare("a b", "a  b")[0]?.to.text).toBe(" ");
    expect(compare("same", "same")).toEqual([]);
    compare("one\ntwo\nthree", "one more\nsecond\nthird\n");
});

it("keeps a complete replacement if a character comparison exceeds its budget", () => {
    expect(compare("a".repeat(800), "b".repeat(800))).toMatchObject([
        { kind: "replace", coarse: true },
    ]);
    expect(compare("a".repeat(40000), "b")).toMatchObject([{ coarse: true }]);
});
