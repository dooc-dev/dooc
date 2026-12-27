import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { parseManifestText } from "../../packages/engine/src/compiler/manifest.js";
import type { DocNode } from "../../packages/engine/src/core/content-metadata.js";
import { formatIcon, viewerIcon } from "../../packages/engine/src/core/format-icons.js";
import { embeddedImages, parseMdast } from "../../packages/engine/src/core/markdown.js";
import { isOpenApiSource } from "../../packages/engine/src/core/openapi.js";
import { PREVIEWERS, resolvePreviewer } from "../../packages/engine/src/core/previewers.js";
import { CODE_TEMPLATES } from "../../packages/engine/src/core/taxonomy.js";
import { parseFileReference } from "../../packages/engine/src/core/textfile.js";
import { matchesLottie } from "../../packages/frontend/src/file-viewers/lottie/document.js";
import { readMap } from "../../packages/frontend/src/file-viewers/map/data.js";
import { isHandbookSource } from "../../packages/server/src/handbook-sources.js";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const manifest = parseManifestText(read("dooc.yaml"));
const child = (parent: DocNode | undefined, slug: string) => {
    const file = `dooc-docs/contents/md/catalog${slug ? `/${slug}` : ""}.md`;
    const page = parent?.children.find((item) => item.file === file);
    if (!page) throw new Error(`Missing ${file} under ${parent?.title}`);
    const source = read(file);
    const tree = parseMdast(source);
    const embeds = embeddedImages(tree)
        .map(({ url }) => parseFileReference(url))
        .filter(({ range }) => !range?.startsWith("#L"))
        .map(({ file }) => file);
    const fence = (lang: string) => {
        const block = tree.children.find((node) => node.type === "code" && node.lang === lang);
        if (block?.type !== "code") throw new Error(`Missing ${lang} example in ${file}`);
        return block.value;
    };
    const example = (ext: string) => {
        const path = embeds.find((name) => name.endsWith(`.${ext}`));
        if (!path) throw new Error(`Missing .${ext} example in ${file}`);
        return path;
    };
    return { ...page, file, source, embeds, fence, example };
};
const catalog = child(manifest.tree[0], "");

describe("handbook viewer catalog", () => {
    it("assigns an SVG to each format page, including every inline example", () => {
        const check = (page: DocNode) => {
            const file = manifest.files?.icons?.[page.id];
            if (!file) throw new Error(`Missing icon for ${page.title}`);
            expect(isHandbookSource(file)).toBe(true);
            expect(read(file)).toMatch(/^<svg\b/);
            page.children?.forEach(check);
        };
        catalog.children?.forEach(check);
        expect(formatIcon("media/images")).toBe(viewerIcon("image"));
        expect(formatIcon("codes/yml")).toBe(formatIcon("yaml"));
        expect(viewerIcon("constructor")).toBe("");
    });

    it.each(PREVIEWERS)("lists the extensions and embeds a working $id sample", ({
        id,
        extensions,
    }) => {
        const page = child(catalog, id === "dooc-model-viewer" ? "model" : id);
        expect(viewerIcon(id)).toMatch(/^<svg .*aria-hidden="true"/);
        const row = catalog.source.split("\n").find((line) => line.includes(`](${page.file})`));
        expect(row).toBeDefined();
        const listed = [...(row ?? "").matchAll(/`\.([a-z0-9]+)`/g)].map(([, ext]) => ext);
        expect(listed.sort()).toEqual([...extensions].sort());

        for (const file of page.embeds) {
            expect(isHandbookSource(file) && existsSync(new URL(file, root)), file).toBe(true);
        }
        expect(
            page.embeds.some((file) =>
                id === "record" ? file.endsWith(".feature") : resolvePreviewer(file) === id,
            ),
        ).toBe(true);
    });

    it("nests a runnable fence under its corresponding viewer", () => {
        for (const format of Object.keys(CODE_TEMPLATES)) {
            const owner = resolvePreviewer(`inline.${format}`);
            if (!owner) throw new Error(`Missing viewer for ${format}`);
            const page = child(child(catalog, owner), `${format}-inline`);
            expect(page.fence(format)).toBeTruthy();
        }
        expect(child(child(catalog, "record"), "record-inline").fence(".feature")).toBeTruthy();
        expect(child(child(catalog, "code"), "code-inline").fence("typescript")).toBeTruthy();
    });

    it("nests alternate views under their source formats", async () => {
        const code = child(catalog, "code");
        const json = child(code, "json");
        const yaml = child(code, "yaml");
        const animation = child(json, "lottie-json").example("json");
        expect(await matchesLottie(new File([read(animation)], animation))).toBe(true);
        const map = child(json, "geojson-json").fence("json");
        const features = await readMap(new File([map], "inline.json"));
        expect(
            new Set(features.flatMap((feature) => feature.shapes.map((shape) => shape.kind))),
        ).toEqual(new Set(["Point", "LineString", "Polygon"]));
        const inline = child(json, "openapi-json").fence("json");
        expect(isOpenApiSource(inline, "json")).toBe(true);
        const api = read(child(yaml, "openapi-yaml").example("yaml"));
        expect(isOpenApiSource(api, "yaml")).toBe(true);
        expect(JSON.parse(inline)).toEqual(parse(api));
    });

    it("includes a Blender file under 3D models", () => {
        const file = child(child(catalog, "model"), "blend").example("blend");
        expect(existsSync(new URL(file, root))).toBe(true);
    });
});
