import { expect, it } from "vitest";
import { observeEngine } from "./compute.js";
import { applySourceEdits } from "./edits.js";

it("validates and orders edits without sending the document to Rust", () => {
    const source = `🚀\udfff${"x".repeat(1 << 20)}`;
    const calls: number[] = [];
    observeEngine(({ operation, inputBytes }) => {
        if (operation === "edits") calls.push(inputBytes);
    });
    try {
        expect(
            applySourceEdits(source, [
                { from: 3, to: source.length, text: "\ud800" },
                { from: 0, to: 0, text: "b" },
                { from: 0, to: 0, text: "a" },
            ]),
        ).toBe("ab🚀\udfff\ud800");
    } finally {
        observeEngine();
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBeLessThan(200);
    expect(() => applySourceEdits(source, [{ from: 1, to: 4, text: "" }])).toThrow(/position/);
    expect(() =>
        applySourceEdits(source, [
            { from: 2, to: 5, text: "" },
            { from: 3, to: 6, text: "" },
        ]),
    ).toThrow(/position/);
});
