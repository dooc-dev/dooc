import { structuredPatch } from "diff";
import { expect, it } from "vitest";
import { observeEngine } from "../core/compute.js";
import { linePatches } from "./line-patches.js";

it("matches the original line patches on LF, CRLF, repeated lines and partial final lines", () => {
    let seed = 123;
    const next = (n: number) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed % n;
    };
    const values = ["a", "b", "c", "東京", "🚀", "", "b", "\udfff"];
    function text() {
        return Array.from(
            { length: next(26) },
            () => values[next(values.length)] + (next(3) ? "\n" : "\r\n"),
        )
            .join("")
            .slice(0, next(2) ? -1 : undefined);
    }
    const patches = linePatches();
    let results = 0;
    for (let i = 0; i < 300; i++) {
        const [a, b] = [text(), text()];
        patches.add("a", "b", a, b, (hunks) => {
            expect(hunks).toEqual(
                structuredPatch("a", "b", a, b, undefined, undefined, { context: 3 }).hunks,
            );
            results++;
        });
    }
    patches.flush();
    expect(results).toBe(300);
});

it("uses compact Rust requests beyond the old line and file limits", () => {
    const prefix = `${"x".repeat(1 << 20)}\n${"same\n".repeat(7000)}`;
    const patches = linePatches();
    const bytes: number[] = [];
    observeEngine((event) => {
        if (event.operation === "patches") bytes.push(event.inputBytes);
    });
    try {
        const a = `${prefix}old\r\n🚀`;
        const b = `${prefix}new\r\n🚀\n`;
        patches.add("a", "b", a, b, (hunks) => {
            expect(hunks).toEqual(
                structuredPatch("a", "b", a, b, undefined, undefined, { context: 3 }).hunks,
            );
        });
        patches.flush();
    } finally {
        observeEngine();
    }
    expect(bytes).toHaveLength(1);
    expect(bytes[0]).toBeLessThan(32000);
});
