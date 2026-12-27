import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { mapFeatures, readKmz, readMap } from "./data.js";
import { bounds, latitude, northing, track } from "./geometry.js";
import { applyVisibility, kmlOutline } from "./kml.js";

describe("map geometry", () => {
    it("accepts a JSON file containing features and keeps property values as data", async () => {
        const content = readFileSync("dooc-docs/contents/catalog/map/harbor.geojson");
        const items = await readMap(new File([content], "map.json"));
        expect(items.map((item) => item.name)).toEqual([
            "Harbor shuttle",
            "Harbor reserve",
            "West pier",
            "Museum",
            "East pier",
        ]);
        expect(items[0]?.properties.stops).toBe(3);
        expect(items[2]?.shapes[0]?.paths[0]?.[0]).toMatchObject({ lon: 139.784, lat: 35.629 });
    });

    it("preserves polygon holes and separate parts in geometry collections", () => {
        const triangle = [
            [0, 0],
            [0, 10],
            [10, 10],
            [0, 0],
        ];
        const hole = [
            [1, 2],
            [1, 4],
            [2, 4],
            [1, 2],
        ];
        const [feature] = mapFeatures({
            type: "GeometryCollection",
            geometries: [
                { type: "MultiPolygon", coordinates: [[triangle, hole], [triangle]] },
                {
                    type: "MultiPoint",
                    coordinates: [
                        [1, 2],
                        [3, 4],
                    ],
                },
            ],
        });
        expect(feature?.shapes.map((shape) => [shape.kind, shape.paths.length])).toEqual([
            ["Polygon", 2],
            ["Polygon", 1],
            ["Point", 1],
        ]);
    });

    it("fits date-line crossings and does not interpolate disconnected tracks or absent elevations", () => {
        const features = mapFeatures({
            type: "MultiLineString",
            coordinates: [
                [
                    [179, 0, -2],
                    [-180, 0, 0],
                ],
                [
                    [-179, 0, 5],
                    [180, 0],
                    [179, 0, 3],
                ],
            ],
        });
        expect(bounds(features)).toMatchObject({ x: 180, width: 2, wrap: true });
        const first = features[0];
        if (!first) throw new Error("Missing track");
        const result = track(first);
        expect(result.min).toBe(-2);
        expect(result.max).toBe(5);
        expect(result.length).toBeCloseTo(333_585, -1);
        expect(result.profile.map((point) => point.start)).toEqual([true, false, true, true]);
        expect(latitude(northing(55))).toBeCloseTo(55);
        expect(Number.isFinite(northing(-90))).toBe(true);
    });

    it("rejects unrelated JSON and invalid coordinates, and skips null geometries", () => {
        expect(() => mapFeatures({ type: "unrelated" })).toThrow("Unsupported");
        expect(() => mapFeatures({ type: "Point", coordinates: [0, 91] })).toThrow("latitude");
        expect(() => mapFeatures({ type: "Point", coordinates: ["0", 0] })).toThrow("longitude");
        expect(() => mapFeatures({ type: "FeatureCollection", features: [] })).toThrow(
            "no visible",
        );
        expect(
            mapFeatures({
                type: "FeatureCollection",
                features: [
                    { type: "Feature", geometry: null },
                    { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] } },
                ],
            }),
        ).toHaveLength(1);
    });
});

describe("map containers", () => {
    it("uses doc.kml in preference to sidecars and falls back to a nested KML", () => {
        const entries = { "files/path.KML": strToU8("nested"), "icon.png": strToU8("ignored") };
        expect(readKmz(zipSync({ ...entries, "doc.kml": strToU8("main") }))).toBe("main");
        expect(readKmz(zipSync(entries))).toBe("nested");
        expect(() => readKmz(zipSync({ "readme.txt": strToU8("empty") }))).toThrow("no KML");
    });

    it("limits KML expansion before extraction and rejects XML declarations that load resources", async () => {
        const archive = zipSync({ "doc.kml": strToU8("content") });
        // Advertise an oversized entry in the central directory.
        const offset = archive.length - 22 - 46 - "doc.kml".length;
        new DataView(archive.buffer).setUint32(offset + 24, 20 * 1024 * 1024, true);
        expect(() => readKmz(archive)).toThrow("16 MB");
        const xml = '<!DOCTYPE kml SYSTEM "https://example.invalid/remote"><kml/>';
        await expect(readMap(new File([xml], "unsafe.kml"))).rejects.toThrow("declaration");
    });
});

describe("KML contents", () => {
    // The unit runner has no DOM. Model the detached XML fields read by the
    // hierarchy walker. The catalog browser test uses the real DOMParser.
    function element(localName: string, children: Element[] = [], textContent = "") {
        const attributes = new Map<string, string>();
        return {
            localName,
            children,
            textContent,
            setAttribute: (key: string, value: string) => attributes.set(key, value),
            getAttribute: (key: string) => attributes.get(key) ?? null,
        } as unknown as Element;
    }
    const name = (value: string) => element("name", [], value);
    const pin = (lon: number) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, 20] },
    });

    it("keeps nested containers, duplicate names, empty folders and placemarks without geometry", () => {
        const one = element("Placemark", [name("Station")]);
        const two = element("Placemark", [name("Station")]);
        const empty = element("Placemark", [name("No location")]);
        const folder = element("Folder", [name("Rail"), element("open", [], "0"), two]);
        const document = element("Document", [one, empty, folder, element("Folder")]);
        const { tree, leaves } = kmlOutline(element("kml", [document]));
        expect(tree[0]).toMatchObject({ kind: "Document", name: "Document" });
        expect(tree[0]?.children[2]).toMatchObject({ name: "Rail", open: false });
        expect(tree[0]?.children[3]).toMatchObject({ kind: "Folder", children: [] });
        expect([one, empty, two].map((node) => node.getAttribute("id"))).toEqual(["0", "1", "2"]);
        const features = mapFeatures(
            {
                type: "FeatureCollection",
                features: [pin(5), { type: "Feature", geometry: null }, pin(6)],
            },
            leaves,
        );
        expect(leaves.map((node) => node.index)).toEqual([0, undefined, 1]);
        expect(features.map((item) => item.name)).toEqual(["Station", "Station"]);
        expect(tree[0]?.children[2]?.children[0]?.index).toBe(1);
    });

    it("masks descendants without changing their source flags or another preview", () => {
        const hidden = element("visibility", [], "false");
        const folder = element("Folder", [
            element("visibility", [], "0"),
            element("Placemark", [name("Shown")]),
            element("Placemark", [name("Hidden"), hidden]),
        ]);
        const { tree, leaves } = kmlOutline(element("kml", [folder]));
        const features = mapFeatures(
            { type: "FeatureCollection", features: [pin(10), pin(20)] },
            leaves,
        );
        const group = tree[0];
        if (!group) throw new Error("Missing folder");
        expect(applyVisibility(tree, features)).toBe(0);
        expect(features.map((item) => item.hidden)).toEqual([true, true]);
        group.visible = true;
        expect(applyVisibility(tree, features)).toBe(1);
        expect(features.map((item) => item.hidden)).toEqual([false, true]);
        expect(leaves.map((node) => node.visible)).toEqual([true, false]);
        expect(kmlOutline(element("kml", [folder])).tree[0]?.visible).toBe(false);
    });

    it("bounds nesting before conversion and rejects placemarks inside other placemarks", () => {
        let root = element("Placemark");
        for (let i = 0; i < 65; i++) root = element("Folder", [root]);
        expect(() => kmlOutline(element("kml", [root]))).toThrow("64 levels");
        const malformed = element("Placemark", [element("Placemark")]);
        expect(() => kmlOutline(element("kml", [malformed]))).toThrow("placement");
    });
});
