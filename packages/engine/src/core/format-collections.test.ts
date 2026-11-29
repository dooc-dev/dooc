import { expect, it } from "vitest";
import { parse } from "yaml";
import { parseManifest, serializeManifest } from "./content-metadata.js";
import {
    formatReference,
    formatTraits,
    inFormatFolder,
    isFormatSelector,
    matchesFormat,
    parseFormatQuery,
} from "./format-collections.js";

it("selects overlapping semantic traits and nested intersections", () => {
    expect(formatTraits("svg")).toEqual(
        expect.arrayContaining(["media", "images", "diagrams", "codes"]),
    );
    expect(matchesFormat("png", "media/images")).toBe(true);
    expect(matchesFormat("ts", "codes/ts")).toBe(true);
    expect(matchesFormat("ts", "media/ts")).toBe(false);
    expect(formatReference("format/media/images")).toBe("media/images");
    expect(formatReference("assets/logo.svg")).toBeUndefined();
    expect(formatReference("format/media/logo.svg")).toBeUndefined();
    for (const value of ["../media", "media/../images", "png/media", "media/", "/media"])
        expect(isFormatSelector(value)).toBe(false);
});

it("validates grid defaults and retains the existing Subformat query syntax", () => {
    expect(
        parseFormatQuery(
            "view=grid&columns=3&rows=2&folder=assets&filter.traits[contains]=images&sort_by=file",
        ),
    ).toEqual({
        view: "grid",
        columns: 3,
        rows: 2,
        folder: "assets",
        filters: [["traits", "images", "contains"]],
        sort_by: "file",
    });
    for (const query of [
        "view=bogus",
        "columns=0",
        "rows=13",
        "columns=2.5",
        "rows=1&rows=2",
        "folder=../assets",
        "folder=/assets",
        "unknown=yes",
    ])
        expect(() => parseFormatQuery(query)).toThrow();
    expect(inFormatFolder("assets/nested/image.png", "assets")).toBe(true);
    expect(inFormatFolder("assets-other/image.png", "assets")).toBe(false);
});

it("retains trait paths in Format pages without changing extension settings", () => {
    const manifest = parseManifest({ document: { title: "Images", format: "media/images" } });
    expect(manifest.errors).toEqual([]);
    expect(parseManifest(parse(serializeManifest(manifest.tree, manifest)))).toEqual(manifest);
    expect(
        parseManifest({ system: { format: { "media/images": {} } }, document: {} }).errors,
    ).not.toEqual([]);
});
