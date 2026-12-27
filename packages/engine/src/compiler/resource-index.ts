import { flattenTree, isContentPage } from "../core/content-metadata.js";
import { parseFileEmbed } from "../core/file-embed.js";
import { docFile, fileExtension, localFile } from "../core/files.js";
import { formatReference, inFormatFolder } from "../core/format-collections.js";
import { fenceFormat, fileFormat, REFERENCE_LIBRARIES } from "../core/formats.js";
import { type ResourceEvent, resourceEvents } from "../core/markdown-resources.js";
import { isBinaryAsset, isFigureFile, resolvePreviewer } from "../core/previewers.js";
import type { SchemaModel } from "../core/schema-graph.js";
import { subformatReferences } from "../core/subformat-references.js";
import type { SubformatCollection } from "../core/subformats.js";
import { parseTextfileRange } from "../core/textfile.js";
import { markdownResources } from "./dialect.js";
import { rebaseFileLinks } from "./files.js";
import { PROJECT_FONTS_DIR } from "./fonts.js";
import { formatFiles } from "./format-files.js";
import { posix, statSync } from "./host.js";
import {
    assertNotIgnored,
    ignoredFiles,
    localIgnoreMatcher,
    withIgnoredFilesCache,
} from "./ignored-files.js";
import { manifestFile, readManifest, sourceOrigin } from "./manifest.js";
import { readRecords } from "./record-batch.js";
import { readProjectSkills } from "./skills.js";
import {
    type LoadedSubformat,
    loadSubformat,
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
    const skillFolders = (manifest.skills ?? []).map((skill) =>
        posix.join(posix.dirname(manifestFile(root)), posix.dirname(skill), "/"),
    );
    /** Skill files link relative to their own skill folder, following the Agent Skills format. */
    const referenceTarget = (target: string, source: string): string => {
        const folder = skillFolders.find((folder) => source.startsWith(folder));
        const file = folder && posix.join(folder, target);
        return !paths.has(target) && file && file.startsWith(folder) && paths.has(file)
            ? file
            : target;
    };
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
    const scan = (events: ResourceEvent[], file: string, offset = 0): void => {
        events.forEach((node) => {
            const source = { file, line: offset + node.line };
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
                if (language === "callouth") scan(resourceEvents(node.value), file, source.line);
                return;
            }
            if (inlineFolder) return;
            const { url: target, preview } = node;
            if (!target) return;
            if (!/^(?:[a-z][a-z\d+.-]*:|[/#])/i.test(target)) {
                try {
                    const ref = parseFileEmbed(
                        preview ? target : (target.split(/[?#]/)[0] ?? target),
                    );
                    const referencedFile = referenceTarget(ref.file.replace(/^(\.\/)+/, ""), file);
                    if (
                        ref.kind === "toc" ||
                        ref.kind === "link-graph" ||
                        formatReference(referencedFile) !== undefined
                    )
                        return;
                    // Whole models can be binary. The file pass below still indexes text models.
                    if (
                        !preview ||
                        ref.kind !== "textfile" ||
                        (!ref.range &&
                            !ref.embed &&
                            (isBinaryAsset(referencedFile) ||
                                resolvePreviewer(referencedFile) === "dooc-model-viewer"))
                    ) {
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
    // Flush before a different format or source so diagnostics, collected
    // files and code blocks stay in the order of the workspace snapshot.
    let pending: { format: LoadedSubformat; files: string[] } | undefined;
    const flushRecords = () => {
        if (!pending) return;
        const { format, files } = pending;
        const records = readRecords(
            files,
            format.format,
            (file) => {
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
                return content;
            },
            (data) => validateSubformatRecord(format, data),
            result.errors,
        );
        result.subformats.find((item) => item.ext === format.ext)?.records.push(...records);
        pending = undefined;
    };
    for (const file of paths) {
        if (inlineFolder && (!/\.md$/i.test(file) || !inFormatFolder(file, inlineFolder))) continue;
        const format = formats.get(fileExtension(file));
        if (format && recordSubformat(root, manifest, file, domains)) {
            if (inlineFolder) continue;
            if (pending?.format !== format || pending.files.length >= 128) flushRecords();
            pending ??= { format, files: [] };
            pending.files.push(file);
            continue;
        }
        flushRecords();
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
                const events = resourceEvents(inlineFolder ? markdownResources(source) : source);
                scan(events, file);
                if (inlineFolder) continue;
                if (collected.has(file)) documents.set(file, raw);
                for (const ref of subformatReferences(events)) {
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
    flushRecords();
    if (inlineFolder) return result;
    const indexed = new Set(
        result.codeblocks
            .filter((item) => item.inline === false)
            .map((item) => item.reference?.file ?? item.source.file),
    );
    for (const file of collected.keys()) {
        if (indexed.has(file) || isFigureFile(file) || isBinaryAsset(file)) continue;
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
