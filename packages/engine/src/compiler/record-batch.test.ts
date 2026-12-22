import { expect, it, vi } from "vitest";
import { parseSubformatRecord } from "../core/subformat-record.js";
import "./host.js";
import { readRecords } from "./record-batch.js";

it("preserves field order and routes complex records through the full YAML reader", () => {
    const sources = [
        "title: 深い森\r\nid: 3\r\nissue: false\r\nsummary: |\r\n  Text\r\n\r\n    Note\r\n",
        "name: Hello\nlist:\n  - One\n  - false\n  - -2\n  - null\n",
        "data: &ref [a, b]\ncopy: *ref\n",
        "field: 'text # extra' # note\n",
        "nested:\n  date: 2024-02-12\n  values: [true, false]\n",
        "key: |-\n  # content\n  as written",
        "field: FaLsE\nvalue: 1.125\n",
        "id: 2026-06-20\nversion: 8.2.1\nnotes: First\n  paragraph.\n",
        "run:\n  active: true\n  mean: 2350.0791\n  timestamp: 2026-06-02T19:13:21.539Z\n",
        "value: 4.28e-7\nsmall: -0.0\n",
        "count: 0x10\nrows: []\n",
        "run:\n  list: [one, two]\n",
        "name: Incomplete \uD800\n",
        "constructor: zero\n__proto__: a\n",
    ];
    const ids = Array.from({ length: 305 }, (_, i) => String(i));
    const read = (id: string) => sources[Number(id) % sources.length] as string;
    const seen = vi.fn();
    const records = readRecords(ids, "yaml", read, seen);
    expect(seen).toHaveBeenCalledTimes(ids.length);
    expect(records.map(({ file }) => file)).toEqual(ids);
    for (const { file, data, content } of records) {
        expect(content).toBe(read(file));
        const expected = parseSubformatRecord(content, "yaml");
        expect(data).toEqual(expected);
        expect(Object.keys(data)).toEqual(Object.keys(expected));
    }
});

it("preserves the order of validation, I/O and syntax errors while reading each file once", () => {
    const input = ["first", "missing", "invalid", "big", "last"];
    const errors: string[] = [];
    const read = vi.fn((file: string) => {
        if (file === "missing") throw new Error("unavailable");
        if (file === "invalid") return "key: value\nkey: duplicate\n";
        if (file === "big") return "number: 9007199254740992";
        return `name: ${file}`;
    });
    const validate = ({ name }: Record<string, unknown>) => {
        if (name === "first") throw new Error("schema error");
    };
    const records = readRecords(input, "yaml", read, validate, errors);
    expect(read.mock.calls.map(([file]) => file)).toEqual(input);
    expect(records.map(({ file }) => file)).toEqual(["last"]);
    expect(errors.map((error) => error.split(":")[0])).toEqual(input.slice(0, -1));
    expect(errors[0]).toContain("schema error");
    expect(errors[1]).toContain("unavailable");
    expect(errors[3]).toContain("finite JSON-compatible numbers");
    expect(() => readRecords(["first"], "yaml", read, validate)).toThrow("schema error");
});
