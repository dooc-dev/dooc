import { readFileSync } from "node:fs";
import { type Layer, writePsdUint8Array } from "ag-psd";
import { describe, expect, it } from "vitest";
import { checkBitmap, layerTree, openPsd } from "./document.js";

describe("Photoshop documents", () => {
    it("keeps the saved composite and nested layer bitmaps encoded in panel order", async () => {
        const bytes = readFileSync("dooc-docs/contents/catalog/psd/landscape.psd");
        const result = await openPsd(new File([bytes], "test.psd"));
        const { document, nodes } = result;
        expect(document.width).toBe(540);
        expect(document.height).toBe(324);
        expect(document.rawCompositeData?.length).toBeGreaterThan(0);
        expect(result).toMatchObject({ layers: 6, groups: 2, hasHidden: true });
        expect(nodes).toHaveLength(1);
        const landscape = nodes[0];
        expect(landscape?.layer).toMatchObject({ name: "Landscape", opened: true });
        expect(landscape?.children?.map(({ layer }) => layer.name)).toEqual([
            "Pines and shoreline",
            "Reflection",
            "Highlands",
            "Atmosphere",
        ]);
        const sky = landscape?.children?.at(-1);
        expect(sky?.layer.opened).toBe(true);
        expect(sky?.children?.map(({ layer }) => layer.name)).toEqual([
            "Sun and stars",
            "Moon study",
            "Sky",
        ]);
        expect(sky?.children?.[1]).toMatchObject({
            layer: { hidden: true, left: 82, top: 36, blendMode: "screen", opacity: 0.8 },
            visibility: "Hidden",
        });
        for (const { layer } of sky?.children ?? []) {
            expect(layer.rawData).toBeDefined();
            expect(layer.canvas).toBeUndefined();
        }
    });

    it("distinguishes a hidden PSB group from its visible child and retains empty groups", async () => {
        const bytes = writePsdUint8Array(
            {
                width: 1,
                height: 1,
                children: [
                    { name: "Empty", children: [] },
                    { name: "Drafts", hidden: true, opened: false, children: [{ name: "Test" }] },
                ],
            },
            { psb: true },
        );
        const { document, nodes } = await openPsd(new File([new Uint8Array(bytes)], "test.psb"));
        expect(document.children?.[0]?.name).toBe("Empty");
        expect(nodes[0]?.layer.opened).toBe(false);
        expect(nodes[0]?.visibility).toBe("Hidden");
        expect(nodes[0]?.children?.[0]).toMatchObject({
            layer: { name: "Test", hidden: false },
            visibility: "Hidden by group",
        });
        expect(nodes[1]?.children).toEqual([]);
    });

    it("bounds the entire stack across groups and the depth of a single branch", () => {
        const many = Array.from({ length: 1000 }, () => ({}));
        expect(() => layerTree([{ children: many }, { children: many }])).toThrow(/too many/i);
        let layer: Layer = {};
        for (let i = 0; i < 65; i++) layer = { children: [layer] };
        expect(() => layerTree([layer])).toThrow(/nested/);
    });

    it("bounds dimensions and decoded byte counts separately", () => {
        expect(() => checkBitmap(4096, 4096)).not.toThrow();
        expect(() => checkBitmap(4096, 4096, 16)).toThrow(/large/);
        expect(() => checkBitmap(1, 8193)).toThrow(/large/);
        expect(() => checkBitmap(0, 10)).toThrow(/pixel/);
    });

    it("reports non-Photoshop input", async () => {
        await expect(openPsd(new File(["invalid"], "test.psd"))).rejects.toThrow(
            /Invalid Photoshop/,
        );
    });
});
