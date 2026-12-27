import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Animation, openLottie } from "./document.js";
import { readLayers } from "./layers.js";

const scene: Animation = { w: 100, h: 100, fr: 30, ip: 0, op: 120, layers: [] };
const instance = (refId: string) => ({ ty: 0, refId });

describe("Lottie layer hierarchy", () => {
    it("keeps source order and resolves forward parent links inside each asset instance", () => {
        const source = {
            ...scene,
            layers: [
                { ...instance("disk"), ind: 0, nm: "Blue", sr: 2 },
                { ...instance("disk"), ind: 1, nm: "Green", tm: { k: 42 } },
            ],
            assets: [
                {
                    id: "disk",
                    layers: [
                        { ty: 4, ind: 5, parent: 0, nm: "Edge", hd: true, ip: 5, op: 30, st: -3 },
                        { ty: 3, ind: 0, nm: "Pivot" },
                    ],
                },
            ],
        };
        const original = JSON.stringify(source);
        const [blue, green] = readLayers(source);
        expect(blue?.stretch).toBe(2);
        expect(green?.remapped).toBe(true);
        for (const layer of [blue, green]) {
            const [edge, pivot] = layer?.children ?? [];
            expect(edge).toMatchObject({
                name: "Edge",
                type: "Shape",
                hidden: true,
                inPoint: 5,
                outPoint: 30,
                start: -3,
            });
            expect(pivot?.name).toBe("Pivot");
            expect(edge?.parent).toBe(pivot);
        }
        expect(blue?.children?.[0]?.parent).not.toBe(green?.children?.[0]?.parent);
        expect(JSON.stringify(source)).toBe(original);
    });

    it("retains nested instances in both catalog animations and the standalone JSON", async () => {
        for (const name of ["orbit.json", "orbit.lottie"]) {
            const bytes = readFileSync(`dooc-docs/contents/catalog/lottie/${name}`);
            const file = new File([bytes], name);
            const archive = await openLottie(file, new AbortController().signal);
            for (const id of archive.names) {
                const data = archive.load(id);
                const [planets, sun, orbits] = readLayers(data);
                expect(sun?.name).toBe("Sun");
                expect(orbits?.name).toBe("Orbits");
                const inner = planets?.children?.[0];
                expect(inner?.name).toBe("Inner orbit");
                const trail = inner?.children?.[1];
                expect(trail?.name).toBe("Trail 1");
                expect(trail?.parent?.name).toBe("Planet 1");
                expect(trail?.outPoint).toBe(120);
            }
        }
    });

    it("rejects missing and circular references before the player expands them", () => {
        const bad = (layers: unknown[]) => () => readLayers({ ...scene, layers });
        expect(
            bad([
                { ind: 1, parent: 2 },
                { ind: 2, parent: 1 },
            ]),
        ).toThrow(/Circular/);
        expect(bad([{ ind: 1, parent: 2 }])).toThrow(/Missing/);
        expect(bad([{ ind: 1 }, { ind: 1 }])).toThrow(/Duplicate/);
        expect(bad([instance("absent")])).toThrow(/Missing/);
        const cycle = {
            ...scene,
            assets: [
                { id: "A", layers: [instance("B")] },
                { id: "B", layers: [instance("A")] },
            ],
        };
        expect(() => readLayers({ ...cycle, layers: [instance("A")] })).toThrow(/Circular/);
        expect(() => readLayers({ ...cycle, chars: [{ t: 1, data: { refId: "B" } }] })).toThrow(
            /Circular/,
        );
    });

    it("bounds deep parent chains and nested or repeated compositions", () => {
        const parents = Array.from({ length: 65 }, (_, i) => ({ ind: i, parent: i + 1 }));
        expect(() => readLayers({ ...scene, layers: [...parents, { ind: 65 }] })).toThrow(/deep/);
        const assets = Array.from({ length: 25 }, (_, i) => ({
            id: String(i),
            layers: i ? [instance(String(i - 1))] : [],
        }));
        expect(() => readLayers({ ...scene, assets, layers: [instance("24")] })).toThrow(/deep/);
        const repeated = {
            ...scene,
            layers: Array.from({ length: 65 }, () => instance("disk")),
            assets: [{ id: "disk", layers: Array.from({ length: 64 }, () => ({ ty: 4 })) }],
        };
        expect(() => readLayers(repeated)).toThrow(/4,096/);
    });
});
