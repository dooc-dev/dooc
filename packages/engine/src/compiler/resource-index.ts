import type { Root } from "mdast";
import { visit } from "unist-util-visit";
import { flattenTree, isContentPage } from "../core/content-metadata.js";
import { parseFileEmbed } from "../core/file-embed.js";
import { docFile, fileExtension, localFile } from "../core/files.js";
import { formatReference, inFormatFolder } from "../core/format-collections.js";
import { fenceFormat, fileFormat, REFERENCE_LIBRARIES } from "../core/formats.js";
import { parseMdast } from "../core/markdown.js";
import type { SchemaModel } from "../core/schema-graph.js";
import { subformatReferences } from "../core/subformat-references.js";
import type { SubformatCollection } from "../core/subformats.js";
import { parseTextfileRange } from "../core/textfile.js";
import { markdownTree } from "./dialect.js";
import { rebaseFileLinks } from "./files.js";
import { PROJECT_FONTS_DIR } from "./fonts.js";
import { formatFiles } from "./format-files.js";
import { statSync } from "./host.js";
import {
    assertNotIgnored,
    ignoredFiles,
    localIgnoreMatcher,
    withIgnoredFilesCache,
} from "./ignored-files.js";
import { manifestFile, readManifest, sourceOrigin } from "./manifest.js";
import { readProjectSkills } from "./skills.js";
import {
    type LoadedSubformat,
    loadSubformat,
    parseSubformatRecord,
    recordSubformat,
    subformatDirectory,
    subformatIconSvg,
    subformatRelations,
    validateSubformatRecord,
} from "./subformats.js";
import { parseTermSource } from "./terms.js";
import { readTextfile, selectTextfileRange, textfilePath } from "./textfile.js";

export interface SourceLocation {
    file: string;
    line: number;
}
export interface ResourceIndex {
    codeblocks: {
        language: string;
        format: string;
        caption: string;
        content: string;
        source: SourceLocation;
        reference?: SourceLocation & { range?: string };
        inline?: boolean;
    }[];
    files?: { file: string; format: string; sources: SourceLocation[] }[];
    formats?: string[];
    libraries?: readonly string[];
    urls: { url: string; host: string; sources: SourceLocation[] }[];
    urlPreviews: ResourceIndex["urls"];
    skills: { file: string; name: string; description: string; content: string }[];
    subformats: SubformatCollection[];
    /** Schema references between subformats, drawn like a schemath diagram. */
    relations?: SchemaModel;
    errors: string[];
}

/** Index authored content, or just the inline code blocks in a collection's folder. */
export const resourceIndex = (
    root: string,
    files: readonly string[],
    domains: readonly string[] = [],
    inlineFolder?: string,
): ResourceIndex => withIgnoredFilesCache(() => indexResources(root, files, domains, inlineFolder));

const indexResources = (
    root: string,
    files: readonly string[],
    domains: readonly string[],
    inlineFolder?: string,
): ResourceIndex => {
    const result: ResourceIndex = {
        codeblocks: [],
        urls: [],
        urlPreviews: [],
        skills: [],
        subformats: [],
        errors: [],
    };
    const paths = new Set(files);
    const manifest = readManifest(root);
    if (!inlineFolder && !localIgnoreMatcher(root)) {
        // An index built from an earlier listing has no cached Git answers. Keep the
        // per-read checks too, including checks on the resolved targets of symlinks.
        try {
            ignoredFiles(root, files.filter(localFile));
        } catch {
            // A path inside a submodule can reject the entire batch. Check each read as usual.
        }
    }
    result.errors.push(...manifest.errors);
    result.libraries = manifest.libraries ?? REFERENCE_LIBRARIES;
    if (!inlineFolder && result.libraries.includes("skills") && manifest.skills?.length) {
        try {
            result.skills = readProjectSkills(root).map(({ file, frontmatter, files }) => ({
                file,
                name: frontmatter.name,
                description: frontmatter.description,
                content: files.get("SKILL.md")?.toString("utf8") ?? "",
            }));
        } catch (error) {
            result.errors.push(error instanceof Error ? error.message : String(error));
        }
    }
    const discovered = new Set(Object.keys(manifest.formats ?? {}));
    for (const settings of Object.values(manifest.includedFormats ?? {}))
        for (const format of Object.keys(settings)) discovered.add(format);
    const collected = new Map<string, NonNullable<ResourceIndex["files"]>[number]>();
    const collect = (file: string, source?: SourceLocation): void => {
        if (!paths.has(file)) {
            const path = textfilePath(root, file);
            assertNotIgnored(root, file);
            const settingsFile =
                file === manifestFile(root) ||
                (file.startsWith(`${PROJECT_FONTS_DIR}/`) &&
                    localFile(file.slice(PROJECT_FONTS_DIR.length + 1)));
            if (!settingsFile || !statSync(path, { throwIfNoEntry: false })?.isFile())
                throw new Error(`File is not available in the workspace: ${file}`);
        }
        const item = collected.get(file) ?? { file, format: fileFormat(file), sources: [] };
        if (
            source &&
            !item.sources.some((value) => value.file === source.file && value.line === source.line)
        )
            item.sources.push(source);
        collected.set(file, item);
        discovered.add(item.format);
    };
    const selected = formatFiles(root, manifest, files);
    result.errors.push(...selected.errors.map(({ file, message }) => `${file}: ${message}`));
    for (const file of selected.files) collect(file);
    for (const node of flattenTree(manifest.tree)) {
        if (node.format)
            discovered.add(discovered.has(node.format) ? node.format : fenceFormat(node.format));
        if (isContentPage(node) && paths.has(docFile(node.id, manifest.files)))
            collect(docFile(node.id, manifest.files));
    }
    const formats = new Map<string, LoadedSubformat>();
    for (const config of manifest.subformats ?? []) {
        try {
            if (!paths.has(config.schema))
                throw new Error("Schema is not available in the workspace");
            const loaded = loadSubformat(root, config, domains, manifest);
            formats.set(config.ext, loaded);
            discovered.add(config.ext);
            let iconSvg: string | undefined;
            try {
                iconSvg = subformatIconSvg(root, config);
            } catch {
                // The subformat page reports a broken icon; listings fall back to the default.
            }
            result.subformats.push({
                ...config,
                ...(iconSvg ? { iconSvg } : {}),
                fields: loaded.fields,
                template: loaded.template,
                defaultFolder: subformatDirectory(manifest, config.ext),
                records: [],
            });
        } catch (error) {
            result.errors.push(
                `${config.schema}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    result.relations = subformatRelations(root, result.subformats, domains);
    const urls = new Map<string, ResourceIndex["urls"][number]>();
    const urlPreviews = new Map<string, ResourceIndex["urls"][number]>();
    const references = new Map<string, SourceLocation[]>();
    const validateTerms = (raw: string, source: SourceLocation) => {
        const parsed = parseTermSource(`${source.file}#L${source.line}`, raw);
        result.errors.push(
            ...parsed.errors.map(
                (error) => `${source.file}:L${source.line + error.line}: ${error.message}`,
            ),
        );
    };
    const scan = (tree: Root, file: string, offset = 0): void => {
        const definitions = new Map<string, string>();
        visit(tree, "definition", (node) => {
            definitions.set(node.identifier, node.url);
        });
        visit(tree, (node) => {
            const source = { file, line: offset + (node.position?.start.line ?? 1) };
            if (node.type === "code") {
                const language = node.lang?.toLowerCase() || "text";
                const format = formats.get(language.replace(/^\./, ""));
                const extension = format?.ext ?? fenceFormat(language);
                discovered.add(extension);
                const origin = sourceOrigin(manifest, file);
                const setting =
                    (origin ? manifest.includedFormats?.[origin]?.[extension] : undefined) ??
                    manifest.formats?.[extension];
                if (setting?.codeblock !== false)
                    result.codeblocks.push({
                        language: format?.format ?? language,
                        format: extension,
                        caption: node.meta ?? "",
                        content: node.value,
                        source,
                    });
                if (language === "termth")
                    validateTerms(node.value, { ...source, line: source.line + 1 });
                if (language === "callouth") scan(parseMdast(node.value), file, source.line);
                return;
            }
            if (inlineFolder) return;
            const target =
                node.type === "link" || node.type === "image"
                    ? node.url
                    : node.type === "linkReference" || node.type === "imageReference"
                      ? definitions.get(node.identifier)
                      : undefined;
            if (!target) return;
            const preview = node.type === "image" || node.type === "imageReference";
            if (!/^(?:[a-z][a-z\d+.-]*:|[/#])/i.test(target)) {
                try {
                    const ref = parseFileEmbed(
                        preview ? target : (target.split(/[?#]/)[0] ?? target),
                    );
                    const referencedFile = ref.file.replace(/^(\.\/)+/, "");
                    if (
                        ref.kind === "toc" ||
                        ref.kind === "link-graph" ||
                        formatReference(referencedFile) !== undefined
                    )
                        return;
                    if (!preview || ref.kind !== "textfile") {
                        collect(referencedFile, source);
                        return;
                    }
                    const language = fileFormat(referencedFile);
                    const content = selectTextfileRange(
                        readTextfile(root, referencedFile),
                        ref.range,
                    );
                    collect(referencedFile, source);
                    result.codeblocks.push({
                        language: formats.get(language)?.format ?? language,
                        format: language,
                        inline: false,
                        caption: node.alt ?? "",
                        content,
                        source,
                        reference: {
                            file: referencedFile,
                            line: ref.range ? parseTextfileRange(ref.range)[0] : 1,
                            ...(ref.range ? { range: ref.range } : {}),
                        },
                    });
                } catch (error) {
                    result.errors.push(
                        `${file}:L${source.line}: ${target}: ${error instanceof Error ? error.message : String(error)}`,
                    );
                }
                return;
            }
            try {
                const url = new URL(target);
                if (!["http:", "https:", "mailto:"].includes(url.protocol)) return;
                const entries = preview ? urlPreviews : urls;
                const key = url.href;
                const entry = entries.get(key) ?? {
                    url: key,
                    host: url.host || url.protocol,
                    sources: [],
                };
                entry.sources.push(source);
                entries.set(key, entry);
            } catch {
                // Local paths and anchors are not external URL resources.
            }
        });
    };
    const documents = new Map<string, string>();
    for (const file of paths) {
        if (inlineFolder && (!/\.md$/i.test(file) || !inFormatFolder(file, inlineFolder))) continue;
        const format = formats.get(fileExtension(file));
        if (format && recordSubformat(root, manifest, file, domains)) {
            if (inlineFolder) continue;
            try {
                const content = readTextfile(root, file);
                collect(file);
                result.codeblocks.push({
                    inline: false,
                    language: format.format,
                    format: format.ext,
                    caption: file,
                    content,
                    source: { file, line: 1 },
                });
                const data = parseSubformatRecord(content, format.format);
                validateSubformatRecord(format, data);
                result.subformats
                    .find((item) => item.ext === format.ext)
                    ?.records.push({ file, content, data });
            } catch (error) {
                result.errors.push(
                    `${file}: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
            continue;
        }
        if (!/\.(?:md|termth)$/i.test(file)) continue;
        try {
            const raw = readTextfile(root, file);
            if (/\.termth$/i.test(file)) {
                const source = { file, line: 1 };
                collect(file);
                result.codeblocks.push({
                    inline: false,
                    language: "termth",
                    format: "termth",
                    caption: "",
                    content: raw,
                    source,
                });
                validateTerms(raw, source);
            } else {
                const source = rebaseFileLinks(raw, sourceOrigin(manifest, file));
                // Inline collections can reuse the compiler's trees. A standalone index only
                // needs the original text for its source blocks once the scan is complete.
                const tree = inlineFolder ? markdownTree(source) : parseMdast(source);
                scan(tree, file);
                if (inlineFolder) continue;
                if (collected.has(file)) documents.set(file, raw);
                for (const ref of subformatReferences(tree)) {
                    if (!formats.has(fileExtension(ref.file))) continue;
                    const sources = references.get(ref.file) ?? [];
                    sources.push({ file, line: ref.line });
                    references.set(ref.file, sources);
                }
            }
        } catch (error) {
            result.errors.push(
                `${file}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    if (inlineFolder) return result;
    const indexed = new Set(
        result.codeblocks
            .filter((item) => item.inline === false)
            .map((item) => item.reference?.file ?? item.source.file),
    );
    for (const file of collected.keys()) {
        if (indexed.has(file) || /\.(svg|html|png|webp|gif|mp4|webm|jpe?g|pdf|dxf)$/i.test(file))
            continue;
        try {
            const format = fileFormat(file);
            result.codeblocks.push({
                language: formats.get(format)?.format ?? format,
                format,
                inline: false,
                caption: file,
                content: documents.get(file) ?? readTextfile(root, file),
                source: { file, line: 1 },
            });
        } catch {
            // Binary and unknown formats remain available through their file preview or link.
        }
    }
    result.files = [...collected.values()].sort((a, b) => a.file.localeCompare(b.file));
    result.formats = [...discovered].sort();
    result.urls = result.libraries.includes("urls")
        ? [...urls.values()].sort((a, b) => a.url.localeCompare(b.url))
        : [];
    result.urlPreviews = result.libraries.includes("url-previews")
        ? [...urlPreviews.values()].sort((a, b) => a.url.localeCompare(b.url))
        : [];
    for (const collection of result.subformats)
        for (const record of collection.records)
            record.references = references.get(record.file) ?? [];
    return result;
};
