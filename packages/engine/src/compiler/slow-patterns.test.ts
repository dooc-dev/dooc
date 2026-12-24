import { expect, it } from "vitest";
import { renderDxf } from "../core/dxf.js";
import { assetProse } from "./check-prose.js";
import { assembleDoc } from "./serialize.js";

const long = (text: string) => text.repeat(Math.ceil(200_000 / text.length));

it("handles long repeated input without retrying from every character", () => {
    const start = performance.now();
    expect(assembleDoc(`${long("\n")}a\n\n`)).toBe(`${long("\n")}a\n`);
    for (const text of ["<!--", "<script>", "<script ", "<a", "<"])
        expect(assetProse("page.html", long(text))).toHaveLength(1);
    expect(() =>
        renderDxf(`a${long("\n")}a`, () => {
            throw new Error("Not reached");
        }),
    ).toThrow("Expected an ASCII DXF file");
    // The previous patterns needed tens of seconds for this input.
    expect(performance.now() - start).toBeLessThan(3000);
});

it("keeps prose around complete markup", () => {
    const [segment] =
        assetProse(
            "page.html",
            "<p>One <b>two</b></p><script>1 < 2</script> three <!-- hidden --> four",
        ) ?? [];
    expect(segment?.text.split(/\s+/).filter(Boolean)).toEqual(["One", "two", "three", "four"]);
});
