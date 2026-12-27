import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { matchesLottie, openLottie } from "./document.js";

const basic = { w: 160, h: 90, fr: 30, ip: 0, op: 90, layers: [] };
const jsonFile = (data: object) => new File([JSON.stringify(data)], "test.json");
const archive = (entries: Record<string, Uint8Array>) =>
    new File([new Uint8Array(zipSync(entries))], "test.lottie");

describe("Lottie source and archives", () => {
    it("only offers matching JSON and leaves unrelated documents alone", async () => {
        expect(await matchesLottie(jsonFile(basic))).toBe(true);
        expect(await matchesLottie(jsonFile({ ...basic, op: 0 }))).toBe(false);
        expect(await matchesLottie(jsonFile({ layers: [] }))).toBe(false);
        expect(await matchesLottie(new File(["{"], "broken.json"))).toBe(false);
    });

    it("loads both catalog animations and starts each replay from fresh source", async () => {
        const bytes = readFileSync("dooc-docs/contents/catalog/lottie/orbit.lottie");
        const file = new File([bytes], "orbit.lottie");
        const { names, load } = await openLottie(file, new AbortController().signal);
        expect(names).toEqual(["Orbit", "Retrograde"]);
        for (const name of names) {
            const source = load(name);
            expect(source.op - source.ip).toBe(120);
            expect(source.layers).not.toBe(load(name).layers);
        }
    });

    it("resolves packaged v1 images locally and honors the initial animation", async () => {
        const manifest = { animations: [{ id: "a" }, { id: "b" }], initial: { animation: "b" } };
        const file = archive({
            "manifest.json": strToU8(JSON.stringify(manifest)),
            "animations/b.json": strToU8(
                JSON.stringify({
                    ...basic,
                    assets: [{ u: "images/", p: "photo.png" }],
                }),
            ),
            "images/photo.png": new Uint8Array([5]),
        });
        const controller = new AbortController();
        try {
            const { names, load } = await openLottie(file, controller.signal);
            expect(names).toEqual(["b", "a"]);
            expect(load("b").assets?.[0]?.p).toMatch(/^blob:/);
            expect(() => load("a")).toThrow(/missing/);
        } finally {
            controller.abort();
        }
    });

    it("prevents the player from requesting external images, segments or styles", async () => {
        const open = async (fields: object) =>
            (await openLottie(jsonFile({ ...basic, ...fields }), new AbortController().signal))
                .load;
        const image = await open({ assets: [{ p: "https://example.com/image.png", e: 1 }] });
        const segments = await open({ segments: [{ time: 2 }] });
        expect(() => image("test.json")).toThrow(/images/);
        expect(() => segments("test.json")).toThrow(/segments/);
        const text = await open({ fonts: { list: [{ fPath: "https://example.com/font.css" }] } });
        expect(text("test.json").fonts?.list[0]).not.toHaveProperty("fPath");
    });

    it("limits the archive directory before extracting data", async () => {
        const file = archive(
            Object.fromEntries(Array.from({ length: 1025 }, (_, i) => [i, new Uint8Array()])),
        );
        await expect(openLottie(file, new AbortController().signal)).rejects.toThrow(/1,024/);
    });

    it("rejects ambiguous archive entries and oversized image declarations", async () => {
        const signal = new AbortController().signal;
        const duplicate = archive({
            "manifest.json": strToU8('{"animations":[{"id":"a"},{"id":"a"}]}'),
        });
        await expect(openLottie(duplicate, signal)).rejects.toThrow(/manifest/);
        const image = { w: 4096, h: 4096, p: "data:image/png;base64,AA==" };
        const source = jsonFile({ ...basic, assets: [image, image] });
        const { load } = await openLottie(source, signal);
        expect(() => load("test.json")).toThrow(/too large/);
    });
});
