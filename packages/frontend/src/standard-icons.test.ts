import { expect, it } from "vitest";
import { squareSvg } from "../../engine/src/core/icons.js";
import { STANDARD_ICONS } from "./standard-icons.js";

it("offers uniquely named, self-contained SVG page icons", () => {
    const names = STANDARD_ICONS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const { name, svg } of STANDARD_ICONS) {
        expect(name).toMatch(/^[a-z][a-z-]*$/);
        expect(squareSvg(svg), name).toContain('viewBox="0 0 24 24"');
        // Sidebar icons render through <img>, where the page's color is unavailable.
        expect(svg, name).not.toContain("currentColor");
        expect(svg, name).toMatch(/^<!-- @license Lucide .+-->\n<svg xmlns=[^>]*>.+<\/svg>\n$/);
    }
});
