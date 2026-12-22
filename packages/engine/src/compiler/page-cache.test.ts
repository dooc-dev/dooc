import { expect, it } from "vitest";
import { createPageCache } from "./page-cache.js";

it("keeps only matching manifest bases and isolates late reads and other workspaces", () => {
    const cache = createPageCache<string>();
    const start = cache(
        [
            ["a.md", "book/dooc.yaml"],
            ["b.md", null],
        ],
        "default",
    );
    const a = start("a.md", "book/dooc.yaml");
    const b = start("b.md", null);
    const moved = cache(
        [
            ["b.md", null],
            ["a.md", "dooc.yaml"],
        ],
        "default",
    );
    expect(moved("b.md", null)).toBe(b);
    expect(moved("a.md", "dooc.yaml")).not.toBe(a);
    const without = cache([["a.md", "dooc.yaml"]], "default");
    const retired = moved("b.md", null);
    const restored = cache(
        [
            ["b.md", null],
            ["a.md", "dooc.yaml"],
        ],
        "default",
    );
    expect(restored("b.md", null)).not.toBe(retired);
    expect(restored("a.md", "dooc.yaml")).toBe(without("a.md", "dooc.yaml"));
    expect(cache([["b.md", null]], "changed")("b.md", null)).not.toBe(restored("b.md", null));
    expect(createPageCache<string>()([["b.md", null]], "default")("b.md", null)).not.toBe(b);
});
