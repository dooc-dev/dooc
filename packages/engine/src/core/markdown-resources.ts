import { visit } from "unist-util-visit";
import { compute, EngineError } from "./compute.js";
import {
    contentLinks,
    embeddedImages,
    type MarkdownPage,
    parseMdast,
    rustMarkdownSupported,
} from "./markdown.js";

import { markupImages, markupReferences } from "./markdown-html.js";
import { type ResourceEvent, type ResourceScan, validateScan } from "./resource-scan.js";

export type { ResourceEvent, ResourceScan } from "./resource-scan.js";

interface Sources {
    images: string[];
    links: string[];
    embeds: string[];
}

export function scanResources(source: string) {
    if (!rustMarkdownSupported(source)) return;
    return compute<ResourceScan[]>("resources", source, undefined, (scans) => {
        const [scan] = scans;
        if (scans.length !== 1 || !scan) throw new EngineError("response", "Invalid resource scan");
        validateScan(scan, source);
    })[0];
}

type Input = string | MarkdownPage | ResourceScan;
const read = (source: Input) =>
    typeof source === "string"
        ? (scanResources(source) ?? parseMdast(source))
        : "type" in source && source.type === "plan"
          ? source.scan
          : source;

/** Only callout links escape their fences. The host resolves each URL
 * against the owning manifest and checks its access policy. */
export function dependencyUrls(source: Input): Sources {
    const tree = read(source);
    const images: string[] = [];
    if ("events" in tree) {
        const links: string[] = [];
        const embeds: string[] = [];
        for (const i of tree.direct) {
            const event = tree.events[i] as ResourceEvent;
            if (event.type === "code") {
                if (event.lang === "callouth") links.push(...dependencyUrls(event.value).links);
            } else if (event.preview) images.push(event.url);
            else links.push(event.url);
        }
        for (const i of tree.embeds) {
            const event = tree.events[i];
            if (event?.type === "reference") embeds.push(event.url);
        }
        return { images, links, embeds };
    }
    visit(tree, "image", (image) => {
        images.push(image.url);
    });
    const markup = tree.type === "root" ? markupImages(tree).map((image) => image.url) : [];
    images.push(...markup);
    return {
        images,
        embeds: [...embeddedImages(tree).map((image) => image.url), ...markup],
        links: contentLinks(tree).map((link) => link.url),
    };
}

export function resourceEvents(source: Input): ResourceEvent[] {
    const tree = read(source);
    if ("events" in tree) return tree.events;
    const events: ResourceEvent[] = [];
    const definitions = new Map<string, string>();
    visit(tree, "definition", (node) => {
        definitions.set(node.identifier, node.url);
    });
    visit(tree, (node) => {
        const line = node.position?.start.line ?? 1;
        if (node.type === "code") {
            events.push({
                type: "code",
                line,
                lang: node.lang,
                meta: node.meta,
                value: node.value,
            });
            return;
        }
        if (node.type === "html") {
            for (const { kind, url, alt } of markupReferences(node)) {
                const preview = kind === "image";
                events.push({ type: "reference", line, url, preview, alt: preview ? alt : null });
            }
            return;
        }
        const url =
            node.type === "link" || node.type === "image"
                ? node.url
                : node.type === "linkReference" || node.type === "imageReference"
                  ? definitions.get(node.identifier)
                  : undefined;
        if (url !== undefined) {
            const preview = node.type === "image" || node.type === "imageReference";
            events.push({ type: "reference", line, url, preview, alt: preview ? node.alt : null });
        }
    });
    return events;
}
