import type { Root } from "mdast";
import { visit } from "unist-util-visit";
import { compute, EngineError, engineEnabled, validateIndices } from "./compute.js";
import { contentLinks, embeddedImages, parseMdast, rustMarkdownSupported } from "./markdown.js";

interface Sources {
    images: string[];
    links: string[];
    embeds: string[];
}

export type ResourceEvent =
    | { type: "code"; line: number; lang?: string | null; meta?: string | null; value: string }
    | { type: "reference"; line: number; url: string; preview: boolean; alt?: string | null };

export interface ResourceScan {
    events: ResourceEvent[];
    direct: number[];
    embeds: number[];
}

export function scanResources(source: string) {
    if (!engineEnabled("resources") || !rustMarkdownSupported(source)) return;
    return compute<ResourceScan[]>("resources", source, undefined, (scans) => {
        const [scan] = scans;
        if (scans.length !== 1 || !scan || !Array.isArray(scan.events))
            throw new EngineError("response", "Invalid resource scan");
        const { events, direct, embeds } = scan;
        validateIndices(direct, events.length);
        validateIndices(embeds, events.length);
        for (const event of events) {
            if (
                !event ||
                !Number.isSafeInteger(event.line) ||
                event.line < 1 ||
                !(event.type === "code"
                    ? typeof event.value === "string" && event.value.length < source.length
                    : event.type === "reference" &&
                      typeof event.url === "string" &&
                      typeof event.preview === "boolean")
            )
                throw new EngineError("response", "Invalid resource event");
        }
        for (const i of embeds) {
            const event = events[i];
            if (event?.type !== "reference" || !event.preview)
                throw new EngineError("response", "Invalid preview reference");
        }
    })?.[0];
}

type Input = string | Root | ResourceScan;
const read = (source: Input) =>
    typeof source === "string" ? (scanResources(source) ?? parseMdast(source)) : source;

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
    return {
        images,
        embeds: embeddedImages(tree).map((image) => image.url),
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
