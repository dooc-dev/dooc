import { expect, it } from "vitest";
import { parse, parseDocument } from "yaml";
import { parseManifest, serializeManifest } from "./content-metadata.js";
import { formatViewerSource, formatViewers } from "./format-viewers.js";
import { fenceFormat, migrateCollections, parseCollections } from "./formats.js";

it("round trips per-format viewer sources and resolves browser modules without running them", () => {
    const source = "https://github.com/example/ui/blob/v1/views/one.mjs";
    const folder = "https://github.com/example/ui/tree/main/views/two";
    const raw = "https://raw.githubusercontent.com/example/ui/v1/views/one.mjs";
    const format = {
        csv: { viewer: "dooc:table", folders: ["tables"] },
        json: {
            viewer: "./views/note/",
            inline_viewers: [
                { name: "Summary", svg: "./icons/note.svg", path: source },
                folder,
                { name: "Fields", path: "dooc:record" },
            ],
        },
    };
    const manifest = parseManifest({ system: { format }, document: {} });
    expect(manifest.errors).toEqual([]);
    expect(parse(serializeManifest(manifest.tree, manifest)).system.format).toEqual(format);
    expect(formatViewerSource(raw)).toBe(raw);
    expect(formatViewers(manifest)).toEqual([
        { ext: "csv", inline: false, source: "dooc:table" },
        { ext: "json", inline: false, source: "views/note/viewer.js" },
        { ext: "json", inline: true, name: "Summary", svg: "icons/note.svg", source: raw },
        {
            ext: "json",
            inline: true,
            source: "https://raw.githubusercontent.com/example/ui/main/views/two/viewer.js",
        },
        { ext: "json", inline: true, name: "Fields", source: "dooc:record" },
    ]);
});

it.each([
    { path: "note.js" },
    { name: "  ", path: "note.js" },
    { name: "Missing path" },
    { name: "Summary", path: "../note.js" },
    { name: "Summary", path: "note.js", svg: "note.png" },
    { name: "Summary", path: "note.js", svg: "../note.svg" },
    { name: "Summary", path: "note.js", svg: "https://example.org/note.svg" },
    { name: "Summary", path: "note.js", icon: "note.svg" },
])("rejects malformed named inline viewers %j", (entry) => {
    expect(() => parseCollections({ format: { json: { inline_viewers: [entry] } } })).toThrow(
        "inline_viewers",
    );
});

it.each([
    null,
    1,
    "",
    "../a.js",
    "/a.js",
    "a.ts",
    ".dooc/plugins/a.js",
    "a/../b.js",
    "node_modules/p/a.js",
    "docs.config.mjs",
    "dooc:unknown",
    "file:///x.js",
    "javascript:alert(1)",
    "http://github.com/user/repo/blob/main/a.js",
    "https://github.com/user/repo/main/a.js",
    "https://github.com/user/repo/blob/main/a.js?query",
    "https://github.com/user/repo/blob/main/a.js#x",
    "https://raw.githubusercontent.com.evil.example/u/r/main/a.js",
    "https://user@github.com/u/r/blob/main/a.js",
    "https://raw.githubusercontent.com/u/r/main/%2e%2e/a.js",
    "https://github.com/u/r/blob/main/%2fpath.js",
    "https://github.com/u/r/blob/main/%zz.js",
])("rejects an invalid format viewer %j", (viewer) => {
    expect(() => parseCollections({ format: { note: { viewer } } })).toThrow(
        "system.format.note.viewer",
    );
    expect(() => parseCollections({ format: { note: { inline_viewers: [viewer] } } })).toThrow(
        "inline_viewers",
    );
});

it("parses reference views and format paths with explicit codeblock selection", () => {
    const input = {
        library: ["urls"],
        format: { ts: { codeblock: false, folders: ["src/"], files: ["demo.ts"] }, svg: {} },
    };
    expect(parseCollections(input)).toEqual({
        libraries: ["urls"],
        formats: { ts: { codeblock: false, folders: ["src"], files: ["demo.ts"] }, svg: {} },
    });
    const manifest = parseManifest({
        system: input,
        document: {
            children: [
                { document: { format: "ts", title: "Code" } },
                { document: { library: "urls" } },
            ],
        },
    });
    expect(manifest.errors).toEqual([]);
    const next = parseManifest(parse(serializeManifest(manifest.tree, manifest)));
    expect(next.formats).toEqual(manifest.formats);
    expect(next.libraries).toEqual(["urls"]);
    expect(next.tree).toEqual(manifest.tree);
    expect(fenceFormat("typescript")).toBe("ts");
    expect(fenceFormat("ts")).toBe("ts");
    expect(fenceFormat("")).toBe("text");
});

it.each([
    { library: ["svg"] },
    { library: ["urls", "urls"] },
    { format: { ".svg": {} } },
    { format: { svg: { unknown: true } } },
    { format: { svg: { codeblock: "false" } } },
    { format: { svg: { inline_viewers: "image.js" } } },
    { format: { svg: { inline_viewers: ["image/", "./image/viewer.js"] } } },
    { format: { svg: { inline_viewers: ["image/", { name: "Same", path: "image/viewer.js" }] } } },
    { format: { svg: { files: ["image.png"] } } },
    { format: { ts: { folders: ["../src"] } } },
    { format: { ts: { folders: ["/src"] } } },
    { format: { ts: { folders: ["src", "src/"] } } },
    { format: { ts: { folders: ["src/*"] } } },
    { format: { ts: { files: ["a.ts", "a.ts"] } } },
    { library: { files: ["a.ts"] }, format: { ts: {} } },
])("rejects ambiguous or invalid collection settings: %j", (system) => {
    expect(() => parseCollections(system)).toThrow();
});

it("migrates existing source lists and pages without changing IDs or discarding comments", () => {
    const raw =
        "# Project\nsystem:\n  library:\n    files: # Sources\n      - data.csv # Price list\n      - code.ts\ndocument:\n  children:\n    - document:\n        library: csv # Tables\n        title: Tables\n    - document: {library: urls, title: Links}\n";
    const before = parseManifest(parse(raw));
    expect(before.errors).toEqual([]);
    const yaml = parseDocument(raw);
    expect(migrateCollections(yaml)).toBe(true);
    const next = yaml.toString();
    expect(next).toContain("# Project");
    expect(next).toContain("# Sources");
    expect(next).toContain("# Price list");
    expect(next).toContain("format: csv # Tables");
    expect(parse(next).system).toEqual({
        format: { csv: { files: ["data.csv"] }, ts: { files: ["code.ts"] } },
    });
    expect(parseManifest(parse(next)).tree).toEqual(before.tree);
    expect(migrateCollections(yaml)).toBe(false);
});

it("rejects conflicting page kinds", () => {
    expect(parseManifest({ document: { library: "urls", format: "svg" } }).errors).not.toEqual([]);
    expect(() =>
        migrateCollections(parseDocument("document: {library: svg, format: png}")),
    ).toThrow();
});

it("retains Skills reference pages through serialization and collection migration", () => {
    const yaml = parseDocument(
        "system: {library: [skills]}\ndocument: {library: skills, title: Skills}\n",
    );
    const manifest = parseManifest(yaml.toJSON());
    expect(manifest.errors).toEqual([]);
    expect(manifest.libraries).toEqual(["skills"]);
    expect(manifest.tree[0]).toMatchObject({ library: "skills" });
    expect(parseManifest(parse(serializeManifest(manifest.tree, manifest)))).toEqual(manifest);
    expect(migrateCollections(yaml)).toBe(false);
});

it("handles format keys that shadow object properties without mutating prototypes", () => {
    expect(
        parseCollections({ library: { files: ["entry.constructor", "entry.custom_type"] } })
            .formats,
    ).toEqual({
        constructor: { files: ["entry.constructor"] },
        custom_type: { files: ["entry.custom_type"] },
    });
    expect(() => parseCollections({ library: { files: ["entry.__proto__"] } })).toThrow(
        "Unsupported format extension",
    );
    expect(Object.hasOwn(Object, "files")).toBe(false);
    expect(Object.hasOwn(Object.prototype, "files")).toBe(false);
});
