// Reads dooc.yaml and source files into validated, in-memory content for the reader and HTML
// bundles. createCompiler caches unchanged files; compileSite performs a one-shot compilation.

import { type Block, type ListItem, type TocEntry, walkBlocks } from "../core/blocks.js";
import { docIdOfFile, flattenTree, isContentPage, pageUrlKind } from "../core/content-metadata.js";
import type { CompiledDoc, FigureEntry, TermEntry } from "../core/content-types.js";
import { formatReference } from "../core/format-collections.js";
import { termMap } from "../core/inline.js";
import { DEFAULT_LANG, isLangTag } from "../core/language.js";
import { missingLibrarySource } from "../core/library-reference.js";
import { contentLinks, type MarkdownPage, parseMdast } from "../core/markdown.js";
import {
    defaultPreviewSettings,
    isBinaryAsset,
    type PreviewSettings,
    parsePreviewSettings,
    resolvePreviewer,
} from "../core/previewers.js";
import { type DocRef, documentRoutes, parseDocLink } from "../core/routing.js";
import { subformatReferences } from "../core/subformat-references.js";
import {
    filterSubformatRecords,
    type SubformatRecord,
    sortSubformatRecords,
    validateSubformatOptions,
} from "../core/subformats.js";
import type { Frontmatter } from "../core/taxonomy.js";
import { isTermFile } from "../core/term-reference.js";
import { isRemoteTextfile } from "../core/textfile.js";
import { readCallout } from "./callouts.js";
import type { ErrorKind } from "./check-types.js";
import { parseContentSource } from "./code-blocks.js";
import { collectRefs, markdownTree, type ParsedDoc, parsePage } from "./dialect.js";
import { figureName, isProjectFigure, loadFigures } from "./figures.js";
import { createSigCache, dirSig, fileSig } from "./file-cache.js";
import { projectFilePath, projectFiles, rebaseFileLinks } from "./files.js";
import { formatCollectionBlock, readFormatCollection } from "./format-collections.js";
import { toBlocks } from "./from-mdast.js";
import { existsSync, join, readdirSync, statSync } from "./host.js";
import { loadIcons, siteIconAssets } from "./icons.js";
import { assertNotIgnored, ignoredFiles, withIgnoredFilesCache } from "./ignored-files.js";
import { contentLanguageCode, isContentLanguage } from "./language-codes.js";
import { siteContentLanguages, translationFile } from "./locales.js";
import { hasContentsSource, manifestFile, readManifest, sourceOrigin } from "./manifest.js";
import { createPageCache } from "./page-cache.js";
import { readRecords } from "./record-batch.js";
import { subformatText } from "./subformat-schema.js";
import {
    loadSubformat,
    recordFiles,
    recordSubformat,
    subformatDirectory,
    subformatIconSvg,
    validateSubformatRecord,
} from "./subformats.js";
import { parseTermSource } from "./terms.js";
import { readTextfile, selectTextfileRange } from "./textfile.js";
import { TextfileUnavailable } from "./textfile-remote.js";
import { siteThemes, themeVariants } from "./theme-variants.js";

export type {
    CompiledDoc,
    FigureEntry,
} from "../core/content-types.js";

/** Authored links, including callout bodies; code examples do not create references. */
const documentLinks = (root: MarkdownPage): { url: string; file: string }[] =>
    contentLinks(root, readCallout).flatMap(({ url }) => {
        try {
            const target = parseDocLink(url);
            return target ? [{ url, file: target.file }] : [];
        } catch {
            return [];
        }
    });

export const collectDocLinks = (body: string): string[] =>
    documentLinks(parseMdast(body)).map(({ url }) => url);

/** Source text and diagnostics for editing. key = CompiledDoc.file. */
export interface DocSource {
    terms: TermEntry[];
    /** Files already discovered during parsing, used by the reader's change watcher. */
    referencedFiles: string[];
    /**
     * Raw text on disk. The editor's initial value and the base for
     * detecting external changes.
     */
    raw: string;
    /** Document metadata from the manifest. */
    frontmatter: Frontmatter | undefined;
    /**
     * For the editor's source-mapping display: each block's start line, relative to the body
     * (same index as CompiledDoc.blocks).
     */
    lines: number[];
    /**
     * This doc's validation errors (dialect + resolution of figures/document links).
     * No file prefix.
     */
    errors: string[];
}

export interface Compiled {
    manifestFile?: string;
    subformats?: import("../core/subformats.js").Subformat[];
    previews: PreviewSettings;
    title?: string;
    icon?: string;
    /** Theme name → site icon from themes/<theme>/<icon file>. */
    iconVariants?: Record<string, string>;
    /** Display order follows dooc.yaml. Invalid sources retain their diagnostics for editing. */
    docs: CompiledDoc[];
    terms: TermEntry[];
    figures: FigureEntry[];
    sources: Map<string, DocSource>;
    /** Errors not tied to a doc (layout convention / manifest / figures / terms). */
    siteErrors: string[];
    /** All errors (siteErrors + each doc's errors with a file prefix). */
    errors: string[];
    /** What is wrong for messages above. A message without an entry is a syntax or layout error. */
    errorKinds: Map<string, ErrorKind>;
    /** Site default language. */
    defaultLang: string;
    contentLanguages?: string[];
    themes?: ("light" | "dark")[];
    accentColor?: string;
}

export interface CompileOptions {
    /** Live readers can request large binary figures separately from the page. */
    inlineFigureLimit?: number;
    /** Network permissions supplied by the host application, never by document metadata. */
    previews?: PreviewSettings;
    /** Selected content language; translations mirror source paths under locales/<locale>/. */
    locale?: string;
    /** Override dooc.yaml's defaultLang for programmatic compilation. */
    defaultLang?: string;
}

export interface DocumentDraft {
    id: string;
    raw: string;
    textfiles?: ReadonlyMap<string, string>;
}

export interface Compiler {
    /**
     * Compiles the whole project, or selected pages with metadata for the remaining tree.
     * Unchanged files hit the cache.
     */
    compile(documentIds?: ReadonlySet<string>, draft?: DocumentDraft): Compiled;
}

/** Site context needed to check a draft's references (document file targets / figures). */
export interface DraftContext {
    previews?: PreviewSettings;
    /** Docs root used to resolve embedded file paths. */
    root?: string;
    /** Unsaved local file contents, used only for draft previews. */
    textfiles?: ReadonlyMap<string, string>;
    /** file = CompiledDoc.file (`content/<id>.md`); used to look up a draft's id / parent. */
    docs: readonly (DocRef & { file: string; toc?: readonly TocEntry[]; title?: string })[];
    /** name → figure (file = `figures/<file>`). */
    figures: { get(name: string): { file: string } | undefined };
    /** Site default language for a draft. Default: DEFAULT_LANG. */
    defaultLang?: string;
}

interface ParsedFile {
    /** Kinds of the messages added while resolving files. */
    errorKinds?: Map<string, ErrorKind>;
    origin?: string;
    raw: string;
    referencedFiles: string[];
    parsed: ParsedDoc<MarkdownPage>;
    blocks: Block[];
    toc: TocEntry[];
    lines: number[];
    refs: CompiledDoc["refs"];
    docLinks: string[];
    /** Visual assets referenced by Markdown links and embeds, relative to the docs root. */
    figureFiles: string[];
}

const parseFile = (
    raw: string,
    previews?: PreviewSettings,
    file?: string,
    origin?: string,
): ParsedFile => {
    const source = rebaseFileLinks(raw, origin);
    const parsed = parsePage(source, previews, file);
    const { blocks, toc, lines } = toBlocks(parsed.root, parsed.source, previews, file, true);
    const refs = collectRefs(parsed.root, previews);
    const figureFiles = refs.figures;
    const links = documentLinks(parsed.root);
    return {
        origin,
        raw,
        referencedFiles: [...refs.textfiles, ...refs.figures, ...refs.terms],
        parsed,
        blocks,
        toc,
        lines,
        refs: {
            figures: figureFiles.map(figureName),
            terms: refs.terms,
            ...(links.length ? { documents: [...new Set(links.map(({ file }) => file))] } : {}),
        },
        figureFiles,
        docLinks: links.map(({ url }) => url),
    };
};

const resolveFiles = (
    f: ParsedFile,
    root?: string,
    textfiles?: ReadonlyMap<string, string>,
    previews?: PreviewSettings,
    themes?: string[],
    manifest = root ? readManifest(root) : undefined,
    mode: "render" | "links" = "render",
): ParsedFile => {
    const callouts =
        mode === "links"
            ? walkBlocks(f.blocks).filter(
                  (b) =>
                      b.type === "code" &&
                      b.lang === "callouth" &&
                      b.filename &&
                      !b.embed &&
                      !b.range &&
                      !isRemoteTextfile(b.filename),
              )
            : undefined;
    if (callouts && !callouts.length) return f;
    if (
        !callouts &&
        !f.refs.terms.length &&
        !walkBlocks(f.blocks).some(
            (b) =>
                b.type === "pageContents" ||
                b.type === "linkGraph" ||
                b.type === "figureRef" ||
                (b.type === "code" && b.filename),
        )
    )
        return f;
    const errors = [...f.parsed.errors];
    const errorKinds = new Map(f.errorKinds);
    const terms = [...f.parsed.terms];
    const termFiles = new Set(f.refs.terms);
    const figureFiles = new Set(f.figureFiles);
    const docLinks = [...f.docLinks];
    const documents = new Set(f.refs.documents);
    const subformats = manifest?.subformats;
    const referencedFiles = new Set(f.referencedFiles);
    const resolveItem = (item: ListItem): ListItem =>
        typeof item === "string"
            ? item
            : "blocks" in item
              ? { blocks: item.blocks.map(resolveBlock) }
              : { ...item, children: item.children.map(resolveItem) };
    const resolveBlock = (b: Block): Block => {
        if (b.type === "pageContents" || b.type === "linkGraph") {
            if (root && manifest && !hasContentsSource(manifest, manifestFile(root), b.file)) {
                const message = missingLibrarySource(
                    b.type === "linkGraph" ? "link-graph" : "toc",
                    b.file,
                );
                errors.push(message);
                errorKinds.set(message, "reference");
            }
            return b;
        }
        const file =
            b.type === "code"
                ? b.filename?.replace(/^(\.\/)+/, "")
                : b.type === "figureRef"
                  ? f.figureFiles.find((file) => figureName(file) === b.name)
                  : undefined;
        let variants: Record<string, string> = {};
        try {
            if (file && root) variants = themeVariants(root, file, themes, manifest);
        } catch (error) {
            errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
        }
        const base = resolveContent(b);
        if (!Object.keys(variants).length) return base;
        return {
            type: "themeVariants",
            default: base,
            variants: Object.fromEntries(
                Object.entries(variants).map(([theme, path]) => {
                    if (b.type === "figureRef") {
                        figureFiles.add(path);
                        return [theme, { ...b, name: figureName(path) }];
                    }
                    return [theme, resolveContent({ ...b, filename: path } as Block)];
                }),
            ),
        };
    };
    const resolveContent = (b: Block): Block => {
        if (b.type === "quote" || b.type === "container")
            return { ...b, blocks: b.blocks.map(resolveBlock) };
        if (b.type === "list") return { ...b, items: b.items.map(resolveItem) };
        if (b.type !== "code" || !b.filename) return b;
        let source: string | undefined;
        let structured = false;
        try {
            if (!root) throw new Error("docs root is required to read text files");
            const selector = formatReference(b.filename);
            if (selector !== undefined) {
                const collection = readFormatCollection(root, selector, b.embed, textfiles);
                for (const record of collection.records) {
                    referencedFiles.add(record.file);
                    if (record.preview?.some((block) => block.type === "figureRef"))
                        figureFiles.add(record.file);
                }
                return formatCollectionBlock(collection, { title: b.alt || selector, ...b.embed });
            }
            const file = b.filename.replace(/^(\.\/)+/, "");
            const schema = subformats?.find((format) => format.schema === file);
            const config =
                b.range === undefined && !isRemoteTextfile(file)
                    ? (schema ??
                      (manifest && recordSubformat(root, manifest, file, previews?.domains)))
                    : undefined;
            structured = !!config;
            // Keep the original bytes. Ranges and records still require text.
            if (
                !config &&
                !b.range &&
                !b.embed &&
                (isBinaryAsset(file) || resolvePreviewer(file) === "dooc-model-viewer")
            ) {
                if (!textfiles?.has(file)) {
                    const path = textfilePath(root, file);
                    assertNotIgnored(root, file);
                    if (!statSync(path).isFile()) throw new Error("expected a regular file");
                }
                return textfiles?.has(file) ? { ...b, viewerDraft: textfiles.get(file) } : b;
            }
            source = selectTextfileRange(
                textfiles?.get(file) ??
                    (config
                        ? subformatText(root, file)
                        : readTextfile(root, b.filename, false, previews?.domains)),
                b.range,
            );
            if (config) {
                const loaded = loadSubformat(root, config, previews?.domains, manifest);
                referencedFiles.add(config.schema);
                validateSubformatOptions(b.embed ?? {}, loaded.fields);
                const files =
                    schema && manifest
                        ? recordFiles(root, manifest, config.ext, previews?.domains)
                        : [file];
                const recordSource = source;
                const reported = errors.length;
                const records = readRecords(
                    files,
                    config.format,
                    (path) => {
                        referencedFiles.add(path);
                        return path === file
                            ? recordSource
                            : (textfiles?.get(path) ?? subformatText(root, path));
                    },
                    (data) => validateSubformatRecord(loaded, data),
                    schema ? errors : undefined,
                );
                for (const message of errors.slice(reported)) errorKinds.set(message, "schema");
                return {
                    ...b,
                    lines: source.split("\n"),
                    embed: {
                        view: schema ? "table" : "card",
                        ...(schema ? { title: b.alt || config.ext } : {}),
                        ...b.embed,
                    },
                    subformat: {
                        ...config,
                        fields: loaded.fields,
                        records: sortSubformatRecords(
                            filterSubformatRecords(records, b.embed ?? {}, loaded.fields),
                            loaded.fields.find(
                                (field) =>
                                    field.name === (b.embed?.sort_by ?? config.layouts?.sort_by),
                            ),
                            (b.embed?.sort_order ?? config.layouts?.sort_order) === "desc",
                        ),
                    },
                };
            }
            if (b.embed)
                throw new Error("Embed parameters require a registered subformat record or schema");
            if (b.lang === "callouth") source = rebaseFileLinks(source, f.origin);
            if (b.lang === "callouth" && b.range === undefined && !isRemoteTextfile(file)) {
                const tree = parseMdast(source);
                for (const link of documentLinks(tree)) {
                    docLinks.push(link.url);
                    documents.add(link.file);
                }
                if (mode === "links") return b;
                const refs = collectRefs(tree);
                for (const file of refs.terms) termFiles.add(file);
                for (const file of refs.figures) figureFiles.add(file);
            }
            const parsed =
                b.range === undefined && !isRemoteTextfile(b.filename)
                    ? parseContentSource(b.lang ?? "", source, b.filename.replace(/^(\.\/)+/, ""))
                    : undefined;
            if (parsed) {
                errors.push(
                    ...parsed.errors.map(
                        (error) => `${b.filename}: L${error.line + 1}: ${error.message}`,
                    ),
                );
                for (const block of parsed.blocks)
                    if (block.type === "term") terms.push(block.entry);
                if (parsed.blocks[0]) {
                    const block = {
                        ...parsed.blocks[0],
                        sourceFile: b.filename,
                        ...(textfiles?.has(file) ? { viewerDraft: textfiles.get(file) } : {}),
                        ...(b.alt ? { alt: b.alt } : {}),
                    };
                    return block.type === "table" && b.tableMode
                        ? { ...block, tableMode: b.tableMode }
                        : block;
                }
            }
            return {
                ...b,
                lines: source.split("\n"),
                ...(textfiles?.has(file) ? { viewerDraft: textfiles.get(file) } : {}),
            };
        } catch (error) {
            if (
                error instanceof TextfileUnavailable ||
                (error as NodeJS.ErrnoException).code === "ENOENT"
            )
                return {
                    ...b,
                    unavailable: error instanceof TextfileUnavailable ? error.reason : "missing",
                };
            if (
                !b.range &&
                !isRemoteTextfile(b.filename) &&
                !resolvePreviewer(b.filename) &&
                error instanceof Error &&
                (error.message === "expected a UTF-8 text file, not binary data" ||
                    (error as NodeJS.ErrnoException).code === "ERR_ENCODING_INVALID_ENCODED_DATA")
            )
                return b;
            const message = `${b.filename}${b.range ?? ""}: ${error instanceof Error ? error.message : error}`;
            errors.push(message);
            if (structured) errorKinds.set(message, "schema");
            return { ...b, lines: source?.split("\n") ?? b.lines };
        }
    };
    const blocks = (callouts ?? f.blocks).map(resolveBlock);
    const refs = documents.size ? { ...f.refs, documents: [...documents] } : f.refs;
    if (callouts) return { ...f, refs };
    for (const file of termFiles) {
        try {
            if (!root) throw new Error("docs root is required to read term files");
            const parsed = parseTermSource(file, textfiles?.get(file) ?? readTextfile(root, file));
            terms.push(...parsed.entries);
            errors.push(
                ...parsed.errors.map((error) => `${file}: L${error.line + 1}: ${error.message}`),
            );
        } catch (error) {
            errors.push(`${file}: ${error instanceof Error ? error.message : error}`);
        }
    }
    return {
        ...f,
        blocks,
        referencedFiles:
            referencedFiles.size === f.referencedFiles.length
                ? f.referencedFiles
                : [...referencedFiles],
        docLinks,
        figureFiles: [...figureFiles],
        refs: {
            ...refs,
            figures: [...figureFiles].map(figureName),
            terms: [
                ...new Set([
                    ...termFiles,
                    ...terms.filter((term) => isTermFile(term.id)).map((term) => term.id),
                ]),
            ],
        },
        parsed: { ...f.parsed, errors, terms },
        errorKinds,
    };
};

const emptySource = (title: string): DocSource => ({
    terms: [],
    referencedFiles: [],
    raw: "",
    frontmatter: { title },
    lines: [],
    errors: [],
});

const toDoc = (
    id: string,
    parent: string | undefined,
    file: string,
    f: ParsedFile | undefined,
    lang: string,
    title: string | undefined,
): CompiledDoc => ({
    id,
    ...(parent == null ? {} : { parent }),
    file,
    // The manifest owns the title; an untitled document shows its file name.
    title: title ?? (file.split("/").pop() ?? file).replace(/\.md$/i, ""),
    lang,
    body: f?.raw ?? "",
    blocks: f?.blocks ?? [],
    toc: f?.toc ?? [],
    refs: f?.refs ?? { figures: [], terms: [] },
});

/** Markdown retained outside the sidebar opens through the project file viewer. */
export const linkedMarkdownFile = (
    root: string,
    file: string,
    fragment?: string,
    textfiles?: ReadonlyMap<string, string>,
): { toc?: readonly TocEntry[] } | undefined => {
    try {
        if (!statSync(projectFilePath(root, file)).isFile()) return;
        if (!fragment) return {};
        const text = textfiles?.get(file) ?? readTextfile(root, file);
        return { toc: toBlocks(parseMdast(text), text).toc };
    } catch {
        return;
    }
};

// One lookup per compilation or draft. A bare link only checks that the file exists.
const documentLookup = ({ docs, root, textfiles }: DraftContext, draft?: CompiledDoc) => {
    const byFile = new Map(docs.map((doc) => [doc.file, doc]));
    if (draft) byFile.set(draft.file, draft);
    const linked = new Map<string, ReturnType<typeof linkedMarkdownFile>>();
    return (file: string, fragment: string) => {
        const target = byFile.get(file);
        const embedded = target && target !== draft && fragment ? textfiles?.get(file) : undefined;
        if (embedded === undefined && (target || !root)) return target;
        const key = fragment ? `${file}#` : file;
        if (!linked.has(key)) {
            if (embedded !== undefined)
                linked.set(key, { toc: toBlocks(parseMdast(embedded), embedded).toc });
            else if (root) linked.set(key, linkedMarkdownFile(root, file, fragment, textfiles));
        }
        return linked.get(key);
    };
};

// Validate the dialect and resolution of visual assets, terms and document links.
const docErrors = (
    f: ParsedFile,
    figures: DraftContext["figures"],
    lookup: ReturnType<typeof documentLookup>,
    kinds?: Map<string, ErrorKind>,
): string[] => {
    const errors = [...f.parsed.errors];
    for (const [message, kind] of f.errorKinds ?? []) kinds?.set(message, kind);
    const unresolved = (message: string) => {
        errors.push(message);
        kinds?.set(message, "reference");
    };
    for (const file of f.figureFiles) {
        if (figures.get(figureName(file))?.file !== file) {
            unresolved(`"${file.replace(/^figures\//, "")}" is not in figures/`);
        }
    }
    for (const url of f.docLinks) {
        const ref = parseDocLink(url);
        const target = ref && lookup(ref.file, ref.fragment);
        if (ref && !target)
            unresolved(`Document link "${url}" is unresolved (check the file path)`);
        else if (
            ref?.fragment &&
            target?.toc &&
            !target.toc.some((heading) => heading.slug === ref.fragment)
        )
            unresolved(`Document link "${url}" refers to a missing heading`);
    }
    return errors;
};

import { docFile } from "../core/files.js";
import { textfilePath } from "./textfile.js";

export const createCompiler = (root: string, options: CompileOptions = {}): Compiler => {
    if (options.locale && !isContentLanguage(options.locale))
        throw new Error("Expected an ISO 639-3 language code");
    const contentDir = join(root, "content");
    const figuresDir = join(root, "figures");
    const pagesForRevision = createPageCache<ParsedFile>();
    const figuresCache = createSigCache<ReturnType<typeof loadFigures>>();

    const compile = (documentIds?: ReadonlySet<string>, draft?: DocumentDraft): Compiled => {
        const manifestPath = join(root, manifestFile(root));
        const manifest = existsSync(manifestPath)
            ? readManifest(root)
            : { tree: [], errors: [`${manifestFile(root)} is required`] };
        const defaultLang = options.defaultLang ?? manifest.defaultLang ?? DEFAULT_LANG;
        if (
            options.locale &&
            manifest.languages &&
            !siteContentLanguages(root, manifest).includes(options.locale)
        )
            throw new Error(`Language ${options.locale} is not declared in dooc.yaml languages`);
        const pages = flattenTree(manifest.tree);
        const themes = siteThemes(root, manifest);
        const paths = projectFiles(root);
        const visualFiles = paths.map(({ path }) => path).filter(isProjectFigure);
        const siteErrors: string[] = [];
        const errorKinds = new Map<string, ErrorKind>();
        if (manifest.licence) {
            try {
                assertNotIgnored(root, manifest.licence);
                if (!statSync(textfilePath(root, manifest.licence)).isFile())
                    throw new Error("expected a regular file");
            } catch (error) {
                siteErrors.push(
                    `${manifestFile(root)}: system.licence ${manifest.licence}: ${error instanceof Error ? error.message : error}`,
                );
            }
        }
        if (!isLangTag(defaultLang)) {
            siteErrors.push("defaultLang must be a BCP 47 language tag");
        }
        const previews = parsePreviewSettings(options.previews ?? defaultPreviewSettings());
        const cachedPage = pagesForRevision(
            pages
                .filter(isContentPage)
                .map(({ id, origin }) => [docFile(id, manifest.files), origin ?? null]),
            JSON.stringify([previews, options.locale]),
        );
        const readSource = (file: string, origin?: string) => {
            const docCache = cachedPage(file, origin ?? null);
            let parsed = docCache.get(textfilePath(root, file), (raw) =>
                parseFile(raw, previews, file, origin),
            );
            let language = defaultLang;
            if (options.locale && options.locale !== contentLanguageCode(defaultLang)) {
                const translation = translationFile(file, options.locale, origin);
                try {
                    const path = textfilePath(root, translation);
                    if (existsSync(path)) {
                        assertNotIgnored(root, translation);
                        parsed = docCache.get(path, (raw) =>
                            parseFile(raw, previews, file, origin),
                        );
                        language = options.locale;
                    }
                } catch (error) {
                    siteErrors.push(`${translation}: ${error}`);
                }
            }
            // The file cache can supply a previously parsed tree to this pass's inline collections.
            markdownTree(parsed.parsed);
            return { parsed, language };
        };
        // Resolve incoming graph links only on demand, including links from external callouts.
        const lazyRefs = (load: () => ParsedFile): CompiledDoc["refs"] => {
            let refs: CompiledDoc["refs"] | undefined;
            return {
                figures: [],
                terms: [],
                get documents() {
                    refs ??= resolveFiles(
                        load(),
                        root,
                        undefined,
                        previews,
                        themes,
                        manifest,
                        "links",
                    ).refs;
                    return refs.documents;
                },
            };
        };
        let title: string | undefined;
        let icon: string | undefined;
        let iconVariants: Record<string, string> | undefined;
        let iconFile: string | undefined;
        const byId = new Map<string, CompiledDoc>();
        const files: { doc: CompiledDoc; parsed: ParsedFile }[] = [];
        const pending = new Map<string, CompiledDoc>();
        const sources = new Map<string, DocSource>();
        if (
            !existsSync(contentDir) &&
            !manifest.files &&
            !pages.some((node) => node.subformat || node.library || node.format)
        ) {
            siteErrors.push(`${contentDir}: content/ is missing`);
        } else {
            const { title: manifestTitle, icon: manifestIcon, errors: manifestErrors } = manifest;
            title =
                manifest.titles?.[options.locale ?? contentLanguageCode(defaultLang)] ??
                manifestTitle;
            iconFile = manifestIcon;
            if (iconFile) {
                try {
                    ({ icon, iconVariants } = siteIconAssets(root, manifest, themes));
                } catch (error) {
                    siteErrors.push(
                        `${manifestFile(root)}: icon ${iconFile}: ${error instanceof Error ? error.message : error}`,
                    );
                }
            }
            siteErrors.push(...manifestErrors);
            // Directly under content/: flat <id>.md files only (no folders).
            const onDisk = new Set<string>();
            const contentEntries = existsSync(contentDir)
                ? readdirSync(contentDir, { withFileTypes: true })
                : [];
            const ignoredContent = ignoredFiles(
                root,
                contentEntries.map((entry) => `content/${entry.name}`),
            );
            for (const entry of contentEntries) {
                if (ignoredContent.has(`content/${entry.name}`)) continue;
                if (entry.name.startsWith(".")) {
                    continue;
                }
                const id = entry.isFile() ? docIdOfFile(entry.name) : undefined;
                if (id == null) {
                    if (manifest.files) continue;
                    siteErrors.push(
                        `content/${entry.name}: only <id>.md (lowercase alphanumerics and hyphens) are allowed directly under content/`,
                    );
                    continue;
                }
                onDisk.add(id);
            }
            // Manifest pre-order is the display order.
            for (const node of pages) {
                if (!isContentPage(node)) continue;
                const { id, parent, title, origin } = node;
                const rel = docFile(id, manifest.files);
                if (rel.startsWith("content/")) {
                    const diskId = docIdOfFile(rel.slice("content/".length));
                    if (diskId) onDisk.delete(diskId);
                }
                let path: string;
                try {
                    path = textfilePath(root, rel);
                    assertNotIgnored(root, rel);
                } catch (error) {
                    siteErrors.push(`${rel}: ${error}`);
                    continue;
                }
                if (!existsSync(path)) {
                    const message = `${rel}: listed in ${manifestFile(root)} but the file is missing`;
                    siteErrors.push(message);
                    errorKinds.set(message, "reference");
                    continue;
                }
                if (documentIds && !documentIds.has(id)) {
                    const doc = toDoc(id, parent, rel, undefined, defaultLang, title);
                    doc.origin = origin;
                    doc.refs = lazyRefs(() => readSource(rel, origin).parsed);
                    byId.set(id, doc);
                    pending.set(rel, doc);
                    sources.set(rel, emptySource(doc.title));
                    continue;
                }
                let { parsed, language } = readSource(rel, origin);
                // Resolve references from the draft itself without changing the disk cache.
                const input = draft?.id === id ? draft : undefined;
                if (input && input.raw !== parsed.raw)
                    parsed = parseFile(input.raw, previews, rel, origin);
                parsed = resolveFiles(parsed, root, input?.textfiles, previews, themes, manifest);
                const doc = toDoc(id, parent, rel, parsed, language, title);
                byId.set(id, doc);
                files.push({ doc, parsed });
            }
            for (const id of onDisk) {
                siteErrors.push(`content/${id}.md: not registered in ${manifestFile(root)}`);
            }
        }

        const referencedFigures = new Set(files.flatMap(({ parsed }) => parsed.figureFiles));
        if (documentIds)
            for (const node of pages)
                if (documentIds.has(node.id) && node.url && pageUrlKind(node.url) === "file")
                    referencedFigures.add(node.url);
        const selectedVisuals = documentIds
            ? visualFiles.filter((file) => referencedFigures.has(file))
            : visualFiles;
        const { figures, errors: figErrors } = figuresCache.get(
            (documentIds ? "selected:" : dirSig(figuresDir)) +
                selectedVisuals
                    .map((file) => `${file}:${fileSig(textfilePath(root, file))}`)
                    .join("|"),
            () =>
                loadFigures(
                    figuresDir,
                    selectedVisuals,
                    documentIds ? referencedFigures : undefined,
                    options.inlineFigureLimit,
                ),
        );
        siteErrors.unshift(...figErrors.filter((error) => error.startsWith("figures/")));
        for (const message of figErrors) errorKinds.set(message, "syntax");
        for (const file of referencedFigures)
            if (!file.startsWith("figures/"))
                siteErrors.push(...figErrors.filter((error) => error.startsWith(`${file}:`)));

        // Read linked headings on demand so selective rendering retains link validation.
        if (pending.size) {
            for (const { doc, parsed } of files)
                for (const url of parsed.docLinks) {
                    const ref = parseDocLink(url);
                    if (!ref?.fragment) continue;
                    if (draft?.id === doc.id && draft.textfiles?.has(ref.file)) continue;
                    const target = pending.get(ref.file);
                    if (!target) continue;
                    const source = readSource(ref.file, target.origin).parsed;
                    target.toc = source.toc;
                    target.refs = lazyRefs(() => source);
                    pending.delete(ref.file);
                }
        }

        // Icons are small, so read them every time (no cache).
        const { icons, errors: iconErrors } = loadIcons(
            root,
            new Set([
                ...byId.keys(),
                ...pages.filter((node) => !isContentPage(node)).map((node) => node.id),
            ]),
            iconFile,
            manifest.files,
            [
                ...Object.values(manifest.themeIcons ?? {}),
                ...(manifest.subformats ?? []).flatMap((format) => format.icon ?? []),
            ],
        );
        siteErrors.push(...iconErrors);
        for (const doc of byId.values()) {
            const icon = icons.get(doc.id);
            if (icon != null) {
                doc.icon = icon;
            }
        }

        const ctx: DraftContext = {
            root,
            docs: [...byId.values()],
            figures: new Map(figures.map((f) => [f.name, f])),
            defaultLang,
        };
        const errors = [...siteErrors];
        const lookup = documentLookup(ctx);
        for (const { doc, parsed } of files) {
            const errs = docErrors(
                parsed,
                ctx.figures,
                draft?.id === doc.id && draft.textfiles?.size
                    ? documentLookup({ ...ctx, textfiles: draft.textfiles }, doc)
                    : lookup,
                errorKinds,
            );
            errors.push(...errs.map((e) => `${doc.file}: ${e}`));
            sources.set(doc.file, {
                terms: parsed.parsed.terms,
                referencedFiles: parsed.referencedFiles,
                raw: parsed.raw,
                frontmatter: { title: doc.title },
                lines: parsed.lines,
                errors: errs,
            });
        }
        const subformatPages = pages.filter((node) => node.subformat);
        const recordReferences = new Map<string, NonNullable<SubformatRecord["references"]>>();
        if (subformatPages.length) {
            const routes = documentRoutes(pages);
            for (const { doc, parsed } of files)
                for (const ref of subformatReferences(parsed.parsed.root)) {
                    const references = recordReferences.get(ref.file) ?? [];
                    references.push({
                        file: doc.file,
                        line: ref.line,
                        href: routes.path(doc.id),
                    });
                    recordReferences.set(ref.file, references);
                }
        }
        for (const node of subformatPages) {
            const config = manifest.subformats?.find((format) => format.ext === node.subformat);
            if (!config) continue;
            const file = `subformat:${config.ext}`;
            const title = node.title ?? config.ext;
            const pageErrors: string[] = [];
            const collection: NonNullable<CompiledDoc["subformat"]> = {
                ...config,
                fields: [],
                records: [],
            };
            try {
                collection.iconSvg = subformatIconSvg(root, config);
            } catch (error) {
                pageErrors.push(`icon: ${error instanceof Error ? error.message : error}`);
            }
            if (!documentIds || documentIds.has(node.id))
                try {
                    assertNotIgnored(root, config.schema);
                    if (!paths.some((file) => file.path === config.schema))
                        throw new Error("Subformat schema is not available in the workspace");
                    const loaded = loadSubformat(root, config, previews.domains, manifest);
                    collection.fields = loaded.fields;
                    collection.template = loaded.template;
                    collection.defaultFolder = subformatDirectory(manifest, config.ext);
                    const records = readRecords(
                        recordFiles(root, manifest, config.ext, previews.domains),
                        config.format,
                        (path) => subformatText(root, path),
                        (data) => validateSubformatRecord(loaded, data),
                        pageErrors,
                    );
                    for (const record of records)
                        collection.records.push({
                            ...record,
                            references: recordReferences.get(record.file) ?? [],
                        });
                } catch (error) {
                    pageErrors.push(
                        `${config.schema}: ${error instanceof Error ? error.message : error}`,
                    );
                }
            byId.set(node.id, {
                id: node.id,
                parent: node.parent,
                title,
                file,
                lang: defaultLang,
                subformat: collection,
                icon: icons.get(node.id),
                body: "",
                blocks: [],
                toc: [],
                refs: { figures: [], terms: [] },
            });
            sources.set(file, { ...emptySource(title), errors: pageErrors });
            errors.push(...pageErrors);
            for (const message of pageErrors) errorKinds.set(message, "schema");
        }
        // Library pages are rendered from the workspace index when shown, not compiled here.
        for (const node of pages) {
            if (!node.library && !node.format) continue;
            const file = node.library ? `library:${node.library}` : `format:${node.format}`;
            const title = node.title ?? node.library ?? node.format ?? "";
            byId.set(node.id, {
                id: node.id,
                parent: node.parent,
                title,
                file,
                lang: defaultLang,
                ...(node.library ? { library: node.library } : { format: node.format }),
                icon: icons.get(node.id),
                body: "",
                blocks: [],
                toc: [],
                refs: { figures: [], terms: [] },
            });
            sources.set(file, emptySource(title));
        }
        const docs: CompiledDoc[] = [];
        for (const node of pages) {
            let doc = byId.get(node.id);
            if (!doc && !isContentPage(node) && !node.subformat && !node.library && !node.format) {
                const file = `page:${node.id}`;
                const pageTitle = node.title ?? (node.root ? title : node.name) ?? "Contents";
                if (node.url && pageUrlKind(node.url) === "file") {
                    try {
                        assertNotIgnored(root, node.url);
                        if (!statSync(textfilePath(root, node.url)).isFile())
                            throw new Error("Expected a regular file");
                    } catch (error) {
                        const message = `${node.url}: ${error instanceof Error ? error.message : error}`;
                        siteErrors.push(message);
                        errors.push(message);
                    }
                }
                doc = {
                    id: node.id,
                    parent: node.parent,
                    file,
                    title: pageTitle,
                    lang: defaultLang,
                    icon: icons.get(node.id),
                    body: "",
                    blocks: [],
                    toc: [],
                    refs: { figures: [], terms: [] },
                };
                const source = emptySource(pageTitle);
                if (node.url && pageUrlKind(node.url) === "file")
                    source.referencedFiles.push(node.url);
                sources.set(file, source);
            }
            if (doc) {
                docs.push(doc);
                Object.assign(doc, {
                    url: node.url,
                    root: node.root,
                    name: node.name,
                    origin: node.origin,
                    included: !!node.resolved,
                });
            }
        }
        if (!docs.length) {
            siteErrors.push(`${contentDir}: no docs`);
            errors.push(`${contentDir}: no docs`);
        }
        return {
            manifestFile: manifestFile(root),
            previews,
            subformats: manifest.subformats,
            ...(manifest.languages ? { contentLanguages: manifest.languages } : {}),
            ...(manifest.themes ? { themes: manifest.themes } : {}),
            ...(manifest.accentColor ? { accentColor: manifest.accentColor } : {}),
            ...(title === undefined ? {} : { title }),
            ...(icon === undefined ? {} : { icon }),
            ...(iconVariants === undefined ? {} : { iconVariants }),
            docs,
            terms: [...termMap(files.flatMap(({ parsed }) => parsed.parsed.terms)).values()],
            figures,
            sources,
            siteErrors,
            errorKinds,
            errors,
            defaultLang,
        };
    };

    return {
        compile: (documentIds, draft) => withIgnoredFilesCache(() => compile(documentIds, draft)),
    };
};

/**
 * Compiles a single unsaved draft (file = `content/<id>.md`) in the site's context.
 * Not cached, since it changes on every keystroke. id / parent are looked up from the ctx.docs
 * entry with the same file ("" for a new doc).
 */
export const compileDraft = (
    ctx: DraftContext,
    file: string,
    raw: string,
): { doc: CompiledDoc; source: DocSource } => {
    const known = ctx.docs.find((d) => d.file === file);
    const previews = ctx.previews;
    const manifest = ctx.root ? readManifest(ctx.root) : undefined;
    const origin = known ? known.origin : manifest && sourceOrigin(manifest, file);
    const parsed = resolveFiles(
        parseFile(raw, previews, file, origin),
        ctx.root,
        ctx.textfiles,
        previews,
        undefined,
        manifest,
    );
    const doc = toDoc(
        known?.id ?? "",
        known?.parent,
        file,
        parsed,
        ctx.defaultLang ?? DEFAULT_LANG,
        known?.title,
    );
    if (known)
        Object.assign(doc, {
            url: known.url,
            root: known.root,
            name: known.name,
            origin: known.origin,
        });
    return {
        doc,
        source: {
            terms: parsed.parsed.terms,
            referencedFiles: parsed.referencedFiles,
            raw,
            frontmatter: { title: doc.title },
            lines: parsed.lines,
            errors: docErrors(parsed, ctx.figures, documentLookup(ctx, doc)),
        },
    };
};

/** One-shot compile (for the build CLI / tests). */
export const compileSite = (root: string, options: CompileOptions = {}): Compiled =>
    createCompiler(root, options).compile();
