import type { IncomingMessage, ServerResponse } from "node:http";
// The document application shares rendering and editing routes between Node and browser hosts.
import type { LanguageRegistration } from "shiki/core";
import { offlineAssetMarkup } from "../../engine/src/compiler/asset-references.js";
import { parseContentSource } from "../../engine/src/compiler/code-blocks.js";
import {
    type Compiled,
    compileDraft,
    createCompiler,
    type DocSource,
    type DocumentDraft,
    type DraftContext,
} from "../../engine/src/compiler/compile.js";
import { figureName, loadFigures } from "../../engine/src/compiler/figures.js";
import { createFileCache } from "../../engine/src/compiler/file-cache.js";
import { filesSnapshot, isProjectFile, updateFiles } from "../../engine/src/compiler/files.js";
import { loadProjectFonts, type ProjectFont } from "../../engine/src/compiler/fonts.js";
import {
    formatCollectionBlock,
    readFormatCollection,
} from "../../engine/src/compiler/format-collections.js";
import {
    createHash,
    dirname,
    existsSync,
    join,
    mkdirSync,
    readFileSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "../../engine/src/compiler/host.js";
import {
    ICONS_DIR,
    loadIcons,
    ownsDocIcon,
    projectIcon,
    siteIconAssets,
    squareSvg,
} from "../../engine/src/compiler/icons.js";
import {
    assertNotIgnored,
    ignoredFiles,
    withIgnoredFilesCache,
} from "../../engine/src/compiler/ignored-files.js";
import {
    contentLanguageCode,
    contentLanguages,
    isContentLanguage,
    webLanguage,
} from "../../engine/src/compiler/language-codes.js";
import {
    setDocTranslation,
    siteContentLanguages,
    translationFile,
    translationFiles,
} from "../../engine/src/compiler/locales.js";
import {
    manifestFile,
    readManifest,
    sourceOrigin,
    writeManifest,
} from "../../engine/src/compiler/manifest.js";
import {
    assembleDoc,
    createDocOps,
    isOpError,
    type OpResult,
} from "../../engine/src/compiler/ops.js";
import { isRemoteSourceFile } from "../../engine/src/compiler/remote-manifests.js";
import { rootPageSource } from "../../engine/src/compiler/root-page.js";
import {
    previewSidebarRemoval,
    type RemovalOptions,
    removeSidebarEntry,
    reviewSidebarRemoval,
} from "../../engine/src/compiler/sidebar-removal.js";
import { readProjectSkills } from "../../engine/src/compiler/skills.js";
import {
    compileSubformatSchema,
    recordSubformat,
    subformatIconSvg,
    subformatResponse,
    validateSubformatFile,
} from "../../engine/src/compiler/subformats.js";
import { readTextfile, textfilePath, writeTextfile } from "../../engine/src/compiler/textfile.js";
import { type Block, type TocEntry, walkBlocks } from "../../engine/src/core/blocks.js";
import { selectCodeGrammars, subformatCodeGrammars } from "../../engine/src/core/code-grammars.js";
import {
    docIdOfFile,
    flattenTree,
    isContentPage,
    pageUrlKind,
} from "../../engine/src/core/content-metadata.js";
import type { CompiledDoc, FigureEntry, TermEntry } from "../../engine/src/core/content-types.js";
import { figureFrameHtml, mountFigureFrames } from "../../engine/src/core/figure-frame.js";
import { fileViewFallback, fileViewHtml } from "../../engine/src/core/file-view.js";
import {
    defaultFilePath,
    docIconFile,
    fileExtension,
    isSkillFile,
    manifestDirectory,
    parseFileLayout,
    docFile as sourceDocFile,
    suggestDocFileName,
} from "../../engine/src/core/files.js";
import {
    FORMAT_TRAITS,
    formatSelector,
    matchesFormat,
    parseFormatQuery,
} from "../../engine/src/core/format-collections.js";
import {
    fenceFormat,
    fileFormat,
    isReferenceLibrary,
    REFERENCE_LIBRARIES,
} from "../../engine/src/core/formats.js";
import {
    blocksHtml,
    docHtml,
    escapeHtml,
    pageDownloadButton,
    pageHtmlFilename,
    type RenderCtx,
    resourceDownloadHtml,
    resourcePreviewHtml,
    termsHtml,
} from "../../engine/src/core/html.js";
import {
    FOLDER_ICON_PATH,
    LIBRARY_ICONS,
    LLM_ICON,
    libraryIcon,
    PLUGINS_ICON,
    SUBFORMATS_ICON,
} from "../../engine/src/core/icons.js";
import {
    DEFAULT_LANG,
    isLangTag,
    type LanguageAdapter,
    resolveLanguage,
} from "../../engine/src/core/language.js";
import { ja } from "../../engine/src/core/languages/ja.js";
import { libraryReference, libraryUrl } from "../../engine/src/core/library-reference.js";
import {
    defaultPreviewSettings,
    defaultViewerMap,
    isFigureFile,
    PREVIEWERS,
    type PreviewSettings,
} from "../../engine/src/core/previewers.js";
import {
    ancestorsOf,
    childrenOf,
    docHref,
    docPath,
    resolveDocPath,
    subformatSchemaPath,
} from "../../engine/src/core/routing.js";
import { CODE_LANGS, docDisplayName, type Frontmatter } from "../../engine/src/core/taxonomy.js";
import { isTermFile, termAnchor, termFileUrl } from "../../engine/src/core/term-reference.js";
import { isRemoteTextfile, textfileName } from "../../engine/src/core/textfile.js";
import { mountThemeVariants } from "../../engine/src/core/theme-variants.js";
import { tocUrl } from "../../engine/src/core/toc-library.js";
import { type WorkspaceSource, workspaceLabel } from "../../engine/src/core/workspace.js";
import type * as Tools from "../../server/src/editor-tools.js";
import type * as GitDiff from "../../server/src/git-diff.js";
import type { SiteLanguages } from "../../server/src/languages.js";
import { clientPath, isToolPath } from "../../workspace/src/client-path.js";
import { codeFileResponse } from "../../workspace/src/code-file.js";
import { workspaceFetch } from "../../workspace/src/connection.js";
import { readDownloadFile } from "../../workspace/src/resource-download.js";
import { siteIconResponse } from "../../workspace/src/site-icon.js";
import { siteTitleResponse } from "../../workspace/src/site-title.js";
import { previewTextfiles, textfileResponse } from "../../workspace/src/textfile.js";
import { captureBlockSources } from "./block-source.js";
import { mountBundleNetwork } from "./bundle-network.js";
import { mountContinuousReading } from "./continuous-reading.js";
import { documentDownloadContent, downloadTree } from "./document-download-content.js";
import { mountDocumentLinks } from "./document-links.js";
import { showDialog } from "./edit-dialog.js";
import { deferredFigureHtml, INLINE_FIGURE_LIMIT, mountFigurePreviews } from "./figure-preview.js";
import { type FilePreviewResults, fileReferences } from "./file-references.js";
import { mountFontPickers } from "./font-picker.js";
import { createFontSettings } from "./font-settings.js";
import { GIT_CSS } from "./git-style.js";
import { translate } from "./i18n.js";
import { jsonSchemaHtml } from "./json-schema.js";
import { LAYOUT_STATES, mountLayoutStates, stateOn } from "./layout-state.js";
import { loadPreviewScript } from "./lazy-preview.js";
import { linkGraphHtml } from "./link-graph.js";
import { LINK_GRAPH_CSS } from "./link-graph-style.js";
import { linkGraphScript } from "./link-graph-ui.js";
import { mountLinkPreviews } from "./link-preview.js";
import { focusNavTree } from "./nav-focus.js";
import { readNavigationText, startNavLoading } from "./nav-loading.js";
import { updateNav } from "./nav-update.js";
import { OPENAPI_BUTTON, OPENAPI_CSS, openApiScript } from "./openapi-viewer.js";
import { documentIssues, type PageIssue } from "./page-issues.js";
import { mountPageJump } from "./page-jump.js";
import { PLUGIN_BLOCK_CSS } from "./plugin-style.js";
import {
    DOC_FROM_C,
    DOCS_ICON,
    readerIcon as icon,
    READER_CODE_FRAME_CSS,
    READER_NAV_CSS,
    READER_PROSE_CSS,
    READER_QUOTE_CSS,
    READER_TABLE_CSS,
    readerNavLink,
} from "./reader-parts.js";
import { readingLayout } from "./reading-layout.js";
import { mountPanelResize } from "./resize.js";
import {
    mountDownloadBlock,
    mountResourceDownloads,
    mountResourceExpand,
} from "./resource-download.js";
import {
    formatPageHtml,
    libraryPageHtml,
    resourceIndex,
    resourceLibraryHtml,
    resourceTabs,
} from "./resource-library.js";
import { mountResourceTabs } from "./resource-tab.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";
import {
    mountSearch,
    SEARCH_LABELS,
    type SearchSection,
    searchIndex,
    searchSections,
} from "./search.js";
import { mountSectionFolds } from "./section-fold.js";
import { createSidebarDropPreview } from "./sidebar-drop.js";
import { mountCollapsedSidebarNavigation } from "./sidebar-navigation.js";
import { mountSidebarTooltips } from "./sidebar-tooltips.js";
import { mountTables } from "./table-ui.js";
import { mountTerms } from "./terms-ui.js";
import {
    DARK_C,
    INITIAL_THEME_CSS,
    initializeThemes,
    LIGHT_C,
    mountThemePickers,
} from "./theme-picker.js";
import { mountToc } from "./toc-ui.js";
import { mountVideos } from "./video-ui.js";
import { readWithVisibleRetry } from "./visible-read.js";

const DEFAULT_SITE_LANGUAGES: SiteLanguages = { languages: [ja] };

export type ServeMode = "preview" | "edit";

/**
 * One doc in the reader = a view model combining the compiler's CompiledDoc (rendering) and
 * DocSource (extra info for editing).
 * file is `<id>.md` (= same shape as the save API's file parameter; CompiledDoc.file minus the
 * content/ prefix).
 */
export interface Entry extends Pick<CompiledDoc, "url" | "root" | "name" | "origin" | "included"> {
    id: string;
    subformat?: CompiledDoc["subformat"];
    library?: string;
    format?: string;
    translatedLanguages?: string[];
    /** Parent doc id (omitted = top level). */
    parent?: string;
    file: string;
    sourceFile?: string;
    iconFile?: string;
    frontmatter: Frontmatter | undefined;
    /** Resolved language (front-matter `lang`, else the site default). */
    lang: string;
    /** Source md without the front-matter (the editor's initial value). */
    body: string;
    blocks: Block[];
    toc: TocEntry[];
    /**
     * For the editor's correspondence display: body-relative start line of each block (same
     * index as blocks).
     */
    blockLines: number[];
    /**
     * Full source on disk (including front-matter). Used as the base for the editor's
     * external-change detection.
     */
    raw: string;
    /** Validation errors for this doc (the compiler's DocSource.errors). */
    errors: string[];
    /** Icon for the sidebar (full svg, 1:1). */
    icon?: string;
    /** Names of the figures the body references (Resources' "used in"). */
    figureRefs?: string[];
    termRefs?: string[];
    documentRefs?: string[];
    terms?: TermEntry[];
    referencedFiles?: string[];
}

export interface Site {
    root?: string;
    manifestFile?: string;
    sourceBase?: string;
    subformats?: Compiled["subformats"];
    fonts?: readonly ProjectFont[];
    workspace?: WorkspaceSource;
    filePaths?: readonly string[];
    uploadDirectory?: string;
    previews?: PreviewSettings;
    title?: string;
    icon?: string;
    iconVariants?: Record<string, string>;
    codeLanguages?: string[];
    codeGrammars?: LanguageRegistration[];
    contentLanguage?: string;
    /** Builds read link-only files from their own project root; servers use the docs root. */
    readLinkedFile?: (file: string) => Buffer | undefined;
    download?: "easy" | "normal" | "block";
    downloadClient?: string;
    /** Saved sources may differ from a publication with snapshotted remote embeds. */
    downloadEntries?: Entry[];
    /** Display order (pre-order traversal of the manifest). */
    entries: Entry[];
    ctx: RenderCtx;
    /** Errors not tied to a doc (the compiler's siteErrors). Shown on every page. */
    errors: string[];
    /** Language adapters (docs.config.mjs + built-ins); each doc renders with its own. */
    languages: readonly LanguageAdapter[];
    /** Site default language. */
    defaultLang: string;
    /** Declared site languages, when the manifest restricts the language picker. */
    contentLanguages?: readonly string[];
    themes?: readonly ("light" | "dark")[];
    accentColor?: string;
}

type NavigationEntry = Pick<
    Entry,
    | "id"
    | "url"
    | "root"
    | "name"
    | "origin"
    | "included"
    | "parent"
    | "file"
    | "sourceFile"
    | "frontmatter"
    | "icon"
    | "subformat"
    | "library"
    | "format"
    | "translatedLanguages"
>;
type NavigationSite = Pick<
    Site,
    | "root"
    | "title"
    | "icon"
    | "iconVariants"
    | "accentColor"
    | "workspace"
    | "subformats"
    | "contentLanguage"
    | "themes"
    | "uploadDirectory"
> & { entries: NavigationEntry[] };

export interface PublishOutput {
    asset: (source: string, extension: "html" | "js" | "css" | "json") => string;
    graph?: string;
}

interface PageOpts {
    title: string;
    main: string;
    client?: "loading" | "empty-editor";
    webMcp?: boolean;
    currentId?: string;
    /** Current location among the Resources pages (the part after `/_files`). */
    currentRes?: string;
    /** edit-mode doc pages only: right-panel html + client boot data. */
    aside?: string;
    boot?: unknown;
    /** Published assets are inline unless an output sink is supplied. */
    publish?: {
        graphJs: string;
        codeJs: string;
        openApiJs?: string;
        pages: string;
        first: string;
        network: boolean;
        pluginJs?: string;
        subformatJs?: string;
        downloadData?: string;
        /** Downloaded readers share the compact shell's stylesheet and keep only included search results. */
        selectionSearch?: SearchSection[];
        output?: PublishOutput;
    };
}

type ResourceKind = "markdown" | "figures" | "html" | "icons" | "terms";
interface Resource {
    kind: ResourceKind;
    /** Key within the kind (the end of the route). */
    file: string;
    /** Path relative to the docs root. */
    path: string;
}

/**
 * Boot data for the client (edit-client.ts) — the same shape is passed for the initial render and
 * on doc switch. Insertion happens via the client's in-editor autocomplete (`/` palette), so the
 * candidate data (figures / docs / terms) is passed here, plus blockLines for the correspondence
 * display.
 */
export interface EditorBoot {
    issues?: PageIssue[];
    origin?: string;
    readOnly?: boolean;
    gitBase: string | null;
    filePreviews: FilePreviewResults;
    previews?: PreviewSettings;
    siteTitle?: string;
    siteIcon?: string;
    rootJump?: string;
    workspaceLabel?: string;
    contentLanguage?: string;
    sourceLanguage?: string;
    docLanguage?: string;
    translatedLanguages?: string[];
    /** `<id>.md` (the save API's key). */
    file: string;
    sourceFile?: string;
    /** Resolution key for published URLs. */
    docId: string;
    title: string;
    path: string;
    body: string;
    figures: string[];
    codeLanguages: readonly string[];
    docs: { ref: string; title: string }[];
    terms: TermEntry[];
    blockLines: number[];
    /** Full source on disk (the base for external-change detection). */
    baseRaw: string;
    /** Data URI of the sidebar icon (null if none). */
    icon: string | null;
    /** Site default language (used for lint when the `lang` field is left empty). */
    defaultLang: string;
    /** Language of the CodeMirror content's browser spellcheck (the doc language's adapter). */
    spellcheckLang: string;
}
export interface ApplicationHost {
    scalarJs?(): string | Promise<string>;
    prepareSources?(root: string): Promise<void>;
    frameBlocked?(source: string, parent: string): Promise<boolean | undefined>;
    fontCss(inline: boolean): string;
    downloadFontCss?(): Promise<string>;
    readWorkspaceSource(root: string): WorkspaceSource;
    sourceFileBase(root: string): string | undefined;
    gitBaseBody: typeof GitDiff.gitBaseBody;
    gitBaseText: typeof GitDiff.gitBaseText;
    changedTrackedFiles: typeof GitDiff.changedTrackedFiles;
    setSubformatChanges: typeof GitDiff.setSubformatChanges;
    runCodeTool: typeof Tools.runCodeTool;
    validateCodeTools: typeof Tools.validateCodeTools;
    validateTextfileCode: typeof Tools.validateTextfileCode;
}

export const createDocumentApplication = (root: string, host: ApplicationHost) => {
    let historicalReadOnly = false;
    const {
        fontCss,
        readWorkspaceSource,
        sourceFileBase,
        gitBaseBody,
        gitBaseText,
        setSubformatChanges,
        runCodeTool,
        validateCodeTools,
        validateTextfileCode,
    } = host;

    const CONTENT_PREFIX = "content/";
    const viewerProject = createHash("sha256").update(root).digest("hex");

    const toEntry = (doc: CompiledDoc, source: DocSource): Entry => ({
        id: doc.id,
        url: doc.url,
        root: doc.root,
        name: doc.name,
        origin: doc.origin,
        included: doc.included,
        ...(doc.subformat ? { subformat: doc.subformat } : {}),
        ...(doc.library ? { library: doc.library } : {}),
        ...(doc.format ? { format: doc.format } : {}),
        ...(doc.parent == null ? {} : { parent: doc.parent }),
        file: `${doc.id}.md`,
        sourceFile: doc.file,
        frontmatter: source.frontmatter,
        lang: doc.lang,
        body: doc.body,
        blocks: doc.blocks,
        toc: doc.toc,
        blockLines: source.lines,
        raw: source.raw,
        errors: source.errors,
        ...(doc.icon == null ? {} : { icon: doc.icon }),
        figureRefs: doc.refs.figures,
        termRefs: doc.refs.terms,
        get documentRefs() {
            return doc.refs.documents;
        },
        terms: source.terms,
        referencedFiles: source.referencedFiles,
    });

    // Reuse parsed sources per language. A page preview resolves only the active draft.
    let siteLanguages = DEFAULT_SITE_LANGUAGES;
    const liveCompiler = (previews?: PreviewSettings, locale?: string) =>
        createCompiler(root, { previews, locale, inlineFigureLimit: INLINE_FIGURE_LIMIT });
    let compiler = liveCompiler();
    const layoutCache = createFileCache<string>();
    const ops = createDocOps(root);

    /** Compile result → reader Site (shared by the server's per-request path and one-off publish). */
    const siteFrom = (
        {
            title,
            manifestFile,
            icon,
            iconVariants,
            accentColor,
            docs,
            terms,
            figures,
            sources,
            siteErrors,
            defaultLang,
            previews,
            contentLanguages,
            themes,
            subformats,
        }: Compiled,
        languages: readonly LanguageAdapter[] = DEFAULT_SITE_LANGUAGES.languages,
        code: Pick<SiteLanguages, "codeLanguages" | "codeGrammars"> = {},
    ): Site => {
        const entries = docs.flatMap((doc) => {
            const source = sources.get(doc.file);
            return source ? [toEntry(doc, source)] : [];
        });
        if (!entries.some((entry) => entry.root)) {
            let id = "document-root";
            while (entries.some((entry) => entry.id === id)) id += "-root";
            for (const entry of entries) entry.parent ??= id;
            entries.unshift({
                id,
                root: true,
                url: "",
                file: "",
                frontmatter: { title: title ?? "Contents" },
                lang: defaultLang,
                body: "",
                blocks: [],
                toc: [],
                blockLines: [],
                raw: "",
                errors: [],
            });
        }
        return {
            manifestFile,
            previews,
            subformats,
            codeLanguages: [
                ...new Set([
                    ...(code.codeLanguages ?? CODE_LANGS),
                    ...(subformats ?? []).map(({ ext }) => `.${ext}`),
                ]),
            ],
            codeGrammars: subformatCodeGrammars(code.codeGrammars ?? [], subformats),
            ...(contentLanguages ? { contentLanguages } : {}),
            ...(themes ? { themes } : {}),
            ...(title === undefined ? {} : { title }),
            ...(icon === undefined ? {} : { icon }),
            ...(iconVariants === undefined ? {} : { iconVariants }),
            ...(accentColor ? { accentColor } : {}),
            entries,
            ctx: {
                docLinks: new Map(
                    docs.filter(isContentPage).map((doc) => [doc.file, docHref(docs, doc.id)]),
                ),
                figures: new Map(figures.map((f) => [f.name, f])),
                minimumViewers: previews?.viewers === "minimum",
                terms,
                termLinks: new Map([
                    ...terms.map(
                        (term) =>
                            [
                                term.id,
                                `/_files/terms#${encodeURIComponent(termAnchor(term.id))}`,
                            ] as const,
                    ),
                    ...docs.flatMap((doc) =>
                        doc.blocks.flatMap((block) =>
                            block.type === "term"
                                ? [
                                      [
                                          block.entry.id,
                                          `/${doc.id}#${encodeURIComponent(termAnchor(block.entry.id))}`,
                                      ] as const,
                                  ]
                                : [],
                        ),
                    ),
                ]),
            },
            errors: siteErrors,
            languages,
            defaultLang,
        };
    };

    const localeCompilers = new Map<string, ReturnType<typeof createCompiler>>();
    // Set by startServer; pages hide branch-level Git while it is defined.
    let sharedBranch: string | undefined;
    let editDownloads = false;
    let workspaceSource: WorkspaceSource | undefined;
    let applicationPreviews = defaultPreviewSettings();
    let watchTextfiles: ((files: Iterable<string>) => void) | undefined;
    const watchEntryTextfiles = (entries: readonly Entry[]): void => {
        watchTextfiles?.(
            entries.flatMap((entry) => [
                ...(entry.origin ? [entry.origin] : []),
                ...(isContentPage(entry) ? [entry.sourceFile ?? CONTENT_PREFIX + entry.file] : []),
                ...(entry.referencedFiles ?? []),
            ]),
        );
    };
    const loadSite = (
        locale?: string,
        page?: string | { id: string } | DocumentDraft,
        mode: ServeMode = "preview",
    ): Site =>
        withIgnoredFilesCache(() => {
            const previews = applicationPreviews;
            const manifest = readManifest(root);
            const source = contentLanguageCode(manifest.defaultLang ?? DEFAULT_LANG);
            locale ??= source;
            let selected = compiler;
            if (locale !== source) {
                selected = localeCompilers.get(locale) ?? liveCompiler(previews, locale);
                localeCompilers.set(locale, selected);
            }
            const nodes = flattenTree(manifest.tree);
            const currentId =
                typeof page === "object" ? page.id : resolveDocPath(nodes, page ?? "/");
            const current = nodes.find((node) => node.id === currentId);
            const documentIds =
                page !== undefined &&
                !(typeof page === "string" && page.startsWith("/_")) &&
                !current?.subformat &&
                !current?.library &&
                !current?.format
                    ? new Set(current ? [current.id] : [])
                    : undefined;
            if (documentIds && mode === "edit" && (!current || !isContentPage(current))) {
                const editor = nodes.find(isContentPage);
                if (editor) documentIds.add(editor.id);
            }
            const site = siteFrom(
                selected.compile(
                    documentIds,
                    typeof page === "object" && "raw" in page ? page : undefined,
                ),
                siteLanguages.languages,
                siteLanguages,
            );
            const sourceLanguage = contentLanguageCode(site.defaultLang);
            for (const entry of site.entries) {
                entry.translatedLanguages = [sourceLanguage];
                entry.iconFile = docIconFile(entry.id, manifest.files);
            }
            try {
                const translated = new Set(translationFiles(root));
                for (const language of siteContentLanguages(root, manifest).filter(
                    (language) => language !== sourceLanguage,
                )) {
                    for (const entry of site.entries) {
                        if (!isContentPage(entry)) continue;
                        if (
                            translated.has(
                                translationFile(
                                    sourceDocFile(entry.id, manifest.files),
                                    language,
                                    entry.origin,
                                ),
                            )
                        )
                            entry.translatedLanguages?.push(language);
                    }
                }
            } catch (error) {
                site.errors.push(String(error));
            }
            watchEntryTextfiles(site.entries);
            watchTextfiles?.(
                [manifest.icon, ...Object.values(manifest.themeIcons ?? {})].filter(
                    (file): file is string => !!file,
                ),
            );
            const workspace = workspaceSource ?? readWorkspaceSource(root);
            const subformats = site.entries.flatMap((entry) =>
                entry.subformat ? [entry.subformat] : [],
            );
            const snapshot = manifest.errors.length ? undefined : filesSnapshot(root);
            if (!documentIds && workspace?.protocol === "git" && subformats.length)
                setSubformatChanges(root, subformats, snapshot?.revision);
            const loaded: Site = {
                ...site,
                ctx: {
                    ...site.ctx,
                    figurePreview: deferredFigureHtml,
                    ...(editDownloads
                        ? {
                              downloads: new Map(
                                  (snapshot?.files ?? []).map(({ path }) => [
                                      path,
                                      `/api/download?file=${encodeURIComponent(path)}`,
                                  ]),
                              ),
                          }
                        : {}),
                },
                fonts: loadProjectFonts(root),
                workspace,
                sourceBase: sourceFileBase(root),
                uploadDirectory: manifest.files?.uploadDirectory,
                filePaths: snapshot?.files.map((file) => file.path),
                contentLanguage: locale,
            };
            loaded.ctx.fileView = fileViews(loaded, true);
            return loaded;
        });

    const loadNavigation = (
        locale: string,
        currentId: string | null,
        manifest = readManifest(root),
        outline = false,
    ): NavigationSite =>
        withIgnoredFilesCache(() => {
            const title = manifest.titles?.[locale] ?? manifest.title;
            const nodes = flattenTree(manifest.tree);
            const icons = outline
                ? undefined
                : loadIcons(root, new Set(nodes.map(({ id }) => id)), manifest.icon, manifest.files)
                      .icons;
            const entries: NavigationEntry[] = nodes.map((node) => {
                const format = manifest.subformats?.find(({ ext }) => ext === node.subformat);
                let iconSvg: string | undefined;
                if (format && !outline) {
                    try {
                        iconSvg = subformatIconSvg(root, format);
                    } catch {}
                }
                return {
                    ...node,
                    included: !!node.resolved,
                    file: `${node.id}.md`,
                    sourceFile: isContentPage(node)
                        ? sourceDocFile(node.id, manifest.files)
                        : undefined,
                    frontmatter: {
                        title:
                            node.title ??
                            node.library ??
                            node.format ??
                            node.subformat ??
                            (isContentPage(node)
                                ? (
                                      sourceDocFile(node.id, manifest.files).split("/").pop() ??
                                      node.id
                                  ).replace(/\.md$/i, "")
                                : ((node.root ? title : node.name) ?? "Contents")),
                    },
                    icon: icons?.get(node.id),
                    subformat: format ? { ...format, fields: [], records: [], iconSvg } : undefined,
                };
            });
            if (!entries.some((entry) => entry.root)) {
                let id = "document-root";
                while (entries.some((entry) => entry.id === id)) id += "-root";
                for (const entry of entries) entry.parent ??= id;
                entries.unshift({
                    id,
                    root: true,
                    url: "",
                    file: "",
                    frontmatter: { title: title ?? "Contents" },
                });
            }
            const site = {
                entries,
                title,
                contentLanguage: locale,
                themes: manifest.themes,
                accentColor: manifest.accentColor,
            };
            if (outline) return site;
            const current = entries.find(({ id }) => id === currentId);
            if (current) {
                const source = contentLanguageCode(manifest.defaultLang ?? DEFAULT_LANG);
                const translated = new Set(translationFiles(root));
                current.translatedLanguages = [
                    source,
                    ...siteContentLanguages(root, manifest).filter(
                        (language) =>
                            language !== source &&
                            isContentPage(current) &&
                            translated.has(
                                translationFile(
                                    sourceDocFile(current.id, manifest.files),
                                    language,
                                    current.origin,
                                ),
                            ),
                    ),
                ];
            }
            let siteIcons: ReturnType<typeof siteIconAssets> = {};
            try {
                siteIcons = siteIconAssets(root, manifest);
            } catch {}
            return {
                ...site,
                ...siteIcons,
                subformats: manifest.subformats,
                uploadDirectory: manifest.files?.uploadDirectory,
                workspace: workspaceSource ?? readWorkspaceSource(root),
            };
        });

    const draftContext = (site: Site): DraftContext => ({
        previews: site.previews,
        root: site.root ?? root,
        docs: site.entries.filter(isContentPage).map((e) => ({
            id: e.id,
            url: e.url,
            root: e.root,
            name: e.name,
            origin: e.origin,
            ...(e.parent == null ? {} : { parent: e.parent }),
            file: e.sourceFile ?? CONTENT_PREFIX + e.file,
            toc: e.toc,
            ...(e.frontmatter ? { title: e.frontmatter.title } : {}),
        })),
        figures: site.ctx.figures,
        defaultLang: site.defaultLang,
    });

    // fallbackTitle stands in for the h1 when frontmatter is missing. Each doc renders with its own
    // language's adapter (term ordering) and `<article lang>`.
    const isLinkedEntry = (entry: NavigationEntry): boolean =>
        !!entry.included || !!(entry.url && ["link", "redirect"].includes(pageUrlKind(entry.url)));
    const readingAttributes = (path: string, entry: NavigationEntry): string =>
        `data-reading-path="${escapeHtml(path)}"${entry.origin ? ` data-document-manifest="${escapeHtml(entry.origin)}"` : ""}${entry.url && ["link", "redirect"].includes(pageUrlKind(entry.url)) ? " data-reading-link" : ""}`;
    const docLinks = (site: NavigationSite, html: string): string =>
        html.replace(/href="\/([a-z0-9][a-z0-9-]*)(?=["?#])/g, (whole, id: string) => {
            const entry = site.entries.find((entry) => entry.id === id);
            if (!entry) return whole;
            const jump = docHref(site.entries, id);
            return `${isLinkedEntry(entry) ? "data-document-link " : ""}${/^https?:\/\//i.test(jump) ? `data-jump-url="${escapeHtml(jump)}" ` : ""}href="${escapeHtml(docHref(site.entries, id, true))}`;
        });

    const siteManifest = (site: Site): string =>
        site.manifestFile ?? manifestFile(site.root ?? root);
    const draftLinkGraph =
        (
            site: Site,
            sourceFile?: string,
            documentRefs?: string[],
        ): NonNullable<RenderCtx["linkGraph"]> =>
        (file, title) =>
            linkGraphHtml(site, siteManifest(site), file, title, { sourceFile, documentRefs });

    const pageContext = (site: Site, entry: Entry): RenderCtx => ({
        ...site.ctx,
        pageContents: (file, recursive, title) => contentsLibrary(site, file, recursive, title),
        linkGraph: draftLinkGraph(site, entry.sourceFile, entry.documentRefs),
        terms: entry.terms ?? site.ctx.terms,
        lang: webLanguage(entry.lang),
        language: resolveLanguage(entry.lang, site.languages),
    });

    const offlinePolicy = (split = false): string => {
        const self = split ? "'self' " : "";
        return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${self}'unsafe-inline'; style-src ${self}'unsafe-inline' data:; img-src ${self}data: blob:; media-src ${self}data: blob:; object-src ${self}data:; font-src ${self}data: blob:; frame-src ${self}data: blob:; connect-src ${split ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'">`;
    };

    const standalonePageHtml = (site: Site, entry: Entry, fontStyle?: string): string => {
        const ctx = pageContext(site, entry);
        const body =
            blocksHtml(entry.blocks, { ...ctx, downloads: undefined, figurePreview: undefined }) ||
            (!entry.root && childrenOf(site.entries, entry.id).length
                ? contentsTree(site, entry, true)
                : "");
        const pages = new Map(
            Array.from(site.ctx.docLinks ?? [], ([file, route]) => [route, file]),
        );
        const source = entry.sourceFile ?? CONTENT_PREFIX + entry.file;
        const content = docLinks(site, body).replace(
            /href="(\/[^"#?]*)(#[^"]*)?"/g,
            (original, path: string, hash = "") => {
                const target = pages.get(path);
                if (target === source) return `href="${hash || "#"}"`;
                if (target)
                    return `href="./${encodeURIComponent(pageHtmlFilename(target))}${hash}"`;
                if (path.startsWith("/_files/file/"))
                    return `href="./${path.slice("/_files/file/".length).split(/%2F/i).at(-1)}${hash}"`;
                return original;
            },
        );
        return offlineDocument(
            site,
            content,
            docDisplayName(entry.frontmatter, entry.id),
            ctx.lang ?? "en",
            fontStyle,
        );
    };

    const offlineDocument = (
        site: Site,
        content: string,
        title: string,
        language: string,
        fontStyle?: string,
    ): string => {
        const theme = site.themes?.length === 1 ? site.themes[0] : "auto";
        const accent = site.accentColor
            ? ` style="--project-accent:${escapeHtml(site.accentColor)}"`
            : "";
        const lang = escapeHtml(language);
        const beforePaint = [
            !content || content.includes("data-doc-figure-frame=") ? mountFigureFrames : undefined,
            !content || content.includes("data-theme-variants") ? mountThemeVariants : undefined,
        ]
            .filter((mount) => mount !== undefined)
            .map((mount) => `(${mount.toString()})(document);`)
            .join("\n");
        const mounts = [
            !content || content.includes("data-resource-expand") ? mountResourceExpand : undefined,
            !content || content.includes("data-resource-open-tab") ? mountResourceTabs : undefined,
        ]
            .filter((mount) => mount !== undefined)
            .map((mount) => `(${mount.toString()})(document);`)
            .join("\n");
        const scripts =
            !content || content.includes("data-link-points=")
                ? `${mounts}\n${linkGraphScript()}`
                : mounts;
        return `<!doctype html><html lang="${lang}" data-theme="${theme}"${accent}><head><meta charset="utf-8">${offlinePolicy()}<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title>
<style data-initial-theme>${INITIAL_THEME_CSS}</style>
${beforePaint ? `<script>var __name = (f) => f; ${inlineScript(beforePaint)}</script>` : ""}
<style id="reader-style">${fontStyle === undefined ? "" : fontStyle + CSS}</style>
<style>.codeblk :is(.codecopy, .codefold), .figpop, .dictpop, .dict-toolbar, .data-table-resize, .subformat-embed-toolbar { display: none; }
@media print { main:not(.editor-workspace) { height: auto; overflow: visible; padding-bottom: 0; } }</style>
</head><body><main><article lang="${lang}">${content}</article></main>${scripts ? `<script>var __name = (f) => f; ${inlineScript(scripts)}</script>` : ""}</body></html>`;
    };

    const publicationScalar = (): string => {
        const js = host.scalarJs?.();
        if (typeof js !== "string")
            throw new Error("HTML publication requires a local Scalar bundle");
        return js;
    };

    const embedOpenApiViewer = (html: string, js: string): string =>
        html.replace(
            "</body></html>",
            () =>
                `<script>var __name = (f) => f; ${inlineScript(openApiScript({ js }))}</script></body></html>`,
        );

    const selectionContent = (site: Site, ids: string[], fontStyle?: string | false) => {
        const pages = downloadTree(site);
        const library = (view: string, file: string, recursive: boolean, title?: string) => {
            const target =
                file === siteManifest(site)
                    ? site.entries.find((item) => item.root)
                    : site.entries.find(
                          (item) =>
                              item.sourceFile === file || (item.included && item.origin === file),
                      );
            const graphScope =
                view !== "link-graph" || file === siteManifest(site)
                    ? ""
                    : target?.sourceFile === file
                      ? ` data-focus="${escapeHtml(file)}"`
                      : " data-section";
            return `<section data-download-library="${view}" data-from="${escapeHtml(target?.id ?? "")}"${graphScope} data-recursive="${recursive}">${title ? `<h2>${escapeHtml(title)}</h2>` : ""}</section>`;
        };
        const render = (entry: Entry, files: ReadonlyMap<string, Buffer>): string => {
            const copy = {
                ...site,
                ctx: {
                    ...site.ctx,
                    downloads: undefined,
                    figurePreview: (figure: FigureEntry, cls?: string, label?: string) =>
                        figureFrameHtml(
                            figure.kind === "html" || figure.kind === "svg"
                                ? {
                                      ...figure,
                                      markup: offlineAssetMarkup(figure.markup, figure.file, files),
                                  }
                                : figure,
                            cls,
                            label,
                        ),
                },
            };
            copy.ctx.fileView = fileViews(copy, false);
            const ctx = {
                ...pageContext(copy, entry),
                pageContents: (file: string, recursive: boolean, title?: string) =>
                    library("toc", file, recursive, title),
                linkGraph: (file: string, title?: string) =>
                    library("link-graph", file, true, title),
            };
            const ref = entry.url && libraryReference(entry.url);
            const view = ref ? ref.view : entry.library;
            if (view === "toc" || view === "link-graph")
                return library(
                    view,
                    ref ? ref.file : (entry.origin ?? siteManifest(site)),
                    !ref || ref.view !== "toc" || ref.recursive,
                );
            if (
                (entry.url && pageUrlKind(entry.url) === "link") ||
                entry.url === "redirect:first"
            ) {
                const url = docHref(site.entries, entry.id);
                return `<p><a href="${escapeHtml(url)}">${escapeHtml(docDisplayName(entry.frontmatter, entry.id))}</a></p>`;
            }
            if (
                entry.format ||
                entry.library ||
                entry.subformat ||
                (entry.url && pageUrlKind(entry.url) === "file")
            )
                return entryMain(copy, entry).replace(/^<article[^>]*>|<\/article>$/g, "");
            const terms = ctx.terms.filter((term) => entry.termRefs?.includes(term.id));
            const termLinks = new Map(ctx.termLinks);
            for (const term of terms)
                termLinks.set(term.id, `#${encodeURIComponent(termAnchor(term.id))}`);
            return (
                docLinks(
                    copy,
                    docHtml(
                        entry.frontmatter ?? { title: entry.id },
                        entry.blocks,
                        [],
                        {
                            ...ctx,
                            termLinks,
                            sectionUrl: "",
                            tocTitle: translate(entry.lang, "Contents"),
                        },
                        entry.toc,
                    ).replace(/^<article[^>]*>|<\/article>$/g, ""),
                ) + (terms.length ? termsHtml(terms, ctx.language) : "")
            );
        };
        const rendered = new Map(site.entries.map((entry) => [entry.id, entry]));
        const content = documentDownloadContent(
            site.root ?? root,
            site.downloadEntries ? { ...site, entries: site.downloadEntries } : site,
            pages,
            ids,
            (entry, files) =>
                fontStyle === false ? "" : render(rendered.get(entry.id) ?? entry, files),
            fontStyle === false
                ? ""
                : offlineDocument(
                      site,
                      "",
                      "",
                      webLanguage(site.contentLanguage ?? site.defaultLang),
                      fontStyle,
                  ),
            (file, raw) => {
                const { doc, source } = compileDraft(draftContext(site), file, raw);
                return toEntry(doc, source);
            },
        );
        if (fontStyle !== false && new Set(ids).size > 1) {
            const paths = new Set(
                content.pages.filter((p) => content.parts[p.id]).map((p) => p.path),
            );
            content.readerShell = page(
                "preview",
                {
                    ...site,
                    download: undefined,
                    sourceBase: undefined,
                    ctx: { ...site.ctx, downloads: undefined },
                },
                {
                    title: "",
                    main: "",
                    publish: {
                        graphJs: "",
                        codeJs: "",
                        pages: "",
                        first: "",
                        network: false,
                        selectionSearch: searchIndex(site).filter((section) =>
                            paths.has(section.path),
                        ),
                    },
                },
            );
        }
        return content;
    };

    const renderEntry = (site: Site, entry: Entry, fallbackTitle: string): string => {
        const html = docLinks(
            site,
            docHtml(
                entry.frontmatter ?? ({ title: fallbackTitle } as Frontmatter),
                entry.blocks,
                [...site.errors, ...entry.errors],
                {
                    ...pageContext(site, entry),
                    pageDownload: site.ctx.downloads ? entry.id : undefined,
                    tocTitle: translate(entry.lang, "Contents"),
                    sectionUrl: `${docPath(site.entries, entry.id)}?lang=${encodeURIComponent(site.contentLanguage ?? entry.lang)}`,
                },
                entry.toc,
            ),
        );

        if (!isContentPage(entry)) return html;
        const file = entry.sourceFile ?? CONTENT_PREFIX + entry.file;
        return (
            site.ctx.fileView?.(
                { file, source: entry.raw, origin: entry.origin, page: true },
                html,
            ) ?? html
        );
    };

    /** Compiles one source (unsaved or on disk; file = `<id>.md`) in the site context into an Entry. */
    const draftEntry = (
        site: Site,
        file: string,
        raw: string,
        textfiles?: ReadonlyMap<string, string>,
    ): Entry => {
        const known = site.entries.find((entry) => entry.file === file);
        const { doc, source } = compileDraft(
            { ...draftContext(site), defaultLang: known?.lang ?? site.defaultLang, textfiles },
            known?.sourceFile ?? CONTENT_PREFIX + file,
            raw,
        );
        const entry = toEntry(doc, source);
        watchEntryTextfiles([entry]);
        return entry;
    };

    const editorChecks = (entry: Entry, site: Site) => {
        const results = new Map<string, string[]>();
        const bodyOffset =
            entry.raw.slice(0, entry.raw.length - entry.body.length).split("\n").length - 1;
        const references = fileReferences(entry.body, site.previews, entry.origin);
        for (const { line, file, kind } of references) {
            const errors = results.get(file) ?? [];
            errors.push(
                ...entry.errors.filter((error) => error.startsWith(`L${bodyOffset + line}:`)),
            );
            if (kind === "term") {
                errors.push(...entry.errors.filter((error) => error.startsWith(`${file}:`)));
            } else if (kind === "textfile") {
                errors.push(...entry.errors.filter((error) => error.startsWith(`${file}:`)));
                for (const block of walkBlocks(entry.blocks)) {
                    if (block.type !== "code" || block.filename?.replace(/^(\.\/)+/, "") !== file)
                        continue;
                    if (block.unavailable)
                        errors.push(
                            block.unavailable === "missing"
                                ? "File not found"
                                : "File could not be loaded",
                        );
                    errors.push(
                        ...entry.errors.filter((error) =>
                            error.startsWith(`${block.filename}${block.range ?? ""}:`),
                        ),
                    );
                }
            } else {
                if (site.ctx.figures.get(figureName(file))?.file !== file)
                    errors.push("File not found");
                errors.push(...site.errors.filter((error) => error.startsWith(`${file}:`)));
            }
            results.set(file, [...new Set(errors)]);
        }
        const filePreviews = Object.fromEntries(results);
        return { filePreviews, issues: documentIssues(entry, filePreviews, references) };
    };

    // Render the raw being edited (unsaved draft) to body html — shared by the save / render APIs.
    const entryGitBase = (entry: Entry, site: Site): string | null =>
        site.workspace?.protocol === "git"
            ? gitBaseBody(root, entry.sourceFile ?? CONTENT_PREFIX + entry.file)
            : null;

    const renderDraft = (site: Site, entry: Entry) => ({
        gitBase: entryGitBase(entry, site),
        frontmatter: entry.frontmatter,
        sourceFile: entry.sourceFile,
        origin: entry.origin,
        html: renderEntry(site, entry, ""),
        errors: [...site.errors, ...entry.errors],
        toc: entry.toc,
        blockLines: entry.blockLines,
        ...editorChecks(entry, site),
        previews: site.previews,
    });

    // Render result cache — opening the same doc repeatedly (page GET / nav switch) doesn't re-render.
    // The compiler's cache returns the same blocks reference while disk is unchanged, so check that,
    // plus that the id list (affects document file link resolution) / terms / figures / errors haven't
    // changed. Rebuild if any of them did.
    const renderSignature = (site: Site, entry: Entry): string =>
        JSON.stringify([
            site.ctx.terms,
            site.errors,
            entry.errors,
            entry.frontmatter,
            entry.lang,
            walkBlocks(entry.blocks).some((block) => block.type === "linkGraph")
                ? [
                      site.entries.map((page) => page.documentRefs),
                      site.filePaths?.filter((file) => /\.md$/i.test(file)),
                  ]
                : undefined,
        ]) +
        site.entries
            .map((e) => [
                e.sourceFile ?? CONTENT_PREFIX + e.file,
                docPath(site.entries, e.id),
                e.frontmatter?.title,
                e.url,
                e.icon,
            ])
            .join("\n");

    const entryHtmlCache = new Map<
        string,
        {
            blocks: Block[];
            sig: string;
            figures: RenderCtx["figures"];
            figurePreview: RenderCtx["figurePreview"];
            downloads: RenderCtx["downloads"];
            value: { html: string; errors: string[] };
        }
    >();

    /** Renders only the requested doc, not every doc in site.entries. */
    const renderEntryHtml = (site: Site, entry: Entry): { html: string; errors: string[] } => {
        const reference = entry.url ? libraryReference(entry.url) : undefined;
        const view = reference?.view ?? entry.library;
        if (view === "toc" || view === "link-graph") {
            const manifest = siteManifest(site);
            const file = reference?.file ?? entry.origin ?? manifest;
            const title = docDisplayName(entry.frontmatter, entry.id);
            const body =
                view === "link-graph"
                    ? linkGraphHtml(site, manifest, file, title)
                    : contentsLibrary(
                          site,
                          file,
                          reference?.view === "toc" ? reference.recursive : true,
                          title,
                      );
            return {
                html: `<article class="resource-library${view === "link-graph" ? " link-graph-page" : ""}">${body}</article>`,
                errors: [...site.errors, ...entry.errors],
            };
        }
        if (entry.format)
            return {
                html: `<article class="res-page resource-library">${renderFormatCollection(site, entry.format, "", docDisplayName(entry.frontmatter, entry.id))}</article>`,
                errors: [...site.errors, ...entry.errors],
            };
        if (entry.library) {
            const index = resourceIndex(
                site.root ?? root,
                site.filePaths ?? filesSnapshot(site.root ?? root).files.map((item) => item.path),
                site.previews?.domains,
            );
            return {
                html: `<article class="res-page resource-library subformat-page">${libraryPageHtml(index, entry.library, docDisplayName(entry.frontmatter, entry.id))}</article>`,
                errors: [...site.errors, ...entry.errors],
            };
        }
        if (entry.subformat)
            return {
                html: `<article class="res-page resource-library subformat-page">${resourceLibraryHtml(
                    {
                        codeblocks: [],
                        urls: [],
                        urlPreviews: [],
                        skills: [],
                        subformats: [entry.subformat],
                        errors: [...site.errors, ...entry.errors],
                    },
                    "subformats",
                    docDisplayName(entry.frontmatter, entry.id),
                )}</article>`,
                errors: [...site.errors, ...entry.errors],
            };
        const sig = renderSignature(site, entry);
        const cached = entryHtmlCache.get(entry.file);
        if (
            cached &&
            cached.blocks === entry.blocks &&
            cached.sig === sig &&
            cached.figures === site.ctx.figures &&
            cached.figurePreview === site.ctx.figurePreview &&
            cached.downloads === site.ctx.downloads
        ) {
            return cached.value;
        }
        const value = {
            html: renderEntry(site, entry, entry.id),
            errors: [...site.errors, ...entry.errors],
        };
        entryHtmlCache.set(entry.file, {
            blocks: entry.blocks,
            sig,
            figures: site.ctx.figures,
            figurePreview: site.ctx.figurePreview,
            downloads: site.ctx.downloads,
            value,
        });
        return value;
    };

    /** Compiles + renders one source (its current content on disk) (implements `/api/doc`). */
    const renderDocFile = (
        site: Site,
        file: string,
        raw: string,
    ): {
        gitBase: string | null;
        raw: string;
        frontmatter: Frontmatter | undefined;
        body: string;
        html: string;
        errors: string[];
        toc: TocEntry[];
        blockLines: number[];
        filePreviews: FilePreviewResults;
        issues: PageIssue[];
        previews?: PreviewSettings;
        sourceFile?: string;
        origin?: string;
    } => {
        const entry =
            site.entries.find((item) => item.file === file && item.raw === raw) ??
            draftEntry(site, file, raw);
        return { ...renderDraft(site, entry), raw, body: entry.body };
    };

    /** Response for `GET /api/doc?file=<id>.md` (status + body). mode === "edit" only. */
    const docQueryResponse = (site: Site, file: unknown): { status: number; body: unknown } => {
        const target = resolveContentFile(file);
        if (!target) {
            return { status: 400, body: { error: "file must be <id>.md" } };
        }
        if (!existsSync(target.abs)) {
            return { status: 404, body: { error: `${target.name} not found` } };
        }
        return {
            status: 200,
            body: renderDocFile(
                site,
                target.name,
                site.entries.find((entry) => entry.file === target.name)?.raw ??
                    readFileSync(target.abs, "utf8"),
            ),
        };
    };

    const asString = (v: unknown): string => (typeof v === "string" ? v : "");

    /** Client JSON → Frontmatter (keeps supported fields and drops empty optional values). */
    const sanitizeFrontmatter = (v: unknown): Frontmatter => {
        const o = (typeof v === "object" && v != null ? v : {}) as Record<string, unknown>;
        const lang = asString(o.lang).trim();
        return { title: asString(o.title).trim(), ...(lang ? { lang } : {}) };
    };

    /**
     * Compares the base the editor started from (the disk source the client last read) with the
     * current disk source to tell whether it was rewritten externally (direct edit / git etc.)
     * without the editor knowing.
     * A client that sends no base (no baseRaw) can't be judged, so false (= overwrite).
     */
    const isExternallyModified = (baseRaw: unknown, currentRaw: string): boolean =>
        typeof baseRaw === "string" && baseRaw !== currentRaw;

    /**
     * Validates the write target path — rejects anything other than `<id>.md` (directly under
     * content/), including traversal.
     */
    const resolveContentFile = (
        rel: unknown,
    ): { id: string; name: string; abs: string; file: string } | undefined => {
        const id = typeof rel === "string" ? docIdOfFile(rel) : undefined;
        if (
            flattenTree(readManifest(root).tree).some(
                (node) => node.id === id && !isContentPage(node),
            )
        )
            return undefined;
        const file = id == null ? undefined : sourceDocFile(id, readManifest(root).files);
        return id == null || !file || ignoredFiles(root, [file]).has(file)
            ? undefined
            : {
                  id,
                  name: `${id}.md`,
                  file,
                  abs: textfilePath(root, file),
              };
    };

    // Default for code and editing; browser display settings can override each independently.
    const MONO_FONT = `"UDEV Gothic", monospace`;
    const SANS_FONT = `"IBM Plex Sans JP", -apple-system, "Segoe UI", "Noto Sans JP", sans-serif`;

    // Reader icons (20x20 stroke glyphs).
    const SIDEBAR_ICON = icon(
        '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M8 4v12"/>',
    );
    const CHEVRON_ICON = icon('<path d="M8 5.5 12.5 10 8 14.5"/>', 14);
    const DISCLOSURE_ICON = icon(
        '<path class="nav-chevron-single" d="M8 5.5 12.5 10 8 14.5"/><path class="nav-chevron-double" d="m5.5 4.5 4.5 4.5 4.5-4.5m-9 6 4.5 4.5 4.5-4.5"/>',
        14,
    );
    const GLOBE_ICON = icon(
        '<circle cx="10" cy="10" r="7"/><ellipse cx="10" cy="10" rx="3" ry="7"/><path d="M3 10h14"/>',
    );
    const BOX_ICON = icon(
        '<path d="M3.5 6.5 10 3l6.5 3.5v7L10 17l-6.5-3.5v-7Z"/><path d="M3.5 6.5 10 10l6.5-3.5M10 10v7"/>',
    );
    const STATICS_ICON = icon('<path d="M3 3v14h14M7 13V9m4 4V5m4 8V7"/>');
    const GIT_ICON = icon(
        '<path d="M5.5 6.5v7M14.5 6.5v1a4 4 0 0 1-4 4h-5"/><circle cx="5.5" cy="4.5" r="2"/><circle cx="5.5" cy="15.5" r="2"/><circle cx="14.5" cy="4.5" r="2"/>',
    );
    const STORAGE_ICON = icon(
        '<path d="m3 12 2-8h10l2 8"/><rect x="3" y="12" width="14" height="5" rx="1"/><path d="M13 14.5h1"/>',
    );
    const FOLDER_ICON = icon(`<path d="${FOLDER_ICON_PATH}"/>`);
    const workspaceName = (site: Pick<Site, "workspace">): string =>
        site.workspace?.protocol === "storage" ? workspaceLabel(site.workspace) : "Files";
    const workspaceText = (site: Site): string =>
        `<span${site.workspace?.protocol === "storage" ? "" : ' data-i18n="Files"'}>${escapeHtml(workspaceName(site))}</span>`;
    const workspaceIcon = (site: Pick<Site, "workspace">): string => {
        if (site.workspace?.protocol === "git") return FOLDER_ICON;
        return site.workspace?.icon
            ? svgImg(site.workspace.icon, "nav-icon workspace-icon")
            : STORAGE_ICON;
    };
    const UPLOAD_ICON = icon(
        '<path d="M11.5 3H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6.5L11.5 3Z"/><path d="M11.5 3v3.5H15M10 14V9M7.8 11.2 10 9l2.2 2.2"/>',
        24,
    );
    const svgDataUri = (svg: string): string =>
        `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
    /**
     * Full svg → <img> (data URI; inline svgs would let the ids / styles of multiple icons collide,
     * so each is confined to an img).
     */
    const svgImg = (svg: string, cls: string): string => {
        const uri = svgDataUri(svg);
        const img = `<img class="${cls}" alt="" src="${uri}">`;
        return cls.includes("doc-icon") ? `<span class="doc-icon-frame">${img}</span>` : img;
    };
    const GEAR_ICON = icon(
        '<path d="M4 6h7M15 6h1M4 14h1M9 14h7"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
        16,
    );
    const DELETE_ICON = icon(
        '<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6M8.7 9v4M11.3 9v4"/>',
        15,
    );
    const PLUS_ICON = icon('<path d="M10 4.5v11M4.5 10h11"/>', 15);
    const THEME_ICONS = {
        "": icon(
            '<circle cx="10" cy="10" r="6.5"/><path d="M10 3.5a6.5 6.5 0 0 0 0 13Z" fill="currentColor" stroke="none"/>',
        ),
        light: icon(
            '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.6v1.8M10 15.6v1.8M2.6 10h1.8M15.6 10h1.8M4.8 4.8l1.3 1.3M13.9 13.9l1.3 1.3M15.2 4.8l-1.3 1.3M6.1 13.9l-1.3 1.3"/>',
        ),
        dark: icon('<path d="M15.5 12.4A6.2 6.2 0 0 1 7.6 4.5a6.5 6.5 0 1 0 7.9 7.9Z"/>'),
    };
    const FONT_ICON = icon(
        '<path d="M2.5 15 7 4l4.5 11M4 11h6M13 10.5c0-2.5 5-2.5 5 0V15M18 12h-2.5c-3.5 0-3.5 4 0 3L18 13.5"/>',
    );
    const PAGE_LAYOUT_ICON = icon(
        '<rect x="4" y="2.5" width="12" height="15" rx="1.5"/><path d="M4 10h12M7 6h5M7 14h5"/>',
    );
    const readingLayouts = [
        ["joined", "Joined pages", "Scroll through pages with space between them."],
        ["compact", "Joined pages (compact)", "Scroll through pages with a narrow gap."],
        ["separate", "Single page", "Read one page at a time."],
    ];
    const readingLayoutMenu = `<div id="reading-layout-menu" class="theme-picker" popover="auto" role="menu" aria-labelledby="continuous-reading">${readingLayouts
        .map(
            ([value, label, description]) =>
                `<button type="button" role="menuitemradio" data-reading-value="${value}" aria-checked="${value === "joined"}" aria-labelledby="reading-label-${value}" aria-describedby="reading-description-${value}" tabindex="-1"><span><strong id="reading-label-${value}" data-i18n="${label}">${label}</strong><small id="reading-description-${value}" data-i18n="${description}">${description}</small></span></button>`,
        )
        .join("")}</div>`;
    const SELECT_ICON = icon('<path d="m5 7 5 5 5-5"/>', 12);
    const editorLayoutIcon = icon(
        '<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M3 10h14"/>',
    );
    const readEditSwitch = `<div class="read-edit-switch" role="group" aria-label="Editor layout" data-i18n-aria-label="Editor layout"><button type="button" data-editor-view="read" aria-pressed="false" data-i18n="Read">Read</button><button type="button" data-editor-view="edit" aria-pressed="false" data-i18n="Edit">Edit</button></div>`;

    const fontButton = (target: "editor" | "reader"): string => {
        const label = target === "editor" ? "Editor font" : "Reader font";
        return `<button${target === "reader" ? ' id="sidebar-font"' : ""} class="pbtn font-control${target === "editor" ? " setting-picker" : ""}" type="button" data-font-picker="${target}" aria-haspopup="menu" aria-expanded="false" aria-label="${label}" title="${label}" disabled>${target === "editor" ? `<span data-picker-value></span>${SELECT_ICON}` : FONT_ICON}</button>`;
    };

    // Resolve the active pane's colors on navigation and canvas before the first paint.
    const canvas = ":is(main.editor-workspace, #sidebar-slot, .nav-page-menu)";
    const preview = ":is(.preview-pane, .theme-picker, #fm-lang-picker, .app-dialog)";
    const CSS = `
:root { --doc-mono: ${MONO_FONT}; --font-sans: ${SANS_FONT}; }
html[data-theme] iframe[data-doc-figure-frame]:not([data-theme-ready]) { visibility: hidden; }
:root, body.edit, ${canvas}, ${preview}[data-theme] { ${DARK_C} ${DOC_FROM_C} }
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]), :root:not([data-theme="dark"]) ${canvas},
  :root:not([data-editor-theme="dark"]) body.edit, ${preview}[data-theme="auto"] { ${LIGHT_C} }
}
:root[data-theme="light"], :root[data-theme="light"] ${canvas},
:root[data-editor-theme="light"] body.edit, ${preview}[data-theme="light"] { ${LIGHT_C} }
main.editor-workspace, .preview-pane { background: var(--c-bg0); color: var(--c-fg); }
.theme-picker { position: fixed; margin: 0; padding: 5px; width: 148px; border: 1px solid var(--c-line);
  border-radius: 6px; background: var(--c-bg1); color: var(--c-fg); box-shadow: 0 8px 24px var(--c-shadow); }
.theme-picker button { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px;
  border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; font-size: 12px; text-align: left; text-decoration: none; cursor: pointer; }
.theme-picker button:is(:hover, :focus-visible) { background: var(--c-raised); }
.theme-picker [aria-checked="true"]::after { content: "✓"; margin-left: auto; color: var(--c-accent); }
.font-control:focus:not(:focus-visible), .font-picker button:focus:not(:focus-visible) { outline: none; }
.font-control:focus-visible, .font-picker button:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }
.font-control:disabled { opacity: .5; cursor: wait; }
.font-picker { width: min(240px, calc(100vw - 16px)); overflow-y: auto; }
#reading-layout-menu { box-sizing: border-box; width: min(264px, calc(100vw - 16px)); overflow-y: auto; }
#reading-layout-menu button { padding: 9px 10px; align-items: baseline; }
#reading-layout-menu button > span { display: grid; gap: 2px; }
#reading-layout-menu strong { font-weight: 600; }
#reading-layout-menu small { color: var(--c-fg-muted); font-size: 12px; line-height: 1.4; }
.font-picker button { overflow-wrap: anywhere; }
.font-picker [aria-checked="true"]::after { flex: none; }
.font-status { padding: 8px; font-size: 11px; color: var(--c-danger); }
main { --doc-mono: var(--reader-font, ${MONO_FONT}); }
.resources-pane { --doc-mono: var(--editor-font, ${MONO_FONT}); background: var(--c-bg1); color: var(--c-fg); font-family: var(--doc-mono); }
.page-actions, .pane-actions { position: sticky; display: flex; align-items: center; justify-content: flex-end;
  gap: 2px; height: 36px; padding: 0 24px; pointer-events: none; z-index: 5; }
:is(.page-actions, .pane-actions) > .pbtn { pointer-events: auto; background: var(--c-bg0); }
.pane-actions > .pbtn { background: inherit; }
.page-actions { top: 0; margin: 0 -24px 16px; background: var(--c-bg0); }
main:has(> .subformat-page [data-subformat-page]) > .page-actions { float: right; position: relative;
  height: 30px; margin: 14px 0 0 12px; padding: 0; }
.page-controls { display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px; margin-right: auto; pointer-events: auto; }
.page-controls > .in-toc { min-width: 0; }
.page-controls .toc-current { width: 100%; }
.pbtn { flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  padding: 0; color: var(--c-fg-faint); background: none; border: none; border-radius: 5px; cursor: pointer;
  transition: color 120ms ease, background 120ms ease; }
.pbtn:hover, .pbtn:focus-visible, #gear.open > .pbtn { color: var(--c-fg); background: var(--c-raised); }
.page-download { display: flex; align-items: center; flex: none; }
.page-download .pbtn:focus-visible { outline: 1px solid var(--c-accent); outline-offset: -2px; }
.app-dialog.document-download { position: fixed; inset: auto; z-index: 24; margin: 0; padding: 14px 16px 16px;
  width: min(360px, calc(100vw - 16px)); height: min(350px, 65dvh);
  min-width: min(232px, calc(100vw - 16px)); max-width: calc(100vw - 16px);
  min-height: min(164px, calc(100dvh - 16px)); max-height: calc(100dvh - 16px);
  overflow: hidden; background: var(--c-surface); border-color: var(--c-line); box-shadow: 0 6px 24px var(--c-shadow); }
.document-download[open] { display: flex; flex-direction: column; gap: 8px; }
.document-download [data-move] { flex: none; cursor: grab; touch-action: none; user-select: none; }
.document-download [data-move]:active { cursor: grabbing; }
.document-download [data-move] h2 { margin: 0; font-size: 15px; }
.document-download > .removal-scroll { flex: 1; min-height: 0; max-height: none; }
.document-download [role="status"]:empty { display: none; }
.document-download .dialog-actions { flex: none; flex-wrap: nowrap; align-items: center; gap: 4px; padding-inline-end: 4px; }
.document-download .dialog-actions [data-cancel] { margin-inline-end: 4px; }
.document-download .dialog-actions [data-format] { position: relative; flex: none; display: grid; place-items: center;
  width: 32px; height: 32px; padding: 0; border: 1px solid transparent; border-radius: 5px;
  color: var(--c-fg-muted); background: transparent; }
.document-download .dialog-actions [data-format]:enabled:is(:hover, :focus-visible) { color: var(--c-fg); background: var(--c-raised); border-color: var(--c-line); }
.document-download [data-format] svg { display: block; width: 18px; height: 18px; }
.document-download [data-format][aria-busy="true"] svg { visibility: hidden; }
.document-download [data-format][aria-busy="true"]::after { content: ""; position: absolute; inset: 0; margin: auto;
  width: 15px; height: 15px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
  animation: download-spin .75s linear infinite; }
@keyframes download-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .document-download [data-format][aria-busy="true"]::after { animation: none; } }
.document-download button:disabled { opacity: .45; cursor: default; }
.document-download button[data-resize] { position: absolute; right: 0; bottom: 0; width: 18px; height: 18px;
  padding: 2px; border: 0; background: transparent; color: var(--c-fg-muted); cursor: nwse-resize; touch-action: none; }
.document-download [data-resize] svg { display: block; width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 1.25; }
* { box-sizing: border-box; }
${SCROLLBAR_CSS}
input[type="checkbox"] { appearance: none; position: relative; display: inline-block; flex: none; width: 15px; height: 15px; margin: 0; vertical-align: middle; border: 1px solid var(--c-fg-muted); border-radius: 4px; background: transparent; cursor: pointer; }
input[type="checkbox"]:checked { border-color: var(--c-accent); }
input[type="checkbox"]:checked::after { content: ""; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid var(--c-accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }
input[type="checkbox"]:indeterminate::after { content: ""; position: absolute; left: 3px; top: 6px; width: 7px; border-top: 2px solid var(--c-accent); }
input[type="checkbox"]:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 3px; }
input[type="checkbox"]:disabled { opacity: .5; cursor: default; }
@media (forced-colors: active) { input[type="checkbox"] { appearance: auto; } input[type="checkbox"]::after { display: none; } }
body { margin: 0; display: flex; min-height: 100dvh; background: var(--c-bg0); color: var(--c-fg);
  font-family: var(--font-sans); font-weight: var(--fw-body); font-size: 13px; line-height: 1.55;
  overflow-x: hidden; }
button { font-family: inherit; font-size: inherit; font-weight: var(--fw-body); }
:where(input, select, textarea, progress) { accent-color: var(--c-accent); }
@media (forced-colors: none) {
  :where(#sidebar, #panel, .resources-pane, .app-dialog, .workspace-dialog, #doc-search) :where(input, textarea)::selection {
    background: color-mix(in srgb, var(--c-accent) 25%, var(--c-bg0)); color: var(--c-fg);
  }
}
:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 1px; }

#doc-search { position: fixed; top: 12px; left: 0; right: 0; z-index: 20;
  width: min(420px, calc(100vw - 24px)); min-height: 44px; max-height: min(420px, calc(100dvh - 24px)); margin: 0 auto;
  padding: 0 8px 6px; color: var(--c-fg); background: color-mix(in srgb, var(--c-bg1) 82%, transparent);
  border: 1px solid color-mix(in srgb, var(--c-fg-muted) 55%, transparent);
  backdrop-filter: blur(16px); border-radius: 8px; box-shadow: 0 8px 24px var(--c-shadow); overflow: hidden; }
#doc-search[open] { display: flex; flex-direction: column; }
#doc-search :focus-visible { outline-color: var(--c-fg-muted); }
.search-grip { position: relative; flex: none; height: 8px; margin: 0 -8px; cursor: grab; touch-action: none; }
.search-grip:active { cursor: grabbing; }
.search-grip::after { content: ""; position: absolute; top: 50%; left: 50%; width: 36px; height: 4px;
  margin: -2px 0 0 -18px; border-radius: 2px; background: var(--c-line); }
.search-grip:hover::after, .search-grip:focus-visible::after { background: var(--c-fg-muted); }
.search-head { display: flex; flex: none; align-items: center; gap: 8px; padding: 0 0 0 4px;
  color: var(--c-fg-muted); }
.search-head svg { flex: none; }
#doc-search.search-filled .search-head > svg { display: none; }
.search-head button, .search-copy { display: grid; place-items: center; width: 24px; height: 24px; padding: 0;
  color: var(--c-fg-muted); background: none; border: 0; border-radius: 4px; cursor: pointer; }
.search-head button { flex: none; }
.search-head button + button { margin-left: -8px; }
.search-head button:hover, .search-copy:hover { color: var(--c-fg); background: color-mix(in srgb, var(--c-fg-muted) 18%, transparent); }
#doc-search-input { width: 100%; min-width: 0; padding: 3px 0; font: inherit; font-size: 14px;
  color: var(--c-fg); background: none; border: 0; outline: none; }
#doc-search-input::-webkit-search-cancel-button { appearance: none; }
.search-status { padding: 6px 8px; color: var(--c-fg-muted); font-size: 12px; }
.search-status:empty { display: none; }
.search-count { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; }
#doc-search-results { position: relative; z-index: 1; overflow-y: auto; overscroll-behavior: contain;
  scrollbar-gutter: stable; margin-right: -8px; padding-right: 8px;
  min-height: 0; display: flex; flex-direction: column; gap: 8px; }
#doc-search-results:not(:empty) { margin-top: 6px; }
#doc-search-results a { display: flex; flex: none; flex-direction: column; gap: 6px;
  border: 1px solid var(--c-line); border-radius: 5px; color: var(--c-fg); text-decoration: none;
  background: color-mix(in srgb, var(--c-bg0) 50%, transparent); overflow-wrap: anywhere; }
#doc-search-results a:hover, #doc-search-results a[aria-selected="true"] { border-color: var(--c-fg-muted); }
#doc-search-results mark { color: inherit; background: color-mix(in srgb, var(--c-accent) 32%, transparent);
  border-radius: 2px; }
.search-meta { display: flex; align-items: center; gap: 6px;
  padding: 5px 10px; border-bottom: 1px solid var(--c-line); color: var(--c-fg-muted); }
.search-kind { display: grid; flex: none; }
.search-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#doc-search-results strong { margin: 2px 10px 0; font-weight: 500; }
#doc-search-results strong:last-child { margin-bottom: 10px; }
.search-snippet { margin: 0 10px 10px; color: var(--c-fg-muted); }
.search-hit { position: relative; flex: none; }
.search-name + .search-name { margin-top: -4px; }
.search-name .search-meta { padding-right: 40px; border-bottom: 0; }
.search-name .search-path { color: var(--c-fg); }
.search-copy { position: absolute; top: 50%; right: 6px; margin-top: -12px; }
.search-flash { animation: search-flash 2.6s ease-out; }
@keyframes search-flash {
  0%, 35% { background-color: color-mix(in srgb, var(--c-accent) 18%, transparent);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--c-accent) 18%, transparent); }
  100% { background-color: transparent; box-shadow: 0 0 0 4px transparent; } }
/* Docked, the panel is a right sidebar like #panel. */
#doc-search.search-docked { position: sticky; top: 0; left: auto; right: auto; z-index: auto; flex: 0 1 auto;
  align-self: flex-start; width: 320px; min-width: 240px; height: 100dvh; min-height: 0; max-height: none; margin: 0;
  padding: 8px 10px 10px; border: 0; border-left: 1px solid var(--c-line); border-radius: 0;
  background: var(--c-bg1); box-shadow: none; backdrop-filter: none; }
.search-docked #doc-search-results { margin-right: -10px; padding-right: 10px; }
/* Keep the preview readable; the editor panel gives up width before the search sidebar does. */
body${stateOn("search-docked", 1, 2)} main { min-width: 240px; }
body${stateOn("search-docked", 1, 2)} #panel { flex-shrink: 100; min-width: 320px; }
.search-docked :is(.search-grip, .search-resize-x, .search-resize-y, .search-resize-xy),
#doc-search:not(.search-docked) .search-resize-w { display: none; }
/* Invisible edges: the right and bottom borders resize the window. */
.search-resize { position: absolute; touch-action: none; }
.search-resize:focus-visible { outline-offset: -2px; }
.search-resize-x { top: 0; right: 0; bottom: 0; width: 6px; cursor: ew-resize; }
.search-resize-y { left: 0; right: 0; bottom: 0; height: 6px; cursor: ns-resize; }
.search-resize-xy { right: 0; bottom: 0; width: 12px; height: 12px; cursor: nwse-resize; }
.search-resize-w { top: 0; left: 0; bottom: 0; width: 6px; cursor: ew-resize; }

/* ── sidebar ── */
/* Let the rail slide above a stable canvas. Release space on close, claim it once open. */
#sidebar-slot { --sidebar-width: 260px; --sidebar-duration: 220ms; flex: none; color: var(--c-fg);
  width: var(--sidebar-width); max-width: 100%; transition: max-width 0s var(--sidebar-duration); }
body.sidebar-closed #sidebar-slot { max-width: 52px; transition: none; }
#sidebar { --sidebar-motion: var(--sidebar-duration) cubic-bezier(.2, .8, .2, 1); z-index: 10;
  --nav-available-width: calc(var(--sidebar-width) - 16px); width: var(--sidebar-width); height: 100dvh; position: sticky; top: 0; flex: none;
  display: flex; flex-direction: column; background: var(--c-bg1);
  border-right: 1px solid var(--c-line); overflow: clip; transition: width var(--sidebar-motion); }
@media (prefers-reduced-motion: reduce) { #sidebar-slot { --sidebar-duration: 0s; } }
body.resizing #sidebar, #sidebar:has(> #sidebar-resize:focus) { transition: none; }
body.sidebar-closed #sidebar { width: 52px; }
body.sidebar-closed #sidebar :is(#sidebar-head, .nav-row, .workspace-location, .version-select > input[aria-expanded=false]) {
  -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
#sidebar :is(.nav-row, #sidebar-head):has(> [aria-describedby~="sidebar-tooltip"]),
#sidebar :is(.workspace-location, .version-select > input)[aria-describedby~="sidebar-tooltip"] {
  --nav-row-surface: var(--c-raised); background-color: var(--nav-row-surface);
  box-shadow: inset var(--tip-accent-x, -2px) 0 var(--c-accent); }
#sidebar-tooltip { position: fixed; inset: auto; left: var(--tip-left); box-sizing: border-box; margin: 0;
  width: max-content; max-width: min(40ch, calc(100vw - var(--tip-left) - 8px)); padding: 0; overflow: visible; pointer-events: none;
  border: 1px solid var(--c-line); border-radius: 5px; background: var(--c-surface); color: var(--c-fg);
  box-shadow: 0 3px 10px var(--c-shadow); font: var(--fw-body) 13px/1.4 var(--font-sans); overflow-wrap: anywhere; }
#sidebar-tooltip > span { display: block; max-height: calc(100dvh - 10px); padding: 4px 9px; overflow: hidden; white-space: pre-line; }
#sidebar-tooltip .subpage-issues { display: block; margin-top: 4px; padding-top: 4px;
  border-top: 1px solid var(--c-line); color: var(--c-fg-muted); font-size: 12px; }
#sidebar-tooltip[data-inset]::before { display: none; }
/* Place diagnostics in the space before the page icon, over the incoming guide. */
.nav-issues { --issue-size: 10px; position: absolute; z-index: 5; top: 50%; left: 9px; transform: translate(-50%, -50%);
  display: flex; align-items: center; justify-content: center; width: 18px; min-height: 24px;
  color: var(--c-danger); cursor: help; }
.nav-issues:focus-visible { outline: 1px solid currentColor; outline-offset: -1px; border-radius: 3px; }
.nav-issues .git-icon { display: flex; }
.nav-issues svg { width: var(--issue-size); height: var(--issue-size); stroke-width: 2; }
.nav-issues [data-issue="conflict"] svg { stroke-width: 2.4; }
.nav-issues [data-issue="mixed"] svg { fill: currentColor; stroke: none; }
.nav-row.renaming .nav-issues { display: none; }
#nav-docs .nav-issues { top: var(--nav-junction); }
/* Inset the outer symbols without extending the hit area into the page icon. */
body:not(.sidebar-closed) :is(#sidebar-head, #nav-docs > .nav-item > .nav-row) > .nav-issues:not(.nav-descendant-issues) {
  box-sizing: border-box; padding-left: 6px; }
/* The book extends 6 viewBox units from its center plus half its 1.5-unit stroke. */
#nav-docs .nav-tree .nav-row:has(.nav-book-pages) { --nav-ink-radius: calc(6.75 / 20); }
body:not(.sidebar-closed) #nav-docs .nav-tree .nav-issues:not(.nav-descendant-issues) {
  --art-size: var(--nav-art-size, 15px);
  --art-edge: calc(var(--nav-icon-x) - var(--art-size) * var(--nav-ink-radius, .5));
  --midpoint: calc((var(--nav-line) + 1px + var(--art-edge)) / 2);
  /* Keep subpixel positions between the parent stroke and the visible artwork. */
  width: 16px; left: 0;
  --marker-x: clamp(8px, var(--midpoint), var(--nav-icon-x) - var(--art-size) / 2 - 8px);
  transform: translate(calc(var(--marker-x) - 50%), calc(.5px - 50%));
  background: linear-gradient(var(--nav-row-surface) 0 0) center / var(--issue-size) 4px no-repeat; }
/* Keep the arrow aligned and the summary inside the same click target on its right. */
body.edit:not(.sidebar-closed) :is(#sidebar-head, #nav-docs) .nav-tree-toggle {
  box-sizing: border-box; width: 32px; padding-right: 14px; margin-right: 0; }
body.edit:not(.sidebar-closed) #sidebar-head .nav-tree-toggle { margin-right: 7px; }
/* The scrollbar gutter normally covers the 8px resize handle. Reserve only the missing space. */
body.edit:not(.sidebar-closed) #nav-docs .nav-row:has(> .nav-tree-toggle) {
  --tip-accent-x: 2px;
  padding-right: max(0px, 100% - (var(--sidebar-width) - 1px) + 8px); }
body:not(.sidebar-closed) .nav-descendant-issues {
  position: static; transform: translateX(14px); flex: none; justify-content: flex-end;
  margin-right: calc(-18px - var(--nav-row-gap, 0px)); pointer-events: none; }
body:not(.sidebar-closed) .nav-row .nav-descendant-issues { translate: 0 1px; }
body.edit:not(.sidebar-closed) #site-icon-slot { margin-inline: 18px 6px; }
body.edit:not(.sidebar-closed) #nav-tools { padding-left: 0; }
body.edit:not(.sidebar-closed) #nav-tools .nav-link { padding-left: 16px; }
#nav-tools .nav-issues { left: 8px; }
body.sidebar-closed .nav-issues { --issue-size: 9px; width: 15px; pointer-events: none; }
body.sidebar-closed #sidebar .nav-descendant-issues { left: 42px; }
body.sidebar-closed #nav-tools .nav-issues { left: 6px; }
#sidebar-tooltip::before { content: ""; position: absolute; left: -1px;
  top: clamp(9px, calc(var(--tip-anchor-y) - 1px), calc(100% - 9px)); width: 10px; height: 10px;
  box-sizing: border-box; transform: translate(-50%, -50%) rotate(45deg);
  background: inherit; border: solid var(--c-line); border-width: 0 0 1px 1px; }
#sidebar-head { width: calc(var(--sidebar-width) - 1px); }
body.sidebar-closed #sidebar-head { width: 51px; }
body.sidebar-closed #sidebar-resize { display: none; }
.panel-resize { position: absolute; top: 0; bottom: 0; width: 8px; cursor: col-resize; z-index: 6;
  touch-action: none; }
.panel-resize::before { content: ""; position: absolute; top: 0; bottom: 0; width: 2px; border-radius: 1px;
  transition: background 120ms ease; }
#sidebar-resize { right: 0; }
#sidebar-resize::before { right: -1px; }
#resize { left: 0; }
#resize::before { left: -1px; }
.panel-resize:hover::before, .panel-resize:focus-visible::before, .panel-resize.drag::before {
  background: color-mix(in srgb, var(--c-accent) 60%, transparent); }
/* The accent bar is the focus indicator; the generic outline would draw a second line. */
.panel-resize:focus-visible { outline: none; }
body.resizing, body.resizing * { cursor: col-resize !important; user-select: none !important; }
body.sidebar-closed .site-title { display: none; }
#sidebar-head { position: relative; flex: none; display: flex; align-items: center; min-width: 0; min-height: 36px;
  border-bottom: 1px solid var(--c-line); }
#sidebar-toggle { flex: none; display: flex; align-items: center; padding: 8px 16px;
  background: transparent; border: none; color: var(--c-fg-muted); cursor: pointer; }
#sidebar-toggle:hover { color: var(--c-fg); }
#site-icon-slot { position: relative; flex: none; width: 24px; height: 24px; margin: 0 8px 0 16px; color: var(--c-fg-muted); }
#site-icon, #site-icon-slot > .nav-icon, .site-icon-variants > img { display: block; width: 100%; height: 100%; object-fit: contain; }
.site-icon-variants, .site-icon-variants > span { display: contents; }
#site-icon[hidden], .site-icon-variants > [hidden], #site-icon-slot:has(#site-icon:not([hidden])) > .nav-icon { display: none; }
body.sidebar-closed #site-icon-slot { margin: 0 auto; }
body.sidebar-closed #sidebar-toggle { position: absolute; inset: 0; width: 100%; justify-content: center; padding: 0; }
body.sidebar-closed #sidebar-toggle svg { visibility: hidden; }
.site-title { position: relative; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  padding: 7px 12px 7px 0; color: var(--c-fg); white-space: nowrap; text-decoration: none; }
.site-title:hover { text-decoration: underline; text-underline-offset: 3px; }
.site-title.cur { color: var(--c-accent); font-weight: 600; }
#sidebar-content { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
  padding: 10px 0 8px; }
#nav-groups { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#nav-groups > .nav-root { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
/* Clip the full tree during the slide instead of laying out every row at each width. */
#nav-docs { width: calc(var(--sidebar-width) - 1px); }
body.sidebar-closed #nav-docs { width: 51px; transition: width 0s var(--sidebar-duration); }
.sidebar-display-slot { flex: none; margin: 4px 12px 0; }
#sidebar-display { display: flex; align-items: center; gap: 4px; }
#sidebar-display .pbtn { width: 30px; height: 30px; }
#sidebar-display .pbtn[hidden], body:not([data-web-mcp]) #open-mcp { display: none; }
#open-mcp:disabled { cursor: default; }
.reader-language { position: relative; }
.reader-language select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.reader-language:focus-within, #continuous-reading:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -2px; }
/* Keep one slot in the rail. The fixed row opens over the page without moving the tree. */
body.sidebar-closed .sidebar-display-slot { --display-size: 36px; align-self: center; margin-inline: 0;
  width: var(--display-size); height: var(--display-size); }
body.sidebar-closed #sidebar-display { position: fixed; z-index: 7; padding: 2px; border-radius: 8px;
  box-sizing: border-box; width: max-content; max-width: var(--display-size); overflow: clip;
  border: 1px solid var(--c-line); background: var(--c-surface); box-shadow: 0 1px 3px var(--c-shadow); }
body.sidebar-closed #sidebar-display .pbtn:not(:hover, :focus-visible) { color: var(--c-fg-muted); }
body.sidebar-closed #sidebar-display > .pane-language:disabled { display: none; }
/* Keep the buttons focusable when a menu returns focus to its trigger. */
body.sidebar-closed #sidebar-display:is([data-open], :has(:focus-visible, [aria-expanded="true"])) {
  max-width: min(180px, 100vw - 16px); box-shadow: 0 3px 10px var(--c-shadow); }
@media (prefers-reduced-motion: no-preference) {
  body.sidebar-closed #sidebar-display { transition: max-width 180ms cubic-bezier(.2,.8,.2,1), box-shadow 140ms ease; }
}
@media (hover: none) {
  body.sidebar-closed #sidebar-display:not([data-open]) > .pbtn { pointer-events: none; }
}
#nav-groups:has(> #nav-docs[hidden]):not(:has(.nav-drop-preview))::before { content: ""; flex: 1; }
body.sidebar-closed [data-root-source], body[data-version-read-only=true] [data-root-source] { display: none; }
.root-source-fields { display: grid; gap: 12px; }
.root-source-fields label { display: grid; gap: 4px; }
.root-source-fields .root-source-depth { display: flex; align-items: center; gap: 8px; }
.root-source-fields [hidden] { display: none; }
.language-select, .language-picker { font: 13px/18px var(--font-sans); font-weight: var(--fw-body); }
.language-select { position: relative; }
.language-select-input { width: 100%; min-width: 0; height: 28px; padding: 4px 26px 4px 8px;
  border: 1px solid var(--c-line); border-radius: 5px; color: var(--c-fg);
  background: var(--c-surface); font: inherit; text-overflow: ellipsis; }
.language-select::after { content: ""; position: absolute; right: 10px; top: 9px; width: 6px; height: 6px; pointer-events: none;
  border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg); }
.language-select-input:hover { background: var(--c-raised); }
select:focus-visible, .language-select-input:focus-visible, .subformat-control > button:focus-visible { outline: none; background: var(--c-raised); }
.language-picker :focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.language-select-input[aria-disabled="true"] { opacity: .5; cursor: wait; }
#fm-lang-picker > input { flex: none; border: 0; border-bottom: 1px solid var(--c-line); border-radius: 0; height: 32px; background: transparent; }
.language-picker { position: fixed; margin: 0; padding: 0; overflow: hidden; border: 1px solid var(--c-line);
  border-radius: 5px; color: var(--c-fg); background: var(--c-surface); box-shadow: 0 8px 24px var(--c-shadow); }
.language-picker:popover-open { display: flex; flex-direction: column; }
.language-options { overflow-y: auto; min-height: 0; }
.language-options button { display: block; width: 100%; padding: 6px 8px; border: 0;
  color: inherit; background: transparent; font: inherit; text-align: left;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.language-options button:hover, .language-options button[data-active="true"] { background: var(--c-raised); }
.language-options button[aria-selected="true"] { color: var(--c-fg); }
.language-toggle { display: inline-block; width: 24px; margin: -6px 0 -6px -8px; padding: 6px 0; text-align: center; }
.language-toggle:hover { color: var(--c-accent); background: var(--c-line); }
.language-options button:disabled { opacity: .5; cursor: wait; }
.language-empty { padding: 8px; color: var(--c-fg-muted); }
#document-versions { flex: none; display: grid; gap: 10px; padding: 8px 16px 12px; }
#document-versions[hidden], #document-versions [hidden] { display: none; }
#document-versions .language-select, #document-versions .language-select-input { min-width: 0; width: 100%; }
#document-versions .version-select .language-select-input { padding-right: 76px; background: transparent; font-variant-numeric: tabular-nums; }
#document-versions[aria-busy="false"] .language-select-input[aria-disabled="true"] { opacity: 1; cursor: default; }
#document-versions .version-select:has([aria-disabled="true"])::after { display: none; }
#document-versions > .subformat-control { width: 100%; min-width: 0; max-width: none; }
#document-versions p { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--c-danger); font-size: 12px; cursor: help; }
#document-versions p .git-icon { display: flex; }
body.sidebar-closed #document-versions p { justify-content: center; }
body.sidebar-closed #document-versions p > :not(.git-icon) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.version-select > .version-status { position: absolute; right: 26px; top: 5px; pointer-events: none; }
.version-status { flex: none; color: var(--c-fg-muted); font-size: 12px; }
.version-picker .language-options button { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-variant-numeric: tabular-nums; }
.version-picker .language-options button > :first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
body.sidebar-closed #document-versions { padding: 8px 4px 12px; }
body.sidebar-closed #document-versions :is(.subformat-control-label, .version-select > .version-status) { display: none; }
body.sidebar-closed #document-versions .version-select .language-select-input { display: block; height: 36px; padding: 3px 2px 13px; font-size: 11px; text-align: center; }
body.sidebar-closed .version-select::after { top: 26px; right: calc(50% - 2px); width: 4px; height: 4px; }
body[data-version-read-only="true"] :is(.nav-doc-actions, .nav-icon-clear, #site-icon-slot .nav-icon-pick, #save) { display: none; }
${READER_NAV_CSS}
body.sidebar-closed :is(#sidebar-content, #nav-groups > .nav-root) { scrollbar-width: none; scrollbar-gutter: auto; }
body.sidebar-closed #nav-groups .nav-label, body.sidebar-closed #nav-status { opacity: 0; pointer-events: none; }
body.sidebar-closed #nav-groups .nav-row > .nav-create { margin: 3px auto; width: 36px; height: 32px; }
body.sidebar-closed #nav-groups :is(.nav-tree-toggle, .nav-tree-spacer, .new, .nav-delete, .files-upload-status, .files-drop-hint, .extensions-drop-hint, input, .nav-icon-clear) { display: none; }
body.sidebar-closed #nav-groups .nav-row > a { padding-right: 0; gap: 0; }
body.sidebar-closed #nav-groups .nav-doc-row { gap: 0; }
body.sidebar-closed #nav-groups .nav-doc-row > a { padding-left: 0; }
body.sidebar-closed #nav-docs a > :is(.nav-icon, .doc-icon-frame) { margin: 0; }
body.sidebar-closed #nav-tools .nav-row > a { padding-left: 0; }
body.sidebar-closed #nav-tools .nav-row > a > :is(.nav-icon, .doc-icon-frame) { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); margin: 0; }
body.sidebar-closed #nav-groups .nav-doc-icon { pointer-events: none; }
#nav-tools { position: relative; flex: none; margin: 10px 8px 4px; padding: 12px 4px 4px; border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg1); }
.nav-tool-cards { max-height: max(36px, calc(50dvh - 40px)); overflow: auto; }
#nav-tools .nav-resources { height: 36px; margin: 0; border: 0; border-radius: 4px; }
.workspace-location { position: absolute; top: -1px; left: 10px; right: 6px; z-index: 3; transform: translateY(-50%); display: flex; align-items: center; gap: 4px; padding: 0 2px; color: var(--c-fg-muted); font: 600 10px/16px var(--font-sans); cursor: pointer; list-style: none; border-radius: 4px; }
#nav-tools:not([open]) { padding-bottom: 0; border-color: transparent; border-top-color: var(--c-line); border-radius: 0; }
.workspace-location::-webkit-details-marker { display: none; }
.workspace-location:hover { color: var(--c-fg); }
.workspace-location > .nav-icon { flex: none; width: 14px; height: 14px; background: var(--c-bg1); }
.workspace-location > .nav-icon:nth-last-child(2) { margin-left: auto; }
#nav-tools[open] > .workspace-location > .nav-icon:nth-last-child(2) { transform: rotate(90deg); }
.workspace-address { min-width: 0; padding: 0 2px; background: var(--c-bg1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.workspace-address { display: flex; font: inherit; color: inherit; border: 0; cursor: pointer; }
/* The repository name gives way first, so the branch stays readable in a narrow sidebar. */
.workspace-address > .git-repo-name { flex: 0 1000 auto; min-width: 3ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.workspace-address > .git-branch-caption { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.workspace-address:is(:hover, :focus-visible) { text-decoration: underline; }
body.sidebar-closed #nav-tools { margin-left: 4px; margin-right: 4px; padding-left: 0; padding-right: 0; }
body.sidebar-closed .workspace-location { left: 2px; right: 2px; min-height: 16px; }
body.sidebar-closed .workspace-address { display: none; }
.nav-resources { position: relative; container-type: size; flex: none; height: 42px; margin: 8px 8px 4px;
  border: 1px solid var(--c-line); border-radius: 8px; overflow: hidden;
  background: var(--c-bg1); font-family: var(--font-sans); }
.nav-resources > .nav-item, .nav-resources .nav-row { height: 100%; }
.nav-resources .nav-row > .nav-link { height: 100%; padding: 8px 10px; gap: 8px; }
.nav-resources .nav-row { cursor: default; }
.nav-resources .nav-link::before { display: none; }
.files-upload-status { flex: none; margin-right: 10px; color: var(--c-fg-muted); font: 10px var(--doc-mono); }
.files-upload-status:empty { display: none; }
.files-upload-status[data-state="error"] { color: var(--c-danger); }
.files-upload-status[data-state="done"] { color: var(--doc-ok); }
.files-drop-hint, .extensions-drop-hint { display: none; }
body.files-dragging #nav-tools { min-height: 104px; border: 1px dashed var(--c-accent); border-radius: 8px; background: var(--c-bg1); }
body.files-dragging #nav-tools .workspace-location { inset: 0; transform: none; justify-content: center; pointer-events: none; }
body.files-dragging #nav-tools .workspace-location > :not(.files-drop-hint) { display: none; }
body.files-dragging .nav-tool-cards > * { visibility: hidden; }
body.files-dragging .files-drop-hint { display: grid; justify-items: center; gap: 6px; padding: 8px; color: var(--c-fg); font: 12px/1.4 var(--font-sans); text-align: center; }
.files-drop-hint svg { width: 27px; height: 27px; color: var(--c-accent); }
.files-drop-hint > span { color: var(--c-fg-muted); }
body.files-plugin-drag #nav-extensions { z-index: 4; visibility: visible; }
body.files-plugin-drag #nav-extensions .nav-item { visibility: hidden; }
body.files-plugin-drag #nav-extensions .extensions-drop-hint { display: flex; height: 100%; gap: 6px; align-items: center; justify-content: center; color: var(--c-fg-muted); font-size: 11px; position: absolute; inset: 0; pointer-events: none; }
body.files-over #nav-tools, .files-table tr.file-drop-over > td, .nav-doc-row.file-drop-over, #site-icon-slot.file-drop-over { --nav-row-surface: color-mix(in srgb, var(--c-accent) 12%, var(--c-bg1)); background: var(--nav-row-surface); }
:is(.nav-doc-icon, #site-icon-slot, .nav-placeholder, #files-manager).file-drop-over { outline: 2px solid var(--c-accent); outline-offset: -2px; }
body.sidebar-closed.files-dragging #nav-groups .files-drop-hint { display: flex; }
body.sidebar-closed .files-drop-hint > :not(svg) { display: none; }
#nav-status { min-height: 16px; margin: 6px 16px 0; color: var(--c-fg-faint); font-size: 11px;
  line-height: 1.35; }
#nav-status.err { color: var(--c-danger); }

/* ── main (document body) ── */
main { flex: 1; min-width: 0; padding: 20px 24px 50vh; }
main:not(.editor-workspace) { height: 100dvh; overflow: auto; overscroll-behavior: contain; }
main:has(> .page-actions:not(:empty)):not(:has(> .subformat-page [data-subformat-page])) { padding-top: 0; }
:is(.page-actions, .pane-actions):empty { display: none; }
.reading-section { max-width: 860px; margin: 0 auto; }
/* Empty pages reserve a visible card while their text is loading. */
.reading-placeholder, main[aria-busy="true"]:not(:has(> :not(.page-actions, noscript)))::after,
body[data-client-loading] main #client-loading:not(:has(~ #client-start:not([hidden])))::after,
body[data-empty-editor] main[aria-busy="true"] .preview-content:not(:has(.reading-layout))::after {
  content: ""; display: block; box-sizing: border-box; max-width: 860px; height: clamp(90px, 16vh, 144px);
  margin: 0 auto; border: 1px solid var(--doc-border); border-radius: 8px; color: var(--doc-border-2);
  --reading-card-lines: linear-gradient(currentColor 0 0) 20px 28% / 35% 8px no-repeat,
    linear-gradient(currentColor 0 0) 20px 52% / 72% 6px no-repeat,
    linear-gradient(currentColor 0 0) 20px 70% / 55% 6px no-repeat var(--doc-bg-2);
  background: var(--reading-card-lines);
}
.reading-section:not([aria-busy="true"]) > .reading-placeholder { display: none; }
.reading-layout .reading-placeholder { margin-block: 14px; height: clamp(96px, calc(var(--reading-rows, 12) * 1lh), 52vh); content-visibility: auto; }
.reading-layout h1, #client-preview > h1 { border-left: 3px solid var(--doc-accent); padding-left: 12px; margin: 40px 0 12px; }
.reading-layout > :is(h1,h2,h3,h4,h5,h6):first-child, #client-preview > h1:first-child { margin-top: 0; }
.reading-layout li > p:only-child { margin: 0; }
.reading-placeholder, .figure-placeholder, .fig:has(> iframe[data-doc-figure-frame]:not([data-theme-ready])) { overflow: hidden; position: relative; }
@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
  /* Each double-size layer moves by one card diagonal, exactly one gradient period. */
  :root {
    --reading-wave-edge: light-dark(rgb(255 255 255 / .06), rgb(255 255 255 / .018));
    --reading-wave-band: repeating-linear-gradient(225deg, transparent 0% 14%, var(--reading-wave-edge) 20%,
      light-dark(rgb(255 255 255 / .28), rgb(255 255 255 / .075)) 25%, var(--reading-wave-edge) 30%, transparent 36% 50%);
  }
  .reading-section[aria-busy="true"][data-reading-visible] .reading-placeholder::after, .figure-placeholder[aria-busy="true"]::after,
  html[data-theme] .fig:has(> iframe[data-doc-figure-frame]:not([data-theme-ready]))::after,
  [data-mermaid="rendering"]:not(:has(svg))::after {
    content: ""; pointer-events: none; position: absolute; inset: -50%;
    background: var(--reading-wave-band);
    animation: reading-wave 1.65s linear infinite;
  }
  main[aria-busy="true"]:not(:has(> :not(.page-actions, noscript)))::after,
  body[data-client-loading] main #client-loading:not(:has(~ #client-start:not([hidden])))::after,
  body[data-empty-editor] main[aria-busy="true"] .preview-content:not(:has(.reading-layout))::after {
    background: var(--reading-wave-band) 0% 100% / 200% 200% no-repeat, var(--reading-card-lines);
    animation: reading-shell-wave 1.65s linear infinite;
  }
  @keyframes reading-shell-wave {
    to { background-position: 100% 0%, 20px 28%, 20px 52%, 20px 70%; }
  }
  [data-mermaid="rendering"] { position: relative; overflow: hidden; }
  @keyframes reading-wave {
    from { transform: translate(25%, -25%); }
    to { transform: translate(-25%, 25%); }
  }
}
.reading-page-title { margin: 0 0 12px; color: var(--doc-fg); font: 600 18px/1.35 var(--reader-font, system-ui, sans-serif); }
.reading-page-title a { color: inherit; text-decoration: none; }
.reading-page-title a:is(:hover, :focus-visible) { text-decoration: underline; }
.reading-neighbors:empty { display: none; }
.reading-after:not(:empty) { display: contents; }
.reading-after > .reading-section:last-child, [data-continuous] > :has(+ .reading-after:empty),
[data-continuous] > dooc-file-view:has(+ .reading-after:empty) article { min-block-size: 100%; }
/* A page keeps the same spacing as the current page and as a neighbor, so a turn moves nothing. */
.reading-divider { max-width: 860px; margin: calc(20px + clamp(20px, 4vh, 40px)) auto; border-top: 1px solid var(--doc-border-2); }
.reading-before:not(:empty) ~ :not(.reading-neighbors) article > .doc-title:empty,
.reading-before:not(:empty) ~ article > .doc-title:empty { display: block; height: 28px; }
[data-continuous="compact"] .reading-page-title { margin-bottom: 4px; }
[data-continuous="compact"] .reading-divider { display: flex; align-items: center; justify-content: space-between;
  box-sizing: border-box; height: 10px; margin: 8px auto; border-top: 0; border-inline: 2px solid currentColor; color: var(--c-fg-faint); }
[data-continuous="compact"] .reading-divider::before, [data-continuous="compact"] .reading-divider::after {
  content: ""; width: clamp(14px, 4%, 32px); border-top: 2px solid currentColor; }
@media (forced-colors: active) { .reading-placeholder { border-color: GrayText; } .reading-divider { color: CanvasText; border-color: CanvasText; } }
main[data-continuous], .preview-pane[data-continuous] { padding-bottom: 24px; overflow-anchor: none; }
#sidebar-head:has(#site-title.cur) #site-icon-slot { color: var(--c-accent); }
body.sidebar-closed #sidebar-head:has(#site-title.cur) #site-icon-slot { box-shadow: -3px 0 var(--c-accent); }
body[data-client-loading] .pbtn { visibility: hidden; }
body[data-client-loading].edit #sidebar-display .pbtn { visibility: visible; }
body[data-empty-editor] .pbtn:disabled { opacity: .45; cursor: default; }
#client-loading { color: var(--c-fg-muted); font: 13px/1.5 var(--font-sans); }
main #client-loading { max-width: 860px; margin: 0 auto; }
#client-preview { padding-block: 0; font-family: var(--reader-font, system-ui, sans-serif); }
#client-start { max-width: 600px; margin: 24px auto; }
#client-start[hidden] { display: none; }
#client-start button { font: inherit; padding: 8px 12px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); cursor: pointer; }
article { max-width: 860px; margin: 0 auto; font-family: var(--reader-font, system-ui, sans-serif); }
.external-embed { margin: 18px 0; overflow-wrap: anywhere; }
.downloadable-resource { position: relative; }
.resource-download-tools { position: absolute; top: 4px; right: 4px; z-index: 1; display: flex; align-items: center; gap: 2px; border-radius: 4px; background: var(--doc-panel); opacity: .65; }
.downloadable-resource:hover > .resource-download-tools, .resource-download-tools:focus-within { opacity: 1; }
.codeblk-head .resource-download { width: 16px; height: 16px; border-radius: 6px; color: var(--doc-fg-3); }
.codeblk-head .resource-download svg { width: 14px; height: 14px; }
.resource-download { display: inline-flex; flex: none; align-items: center; justify-content: center; box-sizing: border-box; width: 24px; height: 24px; border-radius: 4px; color: var(--doc-fg-2); text-decoration: none; }
.resource-download:hover { background: var(--doc-panel); color: var(--doc-accent); }
.resource-download:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 2px; }
.resource-download[aria-busy="true"] { cursor: progress; }
body[data-download="normal"] a[download], body[data-download="block"] a[download] { display: none; }
.resource-expand, .resource-open-tab { padding: 0; border: 0; background: none; cursor: pointer; }
.downloadable-resource:has(.figure-placeholder) > .resource-download-tools > .resource-expand,
.subformat-card:has(> .format-preview .figure-placeholder) > :is(.format-card-header, .subformat-card-tools) .resource-expand,
.downloadable-resource:not(:has(img, video, iframe[data-doc-figure-frame], object[type="application/pdf"])) > .resource-download-tools > button.resource-open-tab,
.subformat-card:not(:has(> .format-preview :is(img, video, iframe[data-doc-figure-frame], object[type="application/pdf"]))) > :is(.format-card-header, .subformat-card-tools) button.resource-open-tab { display: none; }
:is(.resource-modal, .codeblk):popover-open {
  --window-width: clamp(min(var(--preview-min-width, 248px), 100vw - 16px), var(--preview-width, min(78vw, 960px)), 100vw - 16px);
  --window-height: clamp(min(var(--preview-min-height, 140px), 100dvh - 16px), var(--preview-height, min(76dvh, 720px)), 100dvh - 16px);
  --preview-left: clamp(8px, var(--preview-x, calc((100vw - var(--window-width)) / 2)), 100vw - var(--window-width) - 8px);
  --preview-top: clamp(8px, var(--preview-y, min(10dvh, 80px)), 100dvh - var(--window-height) - 8px);
  --preview-header-height: 32px;
  position: fixed; inset: var(--preview-top) auto auto var(--preview-left); box-sizing: border-box; margin: 0; padding: 0; overflow: hidden;
  width: var(--window-width); height: var(--window-height); max-width: none; max-height: none;
  border: 1px solid var(--doc-border); border-radius: 10px; color: var(--doc-fg); background: var(--doc-panel); box-shadow: 0 8px 32px var(--c-shadow); }
:is(.resource-modal, .codeblk):popover-open::backdrop { background: transparent; pointer-events: none; }
.downloadable-resource.resource-modal:popover-open { display: flex; flex-direction: column; padding-block: var(--preview-header-height) 38px; }
.downloadable-resource.resource-modal:popover-open > .resource-download-tools { display: none; }
.downloadable-resource.resource-modal:popover-open > :not(.resource-download-tools, .resource-modal-bar, .resource-preview-resize) { min-height: 0; margin: 0; padding: 0; overflow: auto; zoom: var(--resource-zoom, 1); }
.downloadable-resource.resource-modal .fig { margin: 0; }
.codeblk:popover-open { padding: 28px 12px 44px; background: var(--doc-bg); }
.resource-preview-resize { position: absolute; z-index: 3; right: 0; bottom: 0; display: grid; place-items: center; width: 26px; height: 26px; padding: 3px; border: 0; border-top-left-radius: 6px; background: var(--doc-panel); color: var(--doc-fg-3); cursor: nwse-resize; touch-action: none; }
.resource-preview-resize svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; }
.resource-preview-resize:is(:hover, :focus-visible) { color: var(--doc-accent); }
.resource-preview-resize:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.codeblk:popover-open > pre { box-sizing: border-box; height: 100%; max-height: none; overflow: auto; }
.codeblk:popover-open > .openapi-frame { height: 100%; max-height: none; padding: 0; }
.codeblk:popover-open > :is(pre, .openapi-frame) { zoom: var(--code-zoom, 1); width: 100%; height: 100%; }
.codeblk:popover-open .codefold { display: none; }
.code-zoom, .resource-zoom-controls { position: absolute; z-index: 2; bottom: 8px; left: 8px; display: inline-flex; align-items: center; overflow: hidden; border: 1px solid var(--doc-border); border-radius: 6px; background: var(--doc-panel); box-shadow: 0 1px 4px var(--c-shadow); }
.codeblk:popover-open .resource-expand svg path:first-child { display: none; }
.codeblk:popover-open .resource-expand svg path:last-child { display: block; }
.codeblk:popover-open .codeblk-head { background: var(--doc-bg); inset-inline: 0; transform: none; border-radius: inherit; }
.resource-viewport { position: absolute; inset: var(--preview-header-height) 0 0; overflow: hidden; }
.resource-stage { position: absolute; top: 50%; left: 50%; }
.resource-image-preview { --preview-min-width: 136px; --preview-min-height: 76px; }
.resource-image-preview .resource-stage { width: max-content; }
.resource-image-preview .resource-stage > :is(img, iframe) { display: block; max-width: none; max-height: none; min-height: 0; }
@media (prefers-reduced-motion: no-preference) { .resource-stage.resource-smooth { transition: transform 120ms ease-out; } }
.resource-stage > * { margin: 0; }
.resource-surface { position: absolute; inset: 0; touch-action: none; }
.resource-modal-bar { position: absolute; z-index: 2; inset: 0; pointer-events: none; }
.resource-modal-bar > * { pointer-events: auto; }
.resource-preview-header { display: flex; align-items: stretch; height: var(--preview-header-height); box-sizing: border-box; border-bottom: 1px solid var(--doc-border); background: var(--doc-panel); }
:is(.resource-modal-bar, .code-zoom) button { min-width: 32px; min-height: 32px; padding: 4px; border: 0; background: var(--doc-panel); color: var(--doc-fg-2); cursor: pointer; font: 12px/1.5 var(--font-sans); }
.resource-preview-header .resource-preview-move { flex: 1; min-width: 0; min-height: 0; padding: 0 10px; text-align: start; cursor: grab; touch-action: none; user-select: none; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.resource-preview-header .resource-preview-move:active { cursor: grabbing; }
.resource-preview-header [data-close] { min-height: 0; height: auto; }
.resource-preview-header button:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
:is(.resource-zoom-controls, .code-zoom) button + button { border-left: 1px solid var(--doc-border); }
:is(.resource-modal-bar, .code-zoom) button:is(:hover, :focus-visible) { background: var(--doc-bg-2); color: var(--doc-accent); }
.res-file-page h1 > .resource-download { margin-left: 8px; vertical-align: middle; }
.resource-download-status { max-width: min(150px, 35vw); overflow-wrap: anywhere; font: 12px/1.3 var(--font-sans); color: var(--doc-fg-2); }
.plugin { position: relative; min-width: 0; border: 2px solid var(--doc-border); border-top: 0; }
.plugin-toolbar { position: absolute; top: 0; left: -2px; right: -2px; transform: translateY(-50%);
  display: flex; align-items: center; gap: 4px; }
.plugin-toolbar::before, .plugin-toolbar::after { content: ""; border-top: 2px solid var(--doc-border); }
.plugin-toolbar::before { flex: 1; min-width: 12px; }
.plugin-toolbar::after { flex: 0 0 8px; }
.plugin-action[data-state="copied"] { color: var(--doc-ok); }
.plugin-action .ic-ok, .plugin-action[data-state="copied"] svg:not(.ic-ok) { display: none; }
.plugin-action[data-state="copied"] .ic-ok { display: block; }
.plugin.collapsed [data-plugin-action="fold"] svg { transform: rotate(-90deg); }
.plugin.collapsed [data-plugin-result], .plugin.collapsed [data-plugin-controls],
.plugin.collapsed [data-plugin-status], .plugin[data-ready="true"]:not(.collapsed) .plugin-info,
.plugin[data-ready="true"]:not(.collapsed) .plugin-header:has([data-plugin-controls][hidden]) { display: none; }
.plugin:not(.collapsed) [data-plugin-collapsed],
.plugin.collapsed:has([data-plugin-collapsed]:not(:empty)) .plugin-header { display: none; }
.plugin-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: 8px; padding: 12px; }
.plugin-info { flex: 1 1 240px; min-width: 0; }
.plugin-info h2 { margin: 0; padding: 0; border: 0; font-size: 12px; overflow-wrap: anywhere; }
[data-plugin-status] { margin: 6px 0 0; color: var(--doc-fg-3); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
[data-plugin-status] a { color: var(--doc-accent); text-underline-offset: 3px; }
[data-plugin-controls] { display: flex; flex-wrap: wrap; gap: 6px; }
[data-plugin-controls][hidden], [data-plugin-status]:empty { display: none; }
[data-plugin-controls] button { min-height: 26px; padding: 3px 8px; border: 1px solid var(--doc-border);
  border-radius: 4px; background: var(--doc-bg); color: var(--doc-fg); font: inherit; font-size: 11px; cursor: pointer; }
[data-plugin-controls] button[data-plugin-action="read"] { background: var(--doc-accent); border-color: transparent; color: var(--doc-accent-fg); }
[data-plugin-controls] button[data-plugin-action="disconnect"] { background: transparent; border-color: transparent; color: var(--doc-fg-3); }
[data-plugin-controls] button:hover { box-shadow: inset 0 0 0 1px currentColor; }
[data-plugin-controls] button:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 3px; }
[data-plugin-controls] button:disabled { opacity: .55; cursor: wait; }
.plugin-content { padding: 12px; overflow: auto; }
.plugin-content:empty { display: none; }
.plugin-resize { display: none; height: 12px; align-items: center; justify-content: center;
  cursor: row-resize; touch-action: none; user-select: none; }
.plugin[data-ready="true"]:not(.collapsed) > .plugin-resize { display: flex; }
.plugin-resize::before { content: ""; width: 32px; height: 2px; border-radius: 1px; background: var(--doc-border); }
.plugin-resize:hover::before, .plugin-resize:focus-visible::before, .plugin-resize.drag::before { background: var(--doc-accent); }
.plugin-resize:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.plugin-resize.drag { outline: none; }
body${stateOn("plugin-resize", 0, 2)}, body${stateOn("plugin-resize", 0, 2)} * { cursor: row-resize !important; user-select: none !important; }
body${stateOn("plugin-resize", 0, 2)} iframe { pointer-events: none; }

.plugin { container-type: inline-size; background: var(--doc-bg); color: var(--doc-fg); }
.plugin .plugin-content { padding: 12px 14px; }
.plugin .plugin-header { padding: 0 16px; }
.plugin[data-ready="true"] .plugin-info { display: block; flex-basis: auto; }
.plugin[data-ready="true"] .plugin-info h2 { display: none; }
.plugin[data-ready="true"] .plugin-header:has([data-plugin-status]:not(:empty)) { display: flex; padding-top: 12px; }
.plugin [data-plugin-status] { margin: 0; }
.plugin[data-operation-error="true"] [data-plugin-status] { color: var(--doc-danger); }
.plugin-heading { order: -1; display: flex; align-items: center; gap: 8px; min-width: 0; max-width: calc(100% - 156px); font: inherit; font-size: 11px; line-height: 20px; }
.plugin-heading::before { content: ""; border-top: 2px solid var(--doc-border); width: 8px; flex: none; }
.plugin-heading a { display: flex; align-items: center; gap: 6px; color: var(--doc-fg-2); text-decoration: none; flex: none; }
.plugin-heading img { display: block; width: 16px; height: 16px; }
.plugin-heading-context { color: var(--doc-fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.plugin-heading button { font: inherit; color: var(--doc-fg-2); background: transparent; border: 0; padding: 0; cursor: pointer; white-space: nowrap; }
${PLUGIN_BLOCK_CSS}

${READER_PROSE_CSS}
pre code.code-foldable { display: block; padding-left: 18px; }
.code-line { position: relative; }
.code-line[hidden] { display: none; }
.code-section-fold { position: absolute; left: -17px; top: 1px; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 16px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: var(--doc-fg-3); cursor: pointer; }
.code-section-fold:hover { color: var(--doc-accent); background: var(--doc-bg-2); }
.code-section-fold:focus-visible { outline: 2px solid var(--doc-accent); }
.code-section-fold[aria-expanded="false"] svg { transform: rotate(-90deg); }
.code-line-folded > .code-line-text::after { content: " …"; color: var(--doc-fg-3); }
.fig { margin: 10px 0; }
/* Only direct svg / img children (= figures) follow the width; icon svgs inside html fragments
   are left alone */
.fig > svg, .fig > img, .fig > video, dooc-viewer-image > img { max-width: 100%; height: auto; display: block; }
/* Match the text column before and after loading, including a viewer remounted after a file change.
   SVG frames and placeholders carry an inline natural width for use in other views. */
article:not(.res-page) :is(.fig, dooc-viewer-image):not(.format-collection *, .resource-modal *, .figpop *)
  > :is(img, [data-doc-figure-frame="svg"], [data-figure-size="svg"], [data-figure-size="image"]) { width: 100% !important; }
${LINK_GRAPH_CSS}
.video-player { container-type: inline-size; width: 100%; min-width: 0; color: var(--doc-fg-2); }
.video-player > video { display: block; width: 100%; height: auto; border-radius: 8px; background: #000; }
.video-player > video:fullscreen { max-height: none; border-radius: 0; object-fit: contain; }
.video-controls { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.video-controls > button { display: grid; place-items: center; flex: none; width: 28px; height: 28px; padding: 0;
  border: 0; border-radius: 5px; color: inherit; background: transparent; cursor: pointer; }
.video-controls > button:hover, .video-controls > button[aria-expanded="true"] { color: var(--doc-fg); background: var(--doc-bg-3); }
.video-controls > button:disabled { opacity: .4; cursor: default; }
.video-controls :is(button, input):focus-visible, .video-settings input:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 2px; }
:is(.video-controls, .video-settings) input { appearance: none; height: 24px; padding: 0; margin: 0; border: 0; background: transparent; cursor: pointer; }
:is(.video-controls, .video-settings) input:disabled { opacity: .4; cursor: default; }
:is(.video-controls, .video-settings) input::-webkit-slider-runnable-track { height: 2px; border-radius: 1px;
  background: linear-gradient(to right, var(--doc-accent) var(--video-progress, 0%), var(--doc-border-2) var(--video-progress, 0%)); }
:is(.video-controls, .video-settings) input::-webkit-slider-thumb { appearance: none; width: 8px; height: 8px; margin-top: -3px;
  border: 0; border-radius: 50%; background: var(--doc-accent); }
:is(.video-controls, .video-settings) input::-moz-range-track { height: 2px; border-radius: 1px; background: var(--doc-border-2); }
:is(.video-controls, .video-settings) input::-moz-range-progress { height: 2px; border-radius: 1px; background: var(--doc-accent); }
:is(.video-controls, .video-settings) input::-moz-range-thumb { width: 8px; height: 8px; border: 0; border-radius: 50%; background: var(--doc-accent); }
.video-controls .video-seek { flex: 1; min-width: 24px; width: 0; }
.video-controls .video-volume { flex: 0 0 60px; width: 60px; }
.video-time { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.video-settings { position: fixed; inset: auto; box-sizing: border-box; width: min(240px, calc(100vw - 16px)); margin: 0;
  padding: 12px; border: 1px solid var(--doc-border); border-radius: 8px; color: var(--doc-fg);
  background: var(--doc-bg-2); box-shadow: 0 8px 24px var(--c-shadow); }
.video-settings label { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 8px 12px; font-size: 12px; }
.video-speed-value { color: var(--doc-fg-2); font-variant-numeric: tabular-nums; }
.video-settings .video-speed { grid-column: 1 / -1; width: 100%; }
.video-status { color: var(--doc-danger); font-size: 12px; margin: 6px 0; }
.video-player [hidden] { display: none; }
@container (max-width: 420px) { .video-controls .video-volume { display: none; } }
.fig-frame { display: block; max-width: 100%; border: 0; background: transparent; }
.figure-placeholder { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; min-height: 120px; padding: 20px; border: 1px solid var(--doc-border); background: var(--doc-bg-2); color: var(--doc-fg-2); overflow-wrap: anywhere; }
.figure-placeholder[data-figure-size] { max-width: 100%; min-height: 0; overflow: hidden; padding: 0; border: 0; box-shadow: inset 0 0 0 1px var(--doc-border); flex-wrap: nowrap; justify-content: center; }
.figure-placeholder[data-figure-size] > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.figure-placeholder > [role="status"]:empty { display: none; }
/* Code and file blocks share a border label; clicking it collapses the content. */
${OPENAPI_CSS}
${READER_CODE_FRAME_CSS}
.codefold svg { transition: transform 150ms ease; }
.codeblk.collapsed .codefold svg { transform: rotate(-90deg); }
@media (prefers-reduced-motion: reduce) { .codefold svg { transition: none; } }
.codeblk.collapsed > pre { display: none; }
.codeblk.collapsed { min-height: 1px; border-bottom: 0; margin-bottom: 18px; }
.codeblk :is(.codecopy, .codefold), .plugin-action { display: flex; align-items: center; justify-content: center;
  flex-shrink: 0; width: 16px; height: 16px; padding: 0; border: none; border-radius: 6px; background: none;
  color: var(--doc-fg-3); cursor: pointer; }
.codeblk :is(.codecopy, .codefold):hover, .codeblk :is(.codecopy, .codefold):focus-visible,
.plugin-action:hover, .plugin-action:focus-visible { color: var(--doc-accent);
  background: color-mix(in srgb, currentColor 8%, transparent); }
.codeblk .codecopy .ic-ok { display: none; }
.codeblk .codecopy.ok .ic-copy { display: none; }
.textfile-unavailable { margin: 0; padding: 12px; color: var(--doc-fg-2); font-size: 12px; }
.textfile.unavailable .codeblk-head { cursor: default; }
.codeblk .codecopy.ok .ic-ok { display: block; color: var(--doc-ok); }
${READER_TABLE_CSS}
.data-table { position: relative; min-width: 0; width: 100%; margin: 12px 0; }
.data-table button { color: inherit; background: transparent; font: inherit; cursor: pointer; }
.data-table button:focus-visible, .data-table-scroll:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.data-table-scroll { overflow: auto; max-height: min(480px, 65vh); border: 1px solid var(--doc-border); border-radius: 8px; box-sizing: border-box; }
.data-table-resize { position: absolute; bottom: -5px; left: 8px; right: 8px; height: 10px; z-index: 3; cursor: ns-resize; touch-action: none; }
.data-table-resize::after { content: ""; position: absolute; top: 4px; left: calc(50% - 14px); width: 28px; height: 2px; background: var(--doc-border-2); border-radius: 2px; }
.data-table-resize:hover::after, .data-table-resize:focus-visible::after { background: var(--doc-accent); }
.data-table-resize:focus-visible { outline: 2px solid var(--doc-accent); border-radius: 4px; }
.data-table table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; line-height: 1.4; }
.data-table :is(th, td) { border: 0; border-bottom: 1px solid color-mix(in srgb, var(--doc-border) 65%, transparent); padding: 5px 12px; text-align: left; white-space: pre-wrap; min-width: 90px; max-width: 480px; overflow-wrap: anywhere; }
.data-table thead th { position: sticky; top: 0; z-index: 2; background: var(--doc-bg-2, var(--doc-bg)); color: var(--doc-fg-2); font-size: 12px; font-weight: 500; }
.data-table[data-table-mode="header"] thead th { border-bottom: 3px double var(--doc-border-2); }
.data-table thead th:has(button) { padding: 0; }
.data-table thead button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; text-align: left; padding: 5px 12px; border: 0; font-weight: inherit; }
.data-table th:first-child { min-width: 24px; width: 24px; color: var(--doc-fg-3); font-size: 11px; font-weight: 400; text-align: right; font-variant-numeric: tabular-nums; }
.data-table-sort-mark { flex: none; opacity: 0; }
.data-table thead button:is(:hover, :focus-visible) .data-table-sort-mark { opacity: .5; }
.data-table th[aria-sort] { color: var(--doc-accent); }
.data-table th[aria-sort] .data-table-sort-mark { opacity: 1; }
.data-table tbody tr:last-child > * { border-bottom: 0; }
.data-table tbody tr:hover { background: color-mix(in srgb, var(--doc-fg) 3%, transparent); }

article a { color: var(--doc-accent); }
.ph { border: 1px dashed color-mix(in srgb, currentColor 40%, transparent);
  border-radius: 8px; padding: 18px; text-align: center; margin: 16px 0; }
.ph span { opacity: .5; font-size: 13px; }
.cap { opacity: .7; font-size: 13px; margin-top: 6px; white-space: pre-line; }
.callout { border: 1px solid var(--doc-border); border-radius: 8px; padding: 8px 14px; margin: 10px 0;
  background: color-mix(in srgb, var(--doc-accent) 3%, var(--doc-bg-2)); overflow-wrap: anywhere; }
.callout-title { display: flex; align-items: center; gap: 8px; margin-bottom: 6px;
  color: var(--doc-fg); font-size: 13px; font-weight: 650; line-height: 1.5; }
.callout-title::before { content: ""; flex: none; width: 18px; height: 2px; background: var(--doc-accent); }
.callout-body { color: var(--doc-fg-2); font-size: 14px; line-height: 1.5; }
.callout-body > p { margin: 6px 0; }
.callout-body > p:first-child { color: var(--doc-fg); font-size: 15px; }
.callout-body > :is(ul, ol) { display: grid; gap: 2px; margin: 6px 0; padding-left: 20px; }
.callout-body > :is(ul, ol) > li { padding-left: 4px; }
.callout-body > :is(ul, ol) > li::marker { color: var(--doc-accent); }
.callout-body > :first-child { margin-top: 0; }
.callout-body > :last-child { margin-bottom: 0; }
.errors { border: 1px solid var(--doc-danger); border-radius: 8px; padding: 10px 16px;
  margin-bottom: 16px; color: var(--doc-danger); font-size: 13px; }
.doc-title { display: flex; align-items: center; gap: 4px; margin-bottom: 16px; }
.doc-title:empty { display: none; }
.in-toc { min-width: 28px; max-width: 100%; }
.toc-current { position: relative; display: block; max-width: min(240px, 100%); padding: 4px 20px 4px 6px;
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border: 0; border-radius: 4px;
  background: transparent; color: var(--doc-fg-2); font: 12px/20px var(--font-sans); text-align: left; cursor: pointer; }
.toc-current::after { content: ""; position: absolute; right: 6px; top: 10px; width: 5px; height: 5px;
  border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg); }
.toc-current:hover, .toc-current[aria-expanded="true"] { background: var(--c-raised); color: var(--doc-accent); }
.toc-options { position: fixed; margin: 0; padding: 6px; max-height: min(420px, calc(100dvh - 60px)); overflow: auto;
  list-style: none; border: 1px solid var(--doc-border); border-radius: 6px; background: var(--doc-bg); color: var(--doc-fg);
  box-shadow: 0 8px 24px var(--c-shadow); }
.in-toc a { display: block; padding: 7px 10px; border-radius: 4px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  text-decoration: none; font: 12px/1.5 var(--font-sans); color: var(--doc-fg-2); }
.in-toc .lvl2 a { padding-left: 20px; }
.in-toc .lvl3 a { padding-left: 30px; }
.in-toc .lvl4 a { padding-left: 40px; }
.in-toc .lvl5 a { padding-left: 50px; }
.in-toc .lvl6 a { padding-left: 60px; }
.in-toc a:hover, .in-toc a[aria-current] { color: var(--doc-accent); background: color-mix(in srgb, var(--doc-accent) 8%, transparent); }
main :is(h1, h2, h3, h4, h5, h6)[id] { scroll-margin-top: 52px; }
${READER_QUOTE_CSS}
ul.idx { list-style: none; padding: 0; }
ul.idx li { margin: 10px 0; }
ul.idx ul { list-style: none; padding-inline-start: 16px; margin-inline-start: 20px; border-inline-start: 1px solid var(--doc-border); }
ul.idx a { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--doc-border); border-radius: 6px; color: var(--doc-fg); text-decoration: none; }
ul.idx a:hover { background: var(--doc-panel-2); }
ul.idx a > .nav-icon { width: 18px; height: 18px; }
.document-card-label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.nav-row > a[data-document-link] .nav-label,
#sidebar:has(.nav-root[data-document-link]) .site-title,
ul.idx a[data-document-link] .document-card-label {
  color: color-mix(in srgb, var(--doc-accent-2) 85%, var(--doc-fg)); text-decoration: underline; text-underline-offset: 2px; }
main:not([data-continuous]):has(> article > .document-web) { position: relative; padding: 0; overflow: hidden; }
main:has(> article > .document-web) > .page-actions { display: none; }
.document-web { position: absolute; inset: 0; }
[data-continuous] .document-web { position: relative; inset: auto; height: min(65dvh, 640px); }
.document-web-notice { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; background: var(--doc-bg); text-align: center; }
.document-web-notice[hidden] { display: none; }
.document-web-frame { display: block; width: 100%; height: 100%; border: 0; background: Canvas; }
details summary { cursor: pointer; opacity: .8; }
/* Figure and term file links show previews on hover. */
.figref, .dictref { color: var(--doc-accent-2); text-decoration: none;
  border-bottom: 1px dotted currentColor; position: relative; cursor: pointer; }
.figref .figpop, .dictref .dictpop { display: none; position: absolute; left: 50%;
  transform: translateX(-50%); top: calc(100% + 6px); z-index: 5;
  width: min(560px, 78vw); padding: 12px 14px;
  background: var(--doc-panel); border: 1px solid var(--doc-border);
  border-radius: 8px;
  color: var(--doc-fg); font-size: 13px; line-height: 1.7; }
.figref:hover .figpop, .figref:focus-visible .figpop, .dictref:hover .dictpop { display: block; }
.figpop svg { max-width: 100%; height: auto; display: block; }
.figpop .fig-frame { width: 100% !important; }
.dictref .dictpop { width: min(420px, 70vw); }
.dictpop-description { display: block; margin-top: 8px; padding-top: 8px;
  border-top: 1px solid var(--doc-border); color: var(--doc-fg-3); font-size: 12px; }
.dictref:focus-visible .dictpop { display: block; }
body[data-link-previews] :is(.figref:hover .figpop, .figref:focus-visible .figpop, .dictref:hover .dictpop, .dictref:focus-visible .dictpop) { display: none; }
[data-link-preview-press] { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.link-preview { position: fixed; box-sizing: border-box; margin: 0; width: min(360px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 12px; border: 1px solid var(--doc-border); border-radius: 6px; background: var(--doc-bg); color: var(--doc-fg); font: 12px/1.5 var(--font-sans); overflow: hidden; }
.link-preview > strong, .link-preview-source { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.link-preview-source { margin-top: 2px; color: var(--doc-fg-3); font-size: 11px; }
.link-preview > iframe { display: block; width: 100%; height: min(180px, 35dvh); margin-top: 10px; border: 0; border-top: 1px solid var(--doc-border); pointer-events: none; }
.link-preview > p { margin: 12px 0 0; color: var(--doc-fg-3); }
dialog.link-preview { inset: auto 0 max(12px, env(safe-area-inset-bottom)); margin: 0 auto; width: min(560px, calc(100vw - 24px)); padding: 16px; overscroll-behavior: contain; }
dialog.link-preview::backdrop { background: #0005; touch-action: none; }
dialog.link-preview > strong { font-size: 16px; }
dialog.link-preview > iframe { height: min(360px, 50dvh); max-height: calc(100dvh - 180px); pointer-events: auto; }
.link-preview-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
.link-preview-actions button { min-width: 88px; min-height: 44px; padding: 8px 16px; border: 1px solid var(--doc-border); border-radius: 5px; background: var(--doc-bg); color: var(--doc-fg); font: inherit; font-size: 14px; cursor: pointer; }
.link-preview-actions button:last-child { color: var(--doc-accent); }
.link-preview-actions button:hover { background: var(--doc-bg-2); }
.link-preview-actions button:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 2px; }
.terms { margin: 18px 0; }
.terms .dict-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; color: var(--doc-fg-3); font-size: 12px; }
.terms .dict-toolbar label { display: flex; align-items: center; gap: 8px; }
.terms select { font: inherit; color: var(--doc-fg); background: var(--doc-panel); border: 1px solid var(--doc-border); border-radius: 4px; padding: 4px 8px; }
.terms .dict { display: grid; gap: 8px; margin: 0; }
.terms .dict-card { margin: 0; padding: 0 12px 6px; border: 1px solid var(--doc-border);
  border-radius: 4px; min-width: 0; overflow-wrap: anywhere; }
.terms legend { display: flex; align-items: center; gap: 6px; max-width: 100%; padding: 0 4px; font-size: 15px; font-weight: 600;
  line-height: 1.5; color: var(--doc-fg); scroll-margin-top: 16px; }
.terms .term-definition { margin: 2px 0 0; font-size: 13.5px;
  line-height: 1.6; white-space: pre-line; }
.terms .dict-card:has(:target) { border-color: var(--doc-accent-2); }
.terms .term-icon { flex: none; color: var(--doc-fg-3); }
.terms .term-name { position: relative; min-width: 0; text-decoration: none; overflow-wrap: anywhere; }
.terms .term-name:hover { text-decoration: underline; text-underline-offset: 3px; }
.terms .term-description { display: none; position: absolute; left: 0; top: 100%; z-index: 6;
  width: max-content; max-width: min(360px, calc(100vw - 96px)); box-sizing: border-box;
  padding: 10px 14px; margin-top: 8px; border: 1px solid var(--doc-border); border-radius: 6px;
  background: var(--doc-panel); color: var(--doc-fg); font-family: var(--font-sans);
  font-size: 13px; font-weight: 400; line-height: 1.7; white-space: pre-line;
  box-shadow: 0 4px 16px color-mix(in srgb, var(--doc-fg) 12%, transparent); }
.terms .term-description::before { content: ""; position: absolute; left: 0; right: 0; top: -9px; height: 9px; }
.terms .term-name:hover .term-description,
.terms .term-name:focus .term-description { display: block; }

.extensions-header { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 12px 0 6px; }
.extensions-header h1 { margin: 0 auto 0 0; font-size: 18px; }
.extensions-description, .extension-info small { color: var(--c-fg-muted); font-size: 12px; }
.extensions-description { margin: 0 0 12px; }
.extensions-notice { color: var(--c-danger); white-space: pre-wrap; font-size: 12px; }
.extensions-notice:empty { display: none; }
.extension-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 0; border-top: 1px solid var(--c-line); }
.extension-info { flex: 1; min-width: 180px; overflow-wrap: anywhere; }
.extension-info strong { font-size: 13px; font-weight: 500; }
.extension-version { margin-left: 8px; color: var(--c-fg-muted); font-size: 11px; }
.extension-info small { display: block; margin-top: 3px; }
.extension-accounts { width: 100%; display: grid; gap: 4px; font-size: 12px; color: var(--c-fg-muted); }
.extension-accounts .extension-actions { align-items: center; }
.extension-actions { display: flex; gap: 6px; }
.extension-button, .extension-editor select { padding: 4px 8px; border: 1px solid var(--c-line); border-radius: 4px; color: var(--c-fg); background: var(--c-bg1); font: inherit; font-size: 12px; cursor: pointer; }
.extension-button:hover { background: var(--c-raised); }
.extension-button:disabled { opacity: .5; cursor: default; }
.extension-editor { border-top: 1px solid var(--c-line); margin-top: 12px; padding-top: 4px; }
.extension-editor .extensions-header { font-size: 12px; }
.extension-editor select { min-width: 0; max-width: 100%; margin-left: auto; }
.extension-editor textarea { display: block; box-sizing: border-box; width: 100%; min-height: 320px; margin: 8px 0; padding: 10px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); font: 12px/1.6 var(--doc-mono); tab-size: 2; resize: vertical; }
.extension-icon { position: relative; flex: none; display: grid; place-items: center; width: 40px; height: 40px; color: var(--c-fg-muted); }
.extension-icon > :is(svg, img) { width: 32px; height: 32px; object-fit: contain; }
.extension-icon > img { position: absolute; inset: 4px; }
.extension-icon:has(img) > svg { visibility: hidden; }
.extensions-dropzone { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px 16px; margin: 16px 0; border: 1px dashed var(--c-fg-faint); border-radius: 8px; color: var(--c-fg-muted); font-size: 12px; cursor: pointer; }
.extensions-dropzone strong { color: var(--c-fg); font-size: 14px; font-weight: 500; }
.extensions-dropzone input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.extensions-dropzone:focus-within { outline: 2px solid var(--c-accent); outline-offset: 2px; }
.extensions-dropzone:has(input:disabled) { opacity: .5; }
body.extensions-over #nav-extensions, body.extensions-over .extensions-dropzone { outline: 1px solid var(--c-accent); outline-offset: -1px; background: var(--c-raised); }


.resource-library { width: 100%; max-width: none; }
.tool-status { display: flex; align-items: center; gap: 12px; padding-block: 16px; color: var(--c-fg-muted); font: 13px/1.5 var(--font-sans); }
.tool-status strong { color: var(--c-fg); font-weight: 500; }
.manifest-page { container-type: inline-size; font: 12px/1.55 var(--font-sans); color: var(--c-fg); }
#manifest-manager { max-width: 760px; margin-inline: auto; }
.manifest-toolbar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-block: 8px; background: var(--c-bg1); }
.manifest-toolbar h1 { flex: 1; min-width: 0; margin: 0; padding: 0; border: 0; font: 500 14px/1.5 var(--font-sans); overflow-wrap: anywhere; }
.manifest-page :where(input:not([type="checkbox"]), select, button) { box-sizing: border-box; min-width: 0; max-width: 100%; min-height: 30px; border: 1px solid var(--c-line); border-radius: 4px; padding: 4px 8px; background: var(--c-bg1); color: var(--c-fg); font: inherit; }
.manifest-page button { cursor: pointer; }
.manifest-page button:hover { background: var(--c-raised); }
.manifest-page button:disabled { opacity: .5; cursor: default; }
.manifest-page [data-save]:not(:disabled) { color: var(--c-accent); border-color: currentColor; }
.manifest-page :is(input, select, button, summary, a):focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
.manifest-page .manifest-path-input { font-family: var(--doc-mono); }
.manifest-completions { inset: auto; box-sizing: border-box; font: 12px/1.6 var(--doc-mono); }
.manifest-completions .language-options { overscroll-behavior: contain; }
.manifest-completions button { border: 0; border-radius: 0; background: transparent; }
.resources-pane .manifest-tabs { margin: 0 0 4px; padding: 0; }
.manifest-tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 8px 14px; background: transparent; color: var(--c-fg-muted); }
.manifest-icon-field, .manifest-color-field { display:flex; align-items:end; gap:6px; }
.manifest-icon-field .manifest-field, .manifest-color-field .manifest-field { flex:1; min-width:0; }
.manifest-icon-field button, .manifest-color-field input[type="color"] { width:32px; height:32px; flex:none; padding:4px; cursor:pointer; }
.cm-accent-picker { width: 24px; height: 20px; padding: 0 2px; margin-inline-start: 4px; border: 0; background: transparent; vertical-align: middle; cursor: pointer; }
.manifest-icon-field button { display:grid; place-items:center; }
.manifest-icon-field img { width:18px; height:18px; object-fit:contain; }
.manifest-icon-field img:not([src]), .manifest-icon-field button:has(img[src]) svg { display:none; }
.manifest-tabs button[aria-selected="true"] { color: var(--c-accent); border-bottom-color: currentColor; }
.manifest-fields { min-width: 0; margin: 0; padding: 12px 0; border: 0; }
.manifest-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px 16px; min-width: 0; }
.manifest-group { grid-column: 1 / -1; min-width: 0; }
.manifest-group > summary { display: flex; align-items: center; gap: 8px; min-height: 30px; padding-inline: 4px; list-style: none; opacity: 1; font-weight: 500; }
.manifest-remove-format { margin-inline-start: auto; }
.manifest-reference { display: flex; align-items: center; gap: 8px; }
.manifest-path-row > .manifest-field { flex: 1; }
.manifest-group > summary::-webkit-details-marker { display: none; }
.manifest-group > summary::before { content: ""; flex: none; width: 5px; height: 5px; margin-inline: 2px 4px; border-right: 1px solid var(--c-fg-muted); border-bottom: 1px solid var(--c-fg-muted); transform: rotate(-45deg); }
.manifest-group[open] > summary::before { transform: rotate(45deg); }
.manifest-group > summary:hover { background: var(--c-raised); }
.manifest-group > .manifest-grid { margin-left: 8px; padding: 12px 0 2px 16px; border-left: 1px solid var(--c-line); }
.manifest-field { position: relative; display: block; min-width: 0; align-self: start; }
.manifest-field :is(input, select) { width: 100%; min-height: 34px; padding-top: 6px; }
.manifest-paths { grid-column: 1 / -1; min-width: 0; margin: 0; padding: 8px; border: 1px solid var(--c-line); border-radius: 4px; }
.manifest-paths > legend { padding-inline: 4px; color: var(--c-fg-muted); font: 11px/14px var(--font-sans); }
.manifest-paths button { display: inline-grid; place-items: center; width: 30px; padding: 0; }
.manifest-path-row { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
.manifest-path-row input { flex: 1; }
.manifest-path-row button { flex: none; border-color: transparent; background: transparent; color: var(--c-fg-muted); }
.manifest-schema-link { align-self: center; justify-self: start; color: var(--c-fg-muted); text-underline-offset: 3px; }
.manifest-error { white-space: pre-wrap; overflow-wrap: anywhere; }
.manifest-source { margin-top: 14px; border: 1px solid var(--c-line); border-radius: 4px; overflow: hidden; }
.manifest-source .cm-editor { height: 65dvh; background: var(--c-bg1); color: var(--c-fg); }
.manifest-source .cm-scroller { overflow: auto; font: 12px/1.65 var(--doc-mono); }
.manifest-source .cm-gutters { background: transparent; color: var(--c-fg-muted); border: 0; }
@container (max-width: 540px) { .manifest-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 600px) {
  .manifest-page :is(input:not([type="checkbox"]), select, button, summary, .manifest-reference, .manifest-schema-link) { min-height: 44px; }
  .manifest-paths button { width: 44px; }
  .manifest-schema-link { display: inline-flex; align-items: center; }
}
.resource-tabs { display: flex; flex-wrap: wrap; gap: 0 4px; border-bottom: 1px solid var(--doc-border); margin-bottom: 18px; }
.resource-tabs a { display: inline-flex; align-items: center; gap: 6px; padding: 9px 15px; color: var(--doc-fg-3); text-decoration: none; white-space: nowrap; font-size: 13px; border-bottom: 2px solid transparent; }
.resource-tabs a svg, .resource-item > summary > svg { flex: none; width: 15px; height: 15px; }
.nav-page-menu .subformat-setting-option > button svg { width: 16px; height: 16px; margin-right: 9px; vertical-align: -3px; color: var(--c-fg-muted); }
.subformat-picker button > :is(img.doc-icon, svg.nav-icon), .subformat-schema-link > :is(img.doc-icon, svg.nav-icon) { flex: none; width: 16px; height: 16px; margin-right: 8px; vertical-align: -3px; }
.resource-tabs a:hover { color: var(--doc-fg); background: color-mix(in srgb, var(--doc-fg) 4%, transparent); }
.resource-tabs a[aria-current] { color: var(--doc-accent); border-bottom-color: currentColor; }
.resource-toolbar { position: relative; display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 6px;
  border-bottom: 1px solid var(--c-line); color: var(--c-fg-muted); font-size: 11px; }
.resource-toolbar > span { flex: none; }
.resource-search {display:flex;align-items:center;gap:5px;flex:0 1 140px;min-width:0;height:24px;border-bottom:1px solid transparent;color:var(--c-fg-faint);}
.resource-search > svg {flex:none;width:13px;height:13px;}
.resource-search input {min-width:0;width:100%;height:22px;padding:0;border:0;border-radius:0;background:transparent;color:var(--c-fg);font:inherit;}
.resource-search input::placeholder {color:var(--c-fg-faint);}
.resource-search:focus-within {border-bottom-color:var(--c-accent);color:var(--c-fg-muted);}
.resource-search input:focus-visible {outline:none;}
.resource-toolbar select { flex: 0 1 auto; min-width: 50px; max-width: 110px; height: 24px; padding: 0 4px;
  border: 0; border-radius: 0; background: transparent; color: var(--c-fg-muted); font: inherit; }
.resource-toolbar select option { background: var(--c-bg1); color: var(--c-fg); }
.resource-count { margin-left: auto; color: var(--doc-fg-3); font-variant-numeric: tabular-nums; }
.resource-items { display: flex; flex-direction: column; }
.resource-items[hidden], [data-subformat-board][hidden] { display: none; }
.resource-results:has([data-subformat-board]:not([hidden])) { min-width: 0; font-family: var(--font-sans); }
.resource-results:has([data-subformat-board]:not([hidden])) .resource-toolbar { position: relative; height: auto; flex-wrap: wrap; gap: 8px 12px; padding: 8px 0 12px; }
.resource-results:has([data-subformat-board]:not([hidden])) .resource-toolbar > [data-i18n="Name"] { display: none; }
.resource-results:has([data-subformat-board]:not([hidden])) .resource-search { flex: 1 1 160px; max-width: 260px; height: 30px; box-sizing: border-box; gap: 8px; padding: 0 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); }
.resource-results:has([data-subformat-board]:not([hidden])) .resource-search:focus-within { border-color: var(--c-accent); }
.resource-results:has([data-subformat-board]:not([hidden])) .resource-count:not(.format-page-count) { display: none; }
.resources-pane:has([data-subformat-board]:not([hidden])) :is(.preview-content, .resource-library, .resource-results, [data-subformat-board]):not([hidden]) { display: flex; flex-direction: column; flex: 1; }
.resources-pane:has([data-subformat-board]:not([hidden])) .preview-content { min-height: 100%; }
.resource-results:has(> .resource-empty:not([hidden])) [data-subformat-board] { flex: none; }
.resource-results:has(> .resource-empty:not([hidden])) .subformat-columns:not(:has(.subformat-list-table)) { display: none; }
.resource-query { display: flex; align-items: center; gap: 8px; flex: 0 1 auto; min-width: 0; max-width: 400px; }
.resource-query[hidden], [data-subformat-trigger][hidden] { display: none; }
.resource-query > select { flex: 0 1 auto; min-width: 64px; max-width: 140px; height: 30px; padding: 4px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); cursor: pointer; }
.resource-query > select:focus-visible { outline-color: var(--c-fg-muted); }
.subformat-picker { flex: 0 1 auto; min-width: 0; max-width: 220px; }
[data-subformat-trigger] { display: block; max-width: 100%; height: 32px; padding: 0 2px; border: 0; border-bottom: 1px solid var(--c-line); background: transparent; color: var(--c-fg); font: 500 18px/30px var(--font-sans); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
[data-subformat-trigger]:is(:hover, :focus-visible) { border-bottom-color: var(--c-fg-muted); outline: none; }
[data-subformat-trigger]:disabled { cursor: default; }
.subformat-picker-menu { position: fixed; margin: 0; box-sizing: border-box; width: min(260px, calc(100vw - 16px)); padding: 4px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); overflow-y: auto; font: 15px/1.6 var(--font-sans); }
.subformat-picker-menu button { display: block; width: 100%; padding: 7px 10px; border: 0; background: transparent; color: var(--c-fg); font: inherit; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.subformat-picker-menu button:is(:hover, :focus-visible, [aria-checked="true"]) { background: var(--c-raised); outline: none; }
.subformat-picker-menu [data-subformat-add] { margin-top: 4px; border-top: 1px solid var(--c-line); font-size: 13px; }
.subformat-picker-option { display: flex; }
.subformat-picker-option > button:first-child { flex: 1; min-width: 0; }
.subformat-picker-option > [data-subformat-action] { flex: none; display: grid; place-items: center; width: 32px; padding: 0; }
.subformat-picker-option > [data-subformat-action="delete"] { color: var(--c-danger); }
.subformat-picker-option > button:disabled { opacity: .55; cursor: default; }

.resource-results [data-subformat-change="added"] { color: var(--c-ok); }
.resource-results [data-subformat-change="modified"] { color: var(--c-accent); }
.subformat-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 12px; min-width: 0; max-width: 100%; }
.subformat-schema-link { display: inline-flex; align-items: center; min-width: 0; min-height: 30px;
  overflow-wrap: anywhere; color: var(--doc-accent); font: 500 18px/30px var(--font-sans); text-underline-offset: 3px; }
.subformat-schema-link:focus-visible { outline: 2px solid var(--c-fg-muted); outline-offset: 2px; }
.subformat-control { position: relative; min-width: 80px; max-width: 160px; margin-top: 6px; }
.subformat-control-label { position: absolute; z-index: 1; top: -7px; left: 7px; padding: 0 4px; background: var(--c-bg1); color: var(--c-fg-muted); font: 11px/14px var(--font-sans); white-space: nowrap; pointer-events: none; }
.subformat-control > button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 34px; padding-top: 6px; text-align: left; }
.subformat-control > button > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.subformat-control > button > svg { flex: none; }
.subformat-setting-menu { font-size: 13px; }
.subformat-parameter-option > button:disabled { opacity: .4; cursor: default; }
.subformat-parameter-option > .subformat-field-toggle { display: flex; justify-content: space-between; flex: 1; width: auto; min-width: 0; }
.subformat-field-toggle svg { flex: none; width: 14px; height: 14px; margin-left: 8px; }
.subformat-field-toggle[aria-checked="false"] svg { visibility: hidden; }
.subformat-setting-option { display: flex; align-items: stretch; }
.subformat-setting-option > button:first-child { flex: 1; min-width: 0; max-width: none; border: 0; border-radius: 0; text-align: left; background: transparent; }
.subformat-setting-option > button[aria-checked="true"] { background: var(--c-raised); }
.subformat-setting-option > .subformat-default, .subformat-parameter-option > [data-move] { display: grid; flex: none; place-items: center; width: 32px; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--c-fg-muted); }
.subformat-default[data-is-default="false"] svg { opacity: .25; }
.subformat-default[data-is-default="true"], .subformat-default:is(:hover, :focus-visible) { color: var(--c-fg); }
.subformat-setting-option > .subformat-default[data-layout-changed="true"] { color: var(--c-ok); }
.subformat-default:is(:hover, :focus-visible) svg { opacity: 1; }
.subformat-default:disabled { cursor: default; }
.subformat-controls label { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; white-space: nowrap; }
.subformat-card label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--c-fg-muted); }
.subformat-controls select, .subformat-controls button, .subformat-create-form select, .subformat-create-form button, .subformat-card select { box-sizing: border-box; min-width: 0; max-width: 100%; min-height: 30px; padding: 4px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); font: inherit; }
.subformat-controls select { max-width: 140px; }
.subformat-controls [data-subformat-direction] { display: grid; place-items: center; flex: none; width: 30px; height: 30px; padding: 0; }
.subformat-controls :is(select, button) { cursor: pointer; }
.subformat-controls :is(select, button):hover, .subformat-card select:enabled:hover { background: var(--c-raised); }
.subformat-controls :is(select, button):focus-visible, .subformat-card select:focus-visible { outline-color: var(--c-fg-muted); }
.subformat-filters { margin: 12px 0 20px; font: 12px/1.6 var(--font-sans); }
.subformat-filters p { margin: 8px 0; }
.subformat-filter-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: 8px; margin: 10px 0; }
.subformat-filter-row label { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: var(--c-fg-muted); }
.subformat-filters :is(select, input, button) { box-sizing: border-box; min-width: 0; max-width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--c-line); border-radius: 4px; color: var(--c-fg); background: var(--c-bg1); font: inherit; }
.subformat-filters :is(select, input) { width: 100%; }
.subformat-filters button { cursor: pointer; }
.subformat-filters button:hover { background: var(--c-raised); }
.subformat-filters :focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
.subformat-filter-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.subformat-filters .err:empty { display: none; }
.subformat-card select:disabled { opacity: .55; cursor: default; }
.subformat-toast { position: fixed; z-index: 1000; right: 20px; bottom: 20px; box-sizing: border-box;
  max-width: min(420px, calc(100vw - 40px)); max-height: 40vh; overflow: auto; padding: 12px 16px;
  border: 1px solid var(--c-danger); border-radius: 6px; background: var(--c-bg1); color: var(--c-danger);
  font: 13px/1.5 var(--font-sans); white-space: pre-wrap; overflow-wrap: anywhere; }
.subformat-columns { display: flex; flex: 1; gap: 20px; min-width: 0; overflow-x: auto; padding: 16px 2px 12px; }
.subformat-column { display: flex; flex-direction: column; flex: 1 0 248px; min-width: 0; }
.subformat-cards { flex: 1; min-height: 100px; border-radius: 6px; transition: background-color 100ms ease-out; }
.subformat-cards.is-drop-target { background: var(--c-raised); }
.subformat-column > h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 0 2px 10px; border-bottom: 1px solid var(--c-line); color: var(--c-fg); font: 500 12px/20px var(--font-sans); overflow-wrap: anywhere; }
.subformat-count > span { flex: none; min-width: 10px; padding: 0 5px; border-radius: 4px; background: var(--c-raised); color: var(--c-fg-muted); font-size: 11px; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums; }
.subformat-card { max-width: none; margin: 0 0 12px; padding: 14px; border: 1px solid var(--c-line); border-radius: 6px; background: transparent; color: var(--c-fg); font-family: var(--font-sans); overflow-wrap: anywhere; }
.subformat-card:hover, .subformat-card:focus-within { border-color: var(--c-fg-faint); }
.subformat-count { display: inline-flex; align-items: center; gap: 4px; }
.resource-results [data-record-change="added"] { --record-color: var(--c-ok); }
.resource-results [data-record-change="modified"] { --record-color: var(--c-accent); }
.resource-results span[data-record-change] { color: var(--record-color); }
.subformat-card[data-record-change] { border-color: var(--record-color); }
.subformat-controls [data-subformat-create] { height: 30px; padding-inline: 12px; }
.subformat-create-form { position: absolute; z-index: 5; top: calc(100% + 8px); right: 0; box-sizing: border-box; width: min(420px, 100%); max-height: 70vh; overflow: auto; padding: 16px; border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-bg1); }
.subformat-create-form fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
.subformat-create-form label { display: flex; flex-direction: column; align-items: stretch; gap: 6px; margin-bottom: 12px; }
.subformat-create-form :is(input, textarea) { box-sizing: border-box; width: 100%; min-width: 0; padding: 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); color: var(--c-fg); font: 12px/1.6 var(--doc-mono); }
.subformat-create-form :is(input, textarea, select, button):focus-visible { outline-color: var(--c-fg-muted); }
.subformat-create-form textarea { resize: vertical; }
.subformat-create-actions { display: flex; justify-content: flex-end; gap: 8px; }
.subformat-card[draggable="true"] { cursor: grab; user-select: none; }
.subformat-card[draggable="true"] :is(.subformat-card-open, .subformat-card-toggle) { cursor: inherit; }
.subformat-card.is-dragging { visibility: hidden; }
.subformat-card-tools { display: flex; align-items: center; justify-content: flex-end; gap: 8px; box-sizing: border-box; width: fit-content; max-width: 100%; height: 20px; margin: -25px -4px 8px auto; padding: 0 6px; background: var(--c-bg1); }
.subformat-card h3 { min-width: 0; margin: 0; font-size: 13px; line-height: 1.55; }
.subformat-card-open, .subformat-card-toggle, .subformat-card-copy { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.subformat-card :focus-visible { outline-color: var(--c-fg-muted); }
.subformat-card .subformat-card-open:focus { outline: none; }
.subformat-card-open:focus-visible { text-decoration: underline; text-underline-offset: 3px; }
.subformat-card-open { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-align: left; font-weight: 500; overflow-wrap: anywhere; }
.subformat-card-toggle, .subformat-card-copy { flex: none; display: grid; place-items: center; width: 20px; height: 20px; margin: 0; border-radius: 4px; color: var(--c-fg-muted); }
.subformat-card-toggle:hover, .subformat-card-copy:hover { background: var(--c-raised); color: var(--c-fg); }
.subformat-card-copy .ic-ok, .subformat-card-copy[data-copied] svg:not(.ic-ok) { display: none; }
.subformat-card-copy[data-copied] .ic-ok { display: block; }
.subformat-card-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
.subformat-card .subformat-card-file { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--c-fg-faint); font-family: var(--doc-mono); font-size: 11px; }
.subformat-card-tools .subformat-card-file { flex: 1; max-width: 170px; }
.subformat-card-references { padding: 2px 0; border: 0; background: none; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--record-color, var(--c-fg-faint)); font-size: 11px; font-variant-numeric: tabular-nums; }
.subformat-card-references:disabled { cursor: default; }
.subformat-reference-list { position: fixed; margin: 0; box-sizing: border-box; width: min(320px, calc(100vw - 16px)); padding: 4px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); color: var(--c-fg); overflow-y: auto; font: 12px/1.6 var(--font-sans); }
.subformat-reference-list ul { margin: 0; padding: 0; list-style: none; }
.subformat-reference-list a { display: flex; align-items: baseline; gap: 12px; padding: 7px 8px; color: inherit; text-decoration: none; }
.subformat-reference-list a > span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.subformat-reference-list a > span:last-child { flex: none; color: var(--c-fg-muted); font-variant-numeric: tabular-nums; }
.subformat-reference-list a:is(:hover, :focus-visible) { background: var(--c-raised); outline-color: var(--c-fg-muted); }
.subformat-card dl { margin: 12px 0 0; font-size: 12px; }
.subformat-card dt, .subformat-detail dt { color: var(--c-fg-muted); font-size: 11px; }
.subformat-card dd, .subformat-detail dd { margin: 4px 0 0; }
.subformat-card-meta { display: flex; flex-wrap: wrap; gap: 12px 16px; padding-top: 12px; border-top: 1px solid var(--c-line-soft); }
.subformat-card-meta:empty { display: none; }
.subformat-card-meta > div { flex: 1 1 auto; min-width: 0; max-width: 100%; }
.subformat-card-meta dd { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.subformat-card-details { margin-top: 12px; border-top: 1px solid var(--c-line-soft); }
.subformat-card-details dl { display: grid; gap: 12px; }
.subformat-card-details dd, .subformat-detail dd { white-space: pre-wrap; overflow-wrap: anywhere; }
.subformat-card-details label { margin-top: 12px; }
.subformat-card [hidden] { display: none; }
.subformat-embed { margin: 24px 0; min-width: 0; container-type: inline-size; }
.subformat-embed .subformat-embed-title { margin: 0 0 20px; }
.subformat-embed-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-bottom: 12px; font: 12px/1.6 var(--font-sans); }
.subformat-embed-toolbar > .subformat-controls { display: contents; }
.subformat-embed-toolbar .subformat-search-toggle { flex: none; width: 34px; height: 34px; }
.subformat-embed-toolbar .resource-search { flex: 1 1 160px; max-width: 260px; height: 32px; padding-inline: 8px; border: 1px solid var(--c-line); border-radius: 4px; }
.subformat-embed-toolbar .resource-search[hidden] { display: none; }
.subformat-embed-toolbar .resource-search:focus-within { border-color: var(--c-accent); }
.subformat-embed > [data-subformat-board], .format-gallery > [data-subformat-board] { box-sizing: border-box; min-width: 0; max-height: min(640px, 65dvh); padding: 12px 2px 4px; overflow: auto; }
.subformat-embed [data-subformat-board]:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
.subformat-embed .subformat-table { overflow: visible; }
.subformat-embed .subformat-control-label { background: var(--doc-bg); }
.subformat-embed .subformat-columns { display: block; padding: 0; overflow: visible; }
.subformat-embed .subformat-column + .subformat-column { margin-top: 24px; }
.subformat-embed .subformat-cards { min-height: 0; }
.subformat-embed [data-subformat-view="card"] .subformat-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 248px), 1fr)); gap: 24px 16px; }
.subformat-embed .subformat-card { margin: 0; }
.subformat-embed .subformat-card-tools { background: var(--doc-bg); }
.format-navigation { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; font-size: 12px; }
.format-navigation label { display: flex; align-items: center; gap: 8px; }
.format-navigation code { color: var(--doc-fg-3); overflow-wrap: anywhere; }
.format-navigation select, .format-folder select { min-height: 34px; border: 1px solid var(--c-line); border-radius: 4px; padding: 4px 8px; background: var(--doc-bg); color: var(--doc-fg); font: inherit; box-sizing: border-box; }
.format-navigation select { max-width: min(240px, 65vw); }
.toc-library-options > code { flex-basis: 100%; user-select: all; }
.format-collection .subformat-embed-toolbar { align-items: center; gap: 8px; }
.format-collection .format-folder { display: block; flex: 1 1 120px; max-width: 240px; margin: 0; order: 1; }
.format-folder select { width: 100%; max-width: none; }
.format-view-switch { display: inline-flex; align-items: center; border: 1px solid var(--c-line); border-radius: 5px; overflow: hidden; }
.format-view-switch > button { display: grid; place-items: center; width: 32px; min-height: 32px; padding: 0; border: 0; border-radius: 0; }
.format-view-switch > button[aria-pressed="true"] { color: var(--doc-accent); background: var(--c-raised); }
.format-view-switch > .format-view-cycle, .format-folder-icon { display: none; }
.format-layout { order: 2; }
.format-layout > button { position: relative; display: grid; place-items: center; width: 44px; height: 44px; padding: 6px; }
.format-layout-count { position: absolute; top: 0; left: 50%; transform: translate(-50%, -50%); padding: 0 3px; background: var(--c-bg1); font-size: 10px; line-height: 1.3; font-variant-numeric: tabular-nums; white-space: nowrap; }
.format-layout > button > .format-grid-boxes { width: 26px; height: 26px; }
.format-layout-popover { width: min(244px, calc(100vw - 16px)); padding: 12px; font-size: 12px; }
.format-grid-size { position: relative; min-width: 0; margin: 0; padding: 12px; border: 1px solid var(--c-line); border-radius: 4px; }
.format-grid-size > legend { position: absolute; top: 0; left: 50%; transform: translate(-50%, -50%); padding: 0 6px; background: var(--c-bg1); font-variant-numeric: tabular-nums; white-space: nowrap; }
.format-grid-size > button { position: relative; display: block; width: 100%; height: auto; aspect-ratio: 1; padding: 0; border: 0; background: none; color: var(--c-fg-muted); cursor: nwse-resize; touch-action: none; }
.format-grid-size > button:hover { color: var(--doc-accent); background: none; }
.format-grid-boxes { display: block; width: 100%; height: 100%; stroke: currentColor; stroke-width: 1; fill: color-mix(in srgb, currentColor 8%, transparent); }
.format-grid-boxes > * { vector-effect: non-scaling-stroke; }
.format-grid-ellipsis { fill: none; stroke-width: 1.5; stroke-linecap: round; }
.format-grid-grip { fill: none; stroke: currentColor; stroke-linecap: round; }
.format-column-count { display: inline-flex; align-items: center; gap: 6px; }
.format-display-settings { order: 5; font: 12px/1.6 var(--font-sans); }
.format-display-settings > button { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; }
.format-display-fields { width: min(300px, calc(100vw - 16px)); padding: 16px 12px; }
.format-display-fields:popover-open { display: grid; gap: 16px; }
.format-display-fields .subformat-control { margin: 0; }
.format-filter-popover { width: min(480px, calc(100vw - 16px)); padding: 12px; font-size: 12px; }
.format-filter-popover button { width: auto; }
.format-collection :is([data-subformat-filters], [data-subformat-parameters]) { display: inline-flex; align-items: center; gap: 6px; }
.format-filter-count { color: var(--doc-accent); font-variant-numeric: tabular-nums; }
.format-collection [data-subformat-parameters] { order: 3; }
.format-collection [data-subformat-filters] { order: 4; }
.format-collection :is(.subformat-search-toggle, .resource-search) { order: -2; }
.format-page-count { order: -1; margin-left: 0; padding-inline: 4px; color: var(--c-fg-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.format-gallery { display: grid; grid-template-columns: 28px minmax(0, 1fr) 28px; gap: 8px; align-items: stretch; }
.format-gallery > [data-subformat-board] { min-height: 180px; padding-block: 0; }
.format-gallery > button { display: grid; place-items: center; width: 28px; padding: 0; border: 1px solid var(--c-line); border-radius: 4px; background: var(--doc-bg); color: var(--doc-fg); cursor: pointer; }
.format-gallery > button:disabled { opacity: .35; cursor: default; }
.format-gallery > button:enabled:hover { background: var(--c-raised); }
.format-collection :is(.format-gallery > button, .format-view-switch button, .format-display-settings > button, .format-grid-size > button):focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.format-collection [data-subformat-view="grid"] .subformat-cards { display: grid; grid-template-columns: repeat(var(--format-columns, 3), minmax(min(100%, 240px), 1fr)); gap: 16px; }
.format-collection [data-subformat-view="expand"] .subformat-cards { display: grid; grid-template-columns: repeat(var(--format-columns, 3), minmax(0, 1fr)); gap: 16px; align-items: start; }
.format-collection [data-subformat-board][data-subformat-view="expand"] { max-height: none; overflow: visible; }
.format-collection [data-subformat-view="expand"] .format-card > .format-preview:has(.fig) { container-type: normal; min-height: 0; max-height: none; }
.format-collection [data-subformat-view="expand"] .format-preview .fig > img:not(.resource-modal *) { width: 100%; height: auto; max-height: none; }
.format-collection [data-subformat-view="expand"] .format-preview .fig > [data-figure-size="image"] { width: 100% !important; }
.format-collection .format-card { display: flex; flex-direction: column; padding: 0; border-radius: 8px; overflow: hidden; }
.format-card-header { display: flex; align-items: center; gap: 8px; padding: 3px 8px; min-height: 32px; border-bottom: 1px solid var(--c-line); }
.format-card-header > h3 { flex: 1; min-width: 0; margin: 0; font: 500 13px/1.4 var(--font-sans); }
.format-card-format { flex: none; font: 11px/1.4 var(--doc-mono); color: var(--c-fg-muted); }
.format-card-header .subformat-card-tools { position: static; display: flex; align-items: center; flex: none; gap: 2px; height: auto; margin: 0; padding: 0; background: transparent; }
.format-card-header :is(.subformat-card-copy, .subformat-card-toggle, .resource-download) { width: 24px; height: 28px; }
.format-card-header .resource-download-status { position: absolute; z-index: 2; margin-top: 56px; padding: 4px 8px; background: var(--doc-bg); border: 1px solid var(--c-line); }
.format-preview { overflow: auto; min-width: 0; max-height: 240px; }
.format-preview :is(.fig, .codeblk, .data-table, pre) { margin: 0; }
.format-preview figcaption { display: none; }
.format-preview :is(img, video, iframe):not(.resource-modal *) { max-width: 100%; max-height: 220px; object-fit: contain; }
.format-card > .format-preview { display: grid; flex: 1; align-items: center; min-height: 180px; padding: 12px; box-sizing: border-box; background: var(--doc-bg-2); }
.format-card > .format-preview .fig > :is(img, iframe, [data-figure-size]) { margin-inline: auto; }
.format-card > .format-preview:has(.fig > :is(img, iframe[data-doc-figure-frame="svg"], [data-figure-size="image"], [data-figure-size="svg"])) { container-type: size; grid-template-columns: minmax(0, 1fr); }
.format-card > .format-preview .fig > :is(img, iframe[data-doc-figure-frame="svg"], [data-figure-size="image"], [data-figure-size="svg"]):not(.resource-modal *) { max-height: 100cqh; }
.format-card > .format-preview:has(video) { display: block; min-height: 0; max-height: none; padding: 0; overflow: visible; }
.format-card > .format-preview .video-player > video:not(.resource-modal *) { height: 180px; border-radius: 0; }
.format-card .video-controls:not(.resource-modal *) { flex-wrap: wrap; padding: 6px 10px; gap: 4px; border-top: 1px solid var(--c-line); }
.format-card .video-time:not(.resource-modal *) { flex: 1 0 100%; order: 1; text-align: right; }
.format-card .video-status:not(.resource-modal *) { padding-inline: 10px; }
.format-card > .subformat-card-details { padding: 0 12px 12px; }

.subformat-table { max-width: 100%; overflow-x: auto; }
.subformat-table table { width: 100%; margin: 0; border-collapse: collapse; font: 13px/1.6 var(--font-sans); }
.subformat-table :is(th, td) { min-width: 100px; padding: 10px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--c-line); white-space: pre-wrap; overflow-wrap: anywhere; }
.subformat-table th { font-weight: 500; }
.subformat-embed .subformat-table thead th { position: sticky; top: -12px; z-index: 1; background: var(--doc-bg); }
.subformat-table td > span { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; max-width: 32ch; overflow: hidden; }
.subformat-table button { padding: 0; border: 0; background: none; color: var(--doc-fg); font: inherit; text-align: left; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; cursor: pointer; }
.subformat-table button:is(:hover, :focus-visible) { text-decoration: underline; text-underline-offset: 3px; }
.subformat-table :focus-visible { outline-color: var(--c-fg-muted); }
.subformat-copy-value { box-sizing: border-box; width: 100%; padding: 6px 8px; font: 13px var(--font-sans); }
[data-subformat-view="list"] { container-type: inline-size; }
[data-subformat-view="list"] .subformat-columns { flex-direction: column; gap: 20px; overflow-x: visible; }
[data-subformat-view="list"] .subformat-column { flex: none; }
[data-subformat-view="list"] .subformat-cards { min-height: 40px; }
.subformat-list-record { display: grid; grid-template-columns: minmax(120px, 1fr) minmax(180px, 2fr) auto; align-items: center; gap: 4px 12px; margin: 0; padding: 6px 2px; border: 0; border-bottom: 1px solid var(--c-line); border-radius: 0; }
.subformat-list-record > h3 { grid-column: 1; grid-row: 1; }
.subformat-list-record .subformat-card-open { display: block; max-width: 100%; white-space: nowrap; text-overflow: ellipsis; }
.subformat-list-record > .subformat-card-tools { grid-column: 3; grid-row: 1; gap: 0; height: 24px; margin: 0; padding: 0; background: transparent; }
.subformat-list-record .subformat-card-file { margin-top: 8px; font-family: var(--font-sans); white-space: normal; }
.subformat-list-record > .subformat-card-tools :is(.subformat-card-toggle, .subformat-card-copy, .resource-download) { width: 24px; height: 24px; }
.subformat-list-record > .subformat-card-tools :is(.subformat-card-toggle, .subformat-card-copy, .resource-download) svg { width: 12px; height: 12px; }
.subformat-list-record .subformat-card-meta { flex-wrap: nowrap; grid-column: 2; grid-row: 1; min-width: 0; margin: 0; padding: 0; border: 0; gap: 16px; overflow-x: auto; }
.subformat-list-record .subformat-card-meta > div { display: flex; align-items: baseline; gap: 6px; flex: none; min-width: 0; max-width: 32ch; }
.subformat-list-record .subformat-card-meta dt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.subformat-list-record .subformat-card-meta dd { margin: 0; }
.subformat-list-record > .subformat-card-details { grid-column: 1 / -1; margin: 0; }
.subformat-columns[role="region"] { display: block; box-sizing: border-box; max-width: 100%; padding-inline: 0; overflow-x: auto; }
.subformat-list-table { width: 100%; margin: 0; border-collapse: collapse; font: 13px/1.5 var(--font-sans); }
.subformat-list-table > .subformat-list-record { display: table-row-group; border: 0; border-bottom: 1px solid var(--record-color, var(--c-line)); }
.subformat-list-table > :is(thead, tbody) > tr > :is(th, td) { padding: 5px 10px; border: 0; text-align: left; vertical-align: middle; }
.subformat-list-table > thead { border-bottom: 1px solid var(--c-line); }
.subformat-list-table > thead th { background: var(--doc-bg-2); color: var(--c-fg-muted); font-size: 12px; font-weight: 500; white-space: nowrap; }
.subformat-embed .subformat-list-table > thead th { position: sticky; top: -12px; z-index: 1; }
.subformat-list-table > tbody > tr > th { font-weight: 500; }
.subformat-list-table .subformat-card-open, .subformat-list-value > span { display: block; max-width: 32ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.subformat-list-table .subformat-card-tools { height: auto; margin: 0 0 0 auto; padding: 0; gap: 4px; background: transparent; }
.subformat-list-table .subformat-card-tools :is(.subformat-card-toggle, .subformat-card-copy, .resource-download) { width: 28px; height: 28px; }
.subformat-list-table > thead th:last-child, .subformat-list-table > tbody > tr:first-child > td:last-child { position: sticky; right: 0; width: 1%; }
.subformat-list-table > tbody > tr:first-child > td:last-child { background: var(--doc-bg); }
.subformat-list-expanded:has(.subformat-card-details[hidden]) { display: none; }
.subformat-list-table .subformat-card-details { margin: 0; border: 0; }
.format-list-record { grid-template-columns: 56px minmax(120px, 1fr) minmax(0, 1fr) auto; }
.format-list-record > h3 { grid-column: 2; }
.format-list-record .subformat-card-meta { grid-column: 3; }
.format-list-record > .subformat-card-tools { grid-column: 4; }
.format-list-preview { grid-column: 1; grid-row: 1; display: grid; place-items: center; width: 56px; height: 48px; padding: 4px; box-sizing: border-box; overflow: hidden; border: 1px solid var(--c-line); border-radius: 3px; background: var(--doc-bg-2); }
.format-list-preview > * { max-width: 100%; max-height: 100%; overflow: hidden; }
.format-list-preview :is(img, iframe, video, [data-figure-size]):not(.resource-modal *) { width: 46px !important; height: 38px !important; max-height: 38px; object-fit: contain; }
.format-list-preview :is(.codeblk-head, figcaption) { display: none; }
.format-list-preview pre { padding: 0; font-size: 5px; line-height: 1.2; }
@media (hover: hover) and (pointer: fine) {
  .subformat-list-record > .subformat-card-tools :is(.subformat-card-copy, .resource-download) { opacity: 0; }
  .subformat-list-record:is(:hover, :focus-within) > .subformat-card-tools :is(.subformat-card-copy, .resource-download) { opacity: 1; }
}
@container (max-width: 600px) {
  .subformat-list-table > thead th:last-child, .subformat-list-table > tbody > tr:first-child > td:last-child { right: auto; }
  .subformat-list-table .subformat-card-open, .subformat-list-value > span { max-width: min(22ch, 65cqi); }
  .subformat-list-record { grid-template-columns: minmax(0, 1fr) auto; }
  .subformat-list-record > .subformat-card-tools { grid-column: 2; grid-row: 1; }
  .subformat-list-record .subformat-card-meta { grid-column: 1 / -1; grid-row: 2; }
  .format-list-record { grid-template-columns: 48px minmax(0, 1fr) auto; }
  .format-list-record > h3 { grid-column: 2; }
  .format-list-record > .subformat-card-tools { grid-column: 3; grid-row: 1 / 3; }
  .format-list-record .subformat-card-meta { grid-column: 2; grid-row: 2; }
  .format-list-preview { grid-row: 1 / 3; width: 48px; }
  .subformat-filter-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .subformat-filter-row > label:nth-child(3) { grid-column: 1; }
  .subformat-embed-toolbar .subformat-control { flex: 1 1 120px; max-width: none; }
}
@media (max-width: 600px) {
  .subformat-embed > [data-subformat-board], .format-gallery > [data-subformat-board] { max-height: min(480px, 55dvh); }
  .subformat-filter-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .subformat-filters :is(select, input, button), .subformat-embed .subformat-controls button { min-height: 44px; }
  .subformat-embed-toolbar .subformat-search-toggle { width: 44px; height: 44px; }
  .subformat-embed-toolbar .resource-search { height: 42px; }
  .format-collection .subformat-embed-toolbar { flex-wrap: nowrap; gap: 4px; padding-block: 8px; overflow-x: auto; }
  .format-collection .subformat-search-toggle { flex: none; width: 32px; height: 36px; }
  .format-collection .resource-search { flex: 0 0 140px; }
  .format-collection .format-page-count { padding-inline: 0; font-size: 11px; }
  .format-collection .format-view-switch { flex: none; border: 0; }
  .format-view-switch > [data-format-view] { display: none; }
  .format-collection .format-view-switch > .format-view-cycle { display: grid; width: 32px; height: 36px; min-height: 36px; border: 1px solid var(--c-line); border-radius: 4px; }
  .format-collection :is(.format-display-settings, .format-layout) { flex: none; }
  .format-collection .format-layout > button { width: 36px; height: 36px; min-height: 36px; padding: 4px; }
  .format-collection .format-layout > button > .format-grid-boxes { width: 24px; height: 24px; }
  .format-collection :is([data-format-display], [data-subformat-filters], [data-subformat-parameters]) { flex: none; display: grid; place-items: center; position: relative; width: 32px; height: 36px; min-height: 36px; padding: 0; }
  .format-collection :is([data-format-display] > span, .format-control-text) { display: none; }
  .format-filter-count { position: absolute; top: -4px; right: 0; padding-inline: 2px; background: var(--doc-bg); font-size: 10px; }
  .format-collection .format-folder { position: relative; flex: 0 0 32px; height: 36px; max-width: 32px; }
  .format-folder > .subformat-control-label { display: none; }
  .format-folder-icon { display: grid; place-items: center; width: 32px; height: 36px; box-sizing: border-box; border: 1px solid var(--c-line); border-radius: 4px; }
  .format-folder[data-active="true"] .format-folder-icon { color: var(--doc-accent); }
  .format-folder:focus-within { outline: 2px solid var(--doc-accent); outline-offset: 1px; }
  .format-folder > select { position: absolute; inset: 0; min-height: 36px; height: 36px; opacity: 0; cursor: pointer; }
  .format-card-header { flex-wrap: wrap; }
  .format-card-header > h3 { flex-basis: calc(100% - 60px); }
  .format-card-header .subformat-card-tools { margin-left: auto; }
  .format-card-header .subformat-card-tools :is(button, .resource-download), .format-card .video-controls:not(.resource-modal *) > button { width: 40px; height: 40px; }
}
@media (max-width: 360px) {
  .format-collection .subformat-embed-toolbar { gap: 2px; }
  .format-collection :is(.subformat-search-toggle, .format-view-switch > .format-view-cycle, [data-format-display], [data-subformat-filters], [data-subformat-parameters], .format-folder-icon) { width: 28px; }
  .format-collection .format-folder { flex-basis: 28px; max-width: 28px; }
  .format-collection .format-layout > button { width: 32px; }
}
.subformat-icon-form { flex: 1 0 100%; min-width: 0; padding-block: 8px; }
.subformat-icon-form fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
.subformat-icon-form label { display: flex; flex-direction: column; gap: 6px; text-align: left; }
.subformat-icon-form input { box-sizing: border-box; width: 100%; min-width: 0; padding: 8px; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: 12px/1.6 var(--doc-mono); }
.subformat-icon-form p { margin: 8px 0 12px; color: var(--c-fg-muted); font-size: 12px; }
.subformat-icon-form :focus-visible { outline-color: var(--c-fg-muted); }
.subformat-create-form .subformat-register-icon { flex: none; padding: 12px; margin: 0; font-size: 12px; }
.subformat-drag-preview { position: fixed; z-index: 1000; box-sizing: border-box; pointer-events: none; background: var(--c-bg1); will-change: transform; }
.app-dialog { width: min(460px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 22px;
  color: var(--c-fg); background: color-mix(in srgb, var(--c-bg1) 90%, transparent);
  border: 1px solid var(--c-fg-faint); border-radius: 10px; box-shadow: 0 16px 48px var(--c-shadow); backdrop-filter: blur(16px); }
.app-dialog::backdrop { background: #0005; backdrop-filter: blur(2px); }
.app-dialog h2 { margin: 0 0 14px; font-size: 16px; overflow-wrap: anywhere; }
.app-dialog p { margin: 0 0 22px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--c-fg-muted); }
.dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.app-dialog button { padding: 7px 14px; color: inherit; background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 5px; cursor: pointer; }
.app-dialog button:hover { background: var(--c-raised); border-color: var(--c-fg-muted); }
.app-dialog button:focus-visible { outline-color: var(--c-fg-muted); }
.sidebar-removal, .removal-summary { margin-bottom: 18px; min-width: 0; }
.sidebar-removal [hidden] { display: none; }
.removal-scroll, .removal-summary { max-height: min(58dvh, 440px); overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
.removal-tree, .removal-tree ul { list-style: none; margin: 0; padding: 0; }
.removal-tree .nav-tree { --nav-pad: min(calc(4px + var(--removal-depth) * 23px), 40%); --nav-line: calc(var(--nav-pad) - 16px); }
.removal-tree .nav-tree > .nav-item > .nav-row::before { width: 11px; }
.removal-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; min-height: 36px; padding: 2px 4px 2px var(--nav-pad, 4px); }
.removal-row > label { display: flex; align-items: center; gap: 8px; min-height: 30px; min-width: 0; cursor: pointer; }
.removal-row label span { overflow-wrap: anywhere; }
.removal-row:focus-within, .removal-row:hover { background: var(--c-raised); }
.removal-all { position: sticky; inset-block-start: 0; z-index: 4; border-bottom: 1px solid var(--c-line); background: var(--c-bg1); font-weight: 600; }
.removal-modes { flex: none; display: inline-flex; overflow: hidden; border: 1px solid var(--c-line); border-radius: 5px; }
.removal-modes button { display: grid; place-items: center; min-width: 30px; height: 28px; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--c-fg-muted); }
.removal-modes button + button { border-inline-start: 1px solid var(--c-line); }
.removal-modes button[aria-pressed=true] { color: var(--c-fg); background: var(--c-line); }
.removal-modes button:disabled { opacity: .4; cursor: default; }
.removal-modes button:focus-visible { outline-offset: -3px; }
.removal-sources { margin-inline-start: calc(var(--nav-pad, 4px) + 23px); font-size: 12px; }
.removal-sources label { display: flex; align-items: center; gap: 8px; min-height: 30px; overflow-wrap: anywhere; }
.removal-summary > * + * { border-top: 1px solid var(--c-line); }
.removal-stat { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; gap: 8px; align-items: center; min-height: 38px; padding: 4px; }
.removal-stat::before { content: ""; }
summary.removal-stat { cursor: pointer; list-style: none; }
summary.removal-stat::-webkit-details-marker { display: none; }
summary.removal-stat::before { width: 5px; height: 5px; border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(-45deg); }
details[open] > summary.removal-stat::before { transform: rotate(45deg); }
.removal-stat strong { font-variant-numeric: tabular-nums; }
.removal-subtotal { position: relative; padding-inline-start: 20px; color: var(--c-fg-muted); }
.removal-subtotal::before { content: ""; position: absolute; inset-inline-start: 7px; inset-block-start: 0; width: 10px; height: 19px; border-inline-start: 1px solid var(--c-line); border-block-end: 1px solid var(--c-line); pointer-events: none; }
.removal-summary ul { margin: 0 0 8px; padding-inline-start: 38px; overflow-wrap: anywhere; }
.removal-summary li { padding-block: 2px; }
.removal-summary code { color: var(--c-fg-muted); }
.app-dialog:has(.removal-summary) .dialog-actions > :first-child { margin-inline-end: auto; }
@media (forced-colors: active) { .removal-modes button[aria-pressed=true] { outline: 1px solid Highlight; outline-offset: -2px; } }
@media (pointer: coarse) {
  .removal-row, .removal-row label, .removal-modes button { min-height: 44px; }
  .removal-modes button { min-width: 44px; }
}
.app-dialog button.danger { color: var(--c-danger); }
.file-placement, .icon-picker { display: grid; gap: 14px; margin-bottom: 18px; }
.file-placement label, .branch-creation label { display: grid; gap: 5px; font-weight: 600; }
.file-placement :is(input, select), .icon-picker input[type=search], .branch-creation :is(input:not([type=checkbox]), select) { width: 100%; box-sizing: border-box; min-width: 0; min-height: 34px; padding: 5px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); color: var(--c-fg); font: inherit; }
.app-dialog.branch-creation { background: var(--c-surface); border-color: var(--c-line); }
.branch-creation :is(input:not([type=checkbox]), select) { font-weight: var(--fw-body); }
.branch-creation input::placeholder { color: var(--c-fg-faint); }
.branch-creation input:focus { border-color: var(--c-fg-muted); outline: 2px solid transparent; }
.branch-creation p { margin-top: 8px; font-size: 12px; text-wrap: balance; }
.branch-creation button:disabled { background: var(--c-raised); color: var(--c-fg-faint); border-color: transparent; cursor: default; }
.file-placement-list { max-height: min(36dvh, 280px); overflow: auto; padding: 0; margin: 0; list-style: none; }
.file-placement-list li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 4px 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--c-line); overflow-wrap: anywhere; }
.file-placement-list li > :is(small, select, input) { grid-column: 2; }
.file-placement-list small, .icon-picker small { color: var(--c-fg-muted); }
.file-placement-list svg { display: block; color: var(--c-fg-muted); }
.icon-picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(110px, 100%), 1fr)); gap: 6px; max-height: min(48dvh, 360px); overflow: auto; }
.icon-picker-grid button { display: grid; gap: 3px; align-content: start; justify-items: center; overflow-wrap: anywhere; min-width: 0; }
.icon-picker-grid button[hidden] { display: none; }
.icon-picker-grid img { width: 36px; height: 36px; object-fit: contain; margin: 3px 0 5px; }
.icon-picker > button { justify-self: start; }
.app-dialog:has(.file-placement) .dialog-actions button:last-child,
.branch-creation .dialog-actions button:last-child:enabled:not(.danger) { color: var(--c-bg0); background: var(--c-fg); }

.history-dialog input { box-sizing: border-box; width: 100%; padding: 8px; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: inherit; }
.presence-fields, .presence-fields label { display: grid; gap: 6px; }
.presence-fields { gap: 10px; }
#editor-presence-status { flex: none; max-height: 3.5em; overflow: auto; overflow-wrap: anywhere; padding: 4px 10px; border-bottom: 1px solid var(--c-line); color: var(--c-fg-muted); font-size: 12px; }
.history-dialog ul { max-height: 50dvh; margin: 12px 0 20px; padding: 0; overflow-y: auto; list-style: none; color: var(--c-fg-muted); }
.history-dialog li { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.history-dialog li span { flex: 1; overflow-wrap: anywhere; }
.subformat-page-name { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 20px; padding: 8px; color: var(--c-fg); background: var(--c-bg0); border: 1px solid var(--c-line); border-radius: 4px; font: inherit; }
.subformat-page .resource-query { flex-wrap: wrap; max-width: none; }
.subformat-page .resource-toolbar { align-items: flex-end; }
.subformat-page [data-subformat-page] > .resource-toolbar { min-width: min(100%, 160px); }
.subformat-page .subformat-columns { padding-top: 20px; }
.subformat-detail-path { color: var(--c-fg-muted); font: 11px var(--doc-mono); overflow-wrap: anywhere; }
.subformat-detail dl { display: grid; gap: 14px; margin: 20px 0; }
.subformat-detail dt { font-size: 12px; }
.json-schema-page { overflow-wrap: anywhere; font-family: var(--reader-font, var(--font-sans)); }
.json-schema-page > p { color: var(--doc-fg-2); font-size: 12px; }
.json-schema { margin-block: 20px; }
.json-schema-node { min-width: 0; border-top: 1px solid var(--doc-border); }
.json-schema-page details > summary { display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  min-height: 36px; padding: 8px 6px; list-style: none; color: var(--doc-fg); opacity: 1; }
.json-schema-page details > summary:hover { background: var(--doc-panel-2); }
.json-schema-page details > summary:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: -2px; }
.json-schema-node > summary > code { min-width: 0; font-size: 1em; font-weight: 500; }
.json-schema-type, .json-schema-required { color: var(--doc-fg-2); font-size: 12px; }
.json-schema-required { margin-left: auto; }
.json-schema-body { min-width: 0; padding: 0 6px 12px 22px; }
.json-schema-body p { margin: 4px 0 12px; white-space: pre-wrap; }
.json-schema-rules { margin: 12px 0; }
.json-schema-rules > div { display: grid; grid-template-columns: minmax(100px, 1fr) minmax(0, 3fr); gap: 12px; padding-block: 4px; }
.json-schema-rules dt { color: var(--doc-fg-2); }
.json-schema-rules dd { margin: 0; white-space: pre-wrap; }
.json-schema-keyword { padding-top: 12px; color: var(--doc-fg-2); }
.json-schema code { padding: 0; background: none; }
@media (max-width: 600px) {
  .subformat-schema-link { min-height: 44px; }
  .json-schema-page details > summary { min-height: 44px; }
  .json-schema-body { padding-left: 10px; }
  .json-schema-rules > div { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
.resource-item { min-width: 0; margin: 0; padding: 0; border: 0; }
.resource-item[hidden], .resource-empty[hidden] { display: none; }
.resource-item > summary { display: flex; align-items: center; gap: 8px; min-width: 0; height: 28px; padding: 0 6px;
  list-style: none; color: var(--doc-fg); font-size: 13px; cursor: pointer; }
.resource-item > summary::-webkit-details-marker, .json-schema-page summary::-webkit-details-marker { display: none; }
.resource-item > summary::before, .json-schema-page details > summary::before { content: ""; flex: none; width: 5px; height: 5px; margin: 0 4px 0 2px;
  border-right: 1px solid var(--doc-fg-3); border-bottom: 1px solid var(--doc-fg-3); transform: rotate(-45deg); }
.resource-item[open] > summary::before, .json-schema-page details[open] > summary::before { transform: rotate(45deg); }
.resource-item > summary:hover { background: var(--c-surface); }
.resource-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.resource-item a.resource-name { color: inherit; text-decoration: none; }
.resource-item a.resource-name:hover { color: var(--doc-accent); text-decoration: underline; }
.resource-body { min-width: 0; padding: 6px 8px 10px 24px; }
.resource-source { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; max-width: 100%;
  overflow: hidden; white-space: nowrap; color: var(--doc-fg-3); font-family: var(--doc-mono); font-size: 11px; text-decoration: none; }
.resource-item > summary > .resource-source { margin-left: auto; max-width: 50%; }
.resource-source:hover { color: var(--doc-accent); text-decoration: underline; }
.resource-source span { flex: none; opacity: .7; }
.resource-source .resource-source-file { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; opacity: 1; }
.resource-badge { flex: none; color: var(--doc-fg-2); font: 11px var(--doc-mono); }
.resource-item .codeblk { margin: 0; }
.resource-item .codeblk > pre { max-height: 260px; overflow: auto; }
.resource-usage { flex: none; margin-left: auto; color: var(--doc-fg-3); font-size: 11px; font-variant-numeric: tabular-nums; }
.resource-sources { display: flex; flex-direction: column; gap: 4px; }
[data-resource-page] { container-type: inline-size; }
[data-resource-page] .resource-search { flex-basis: 220px; color: var(--doc-fg-2); }
[data-resource-page] .resource-search input::placeholder { color: var(--doc-fg-2); }
[data-resource-page] .resource-code { border-bottom: 1px solid var(--doc-border); }
[data-resource-page] .resource-code > summary { height: auto; min-height: 28px; }
[data-resource-page] .resource-code > summary > .resource-source:only-of-type { max-width: 100%; }
[data-resource-page] .resource-body { padding: 4px 6px 12px; }
[data-resource-page] .resource-body > :is(.fig, .data-table, .callout) { margin-block: 0; }
[data-resource-page] .resource-body > .resource-sources { margin-bottom: 8px; }
[data-resource-page] [data-resource-group="callouth"] .callout { border: 0; border-radius: 0; padding: 0; max-width: 75ch; background: transparent; }
[data-resource-page] [data-resource-group="callouth"] .callout-body { font-size: 13.5px; }
[data-resource-page] [data-resource-group="callouth"] .callout-body > p:first-child { font-size: inherit; }
[data-resource-page] :is([data-resource-group="csv"], [data-resource-group="tsv"]) .data-table-scroll { border-radius: 0; }
.resource-term { margin: 4px 0; font: 13.5px/1.4 var(--font-sans); }
.resource-term .terms { margin: 0; }
.resource-term .dict-card { padding: 0 8px 4px; }
.resource-term legend { gap: 4px; padding-inline: 2px; font-size: 13.5px; }
.resource-term .term-definition { margin: 0; line-height: 1.4; }
.resource-term-sources { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px;
  min-width: 0; padding: 0 8px; color: var(--doc-fg-2); font-size: 11px; }
.resource-term-sources > .resource-source { min-height: 24px; color: inherit; }
.resource-term-sources > details { min-width: 0; max-width: 100%; }
.resource-term-sources summary { width: fit-content; min-height: 24px; cursor: pointer; }
.resource-term-sources :is(a, summary):focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 2px; }
.resource-empty { padding: 20px 6px; color: var(--doc-fg-3); font-size: 12px; }
.resource-errors { margin: 0 0 16px; color: var(--doc-danger); font-size: 12px; overflow-wrap: anywhere; }
.resource-errors summary { cursor: pointer; }
.resource-library .resource-tabs { margin-bottom: 8px; }
.resource-library .files-viewport { max-height: calc(100dvh - 76px); min-height: 0; }
.resource-library .files-table :is(th, td) { border: 0; }
.resource-library .files-table thead th { position: sticky; top: 0; z-index: 1; border-bottom: 1px solid var(--c-line); background: var(--c-bg1); font-size: 11px; color: var(--c-fg-muted); font-weight: 500; }
@media(max-width:600px) { .resource-tabs a { padding-inline: 10px; } .resource-toolbar { gap: 8px; } }
`;

    // edit mode only (right panel / new doc form). Uses the reader's shared background / rules and
    // button / input styles. To keep CM as wide as possible the fm is compact, and the toggles
    // (autosave / correspondence display / fm visibility) are gathered in the header gear's
    // menu. Width is drag-resizable.
    const EDIT_CSS = `
${GIT_CSS}
#sidebar dooc-editor-buttons[data-buttons] { --editor-buttons-width: calc(var(--nav-available-width) - 1px); flex: none; margin: 4px 8px 0; }
body.line-wrap-off .cm-content { white-space: pre; }
a.file-editor-title { color: inherit; text-decoration: none; }
a.file-editor-title:hover { color: var(--c-accent); text-decoration: underline; }
#cm .cm-lineNumbers .cm-gutterElement:hover { color: var(--c-accent); text-decoration: underline; cursor: pointer; }
#panel .cm-lineNumbers .cm-gutterElement.cm-issue { color: var(--c-danger); font-weight: 650; background-color: color-mix(in srgb, var(--c-danger) 10%, transparent); }
body.git-diff-hidden .cm-lineNumbers :is(.cm-git-added, .cm-git-modified, .cm-git-deleted-start, .cm-git-deleted-end) { box-shadow: none; }
body.git-diff-hidden .cm-line:is(.cm-git-added, .cm-git-modified, .cm-git-deleted-start, .cm-git-deleted-end) { background-color: transparent; }
#site-title .nav-rename-form { inset: 0; padding: 0; }
#site-icon-slot .nav-icon-pick { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
#site-icon-slot:hover, #site-icon-slot:focus-within, #sidebar-head.over #site-icon-slot { background: var(--c-line); border-radius: 3px; }
#site-icon-slot:focus-within, #sidebar-head.over #site-icon-slot { outline: 1px solid var(--c-fg-muted); outline-offset: 2px; }
body.sidebar-closed #site-icon-slot .nav-icon-pick { display: none; }
/* Right panel = header / properties / editor stacked on one surface, separated by rules (no
   nested frames). */
#panel { width: var(--panel-width, min(760px, 52vw)); flex-shrink: 0; position: sticky; top: 0; height: 100dvh; container: editor-panel / inline-size;
  display: flex; flex-direction: column; font-size: 12.5px; line-height: 1.6;
  border-left: 1px solid var(--c-line); background: var(--c-bg1); }
body.textfile-open #phead :is(#status, #split-preview) { display: none; }
body.textfile-open${stateOn("textfile-locked", 1, 2)} #phead #save { display: none; }
#file-editor { display: flex; flex-direction: column; flex: 1; min-height: 0; color: var(--doc-fg); background: var(--doc-bg); }
.file-editor-heading { display: flex; align-items: center; flex: 1; min-width: 0; gap: 6px; margin-left: 6px; color: var(--c-fg-muted); }
.file-editor-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--doc-mono); }
.file-editor-heading .cm-textfile-controls { display: inline-flex; align-items: center; flex: none; gap: 2px; }
.file-editor-heading .cm-textfile-save-status { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-editor-heading .cm-inline-fold { display: none; }
.file-editor-heading [hidden] { display: none; }
#file-editor > .cm-textfile { display: flex; flex-direction: column; flex: 1; min-height: 0; }
#file-editor .cm-textfile-editor { flex: 1; min-height: 0; }
#file-editor .cm-editor { height: 100%; }
#file-editor .cm-scroller { overflow: auto; }
#file-editor .cm-textfile-status { padding: 8px 12px; white-space: pre-wrap; }
#file-editor .cm-textfile-status[hidden] { display: none; }
#file-editor .cm-textfile-status.error { color: var(--doc-danger); }
#file-editor:is([data-subformat-register], [data-subformat-record]) { position: static; width: auto; max-height: none; padding: 0; border: 0; border-radius: 0; overflow: hidden; }
#file-editor:is([data-subformat-register], [data-subformat-record]) fieldset { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.subformat-register-fields { display: grid; flex: 1; min-width: 0; grid-template-columns: minmax(0, .5fr) 60px minmax(0, 1.5fr); gap: 6px; margin: 0; padding: 0; border: 0; }
.subformat-register-fields :is(input, select) { width: 100%; min-width: 0; height: 28px; padding: 4px; background: transparent; color: var(--c-fg); border: 0; border-bottom: 1px solid var(--c-line); border-radius: 0; font: 12px/18px var(--font-sans); }
.subformat-register-fields > input:hover, .subformat-register-fields > input:focus-visible { background: transparent; outline: none; border-bottom-color: var(--c-fg-muted); }
.subformat-register-fields .language-select { min-width: 0; }
.subformat-register-fields .subformat-control { align-self: center; min-width: 0; max-width: none; margin: 3px 0 0; }
.subformat-register-fields .subformat-control-label { top: -5px; left: 5px; padding: 0 3px; font-size: 9px; line-height: 10px; }
.subformat-register-fields .language-select-input { height: 24px; padding: 4px 18px 1px 6px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); font-size: 11px; line-height: 16px; }
.subformat-register-fields .language-select::after { right: 6px; top: 9px; width: 4px; height: 4px; }
.subformat-register-fields :disabled { opacity: .5; }
.subformat-register-fields > input[name="file"] { grid-column: 1 / -1; }
.subformat-register-fields input::placeholder { color: var(--c-fg-muted); opacity: 1; }
.subformat-register-fields input[name="schema"]:not([placeholder="path"])::placeholder { opacity: .55; }
#phead:has(.subformat-register-fields) { padding-inline: 6px; }
.file-editor-heading:has(.subformat-register-fields) { gap: 4px; margin-left: 2px; }
[data-subformat-schema-editor] { flex: 1; min-height: 0; }
#file-editor:is([data-subformat-register], [data-subformat-record]) .subformat-create-actions { flex: none; padding: 10px 14px; border-top: 1px solid var(--c-line); }
#file-editor:is([data-subformat-register], [data-subformat-record]) [hidden] { display: none; }
.schema-editor-host { display: flex; flex-direction: column; min-height: 0; }
.schema-editor-host > .cm-editor { flex: 1; min-height: 0; }
.schema-editor-host > [hidden] { display: none !important; }
.schema-mode-switch:focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.schema-builder { flex: 1; min-height: 0; overflow: auto; container-type: inline-size; padding: 8px 12px 24px; color: var(--c-fg); font: 12px/1.6 var(--font-sans); }
.schema-builder label { display: flex; align-items: stretch; flex-direction: column; gap: 4px; min-width: 0; margin: 0; color: var(--c-fg-muted); font-size: 11px; }
.schema-builder :is(input, select, textarea, button) { box-sizing: border-box; min-width: 0; min-height: 0; max-width: 100%; padding: 6px 7px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg0); color: var(--c-fg); font: 12px/1.5 var(--font-sans); }
.schema-builder :is(input:not([type="checkbox"]), select, textarea) { padding: 4px 6px; border: 0; border-radius: 3px; background: var(--c-bg1); }
.schema-builder :is(input:not([type="checkbox"]), select, textarea):hover { background: var(--c-raised); }
.schema-builder :is(input:not([type="checkbox"]), select, textarea):focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.schema-builder :is(select, input.language-select-input):focus-visible { outline: none; background: var(--c-raised); }
.schema-builder .schema-type-control { display: block; min-width: 0; max-width: none; margin: 0; }
.schema-builder .schema-type-control .language-select-input { height: 28px; padding: 5px 22px 2px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-bg1); }
.schema-type-control .language-select::after { right: 8px; top: 10px; width: 5px; height: 5px; }
.schema-builder .schema-type-control > .subformat-control-label { padding: 0 4px; }
.schema-builder :is(input, textarea) { width: 100%; }
.schema-builder textarea { resize: vertical; }
:is(.schema-builder, .sidebar-removal, .merge-filter-menu) input[type="checkbox"] { flex: none; width: 14px; height: 14px; margin: 0; padding: 0; border-color: var(--c-fg-muted); border-radius: 3px; background: transparent; }
:is(.schema-builder, .sidebar-removal, .merge-filter-menu) input[type="checkbox"]:checked { border-color: var(--c-fg-muted); }
:is(.schema-builder, .sidebar-removal, .merge-filter-menu) input[type="checkbox"]:checked::after { left: 4px; top: 1px; width: 3px; height: 7px; border-color: var(--c-fg); border-width: 0 1.5px 1.5px 0; }
:is(.schema-builder, .sidebar-removal, .merge-filter-menu) input[type="checkbox"]:indeterminate::after { left: 50%; top: 50%; width: 7px; height: 0; border: 0; border-top: 1.5px solid var(--c-fg); transform: translate(-50%, -50%); }
:is(.schema-builder, .sidebar-removal, .merge-filter-menu) input[type="checkbox"]:focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 3px; }
.schema-builder button { cursor: pointer; }
.schema-builder button:hover { background: var(--c-raised); }
.schema-builder button:disabled { opacity: .45; cursor: default; }
.schema-field { position: relative; min-width: 0; }
.schema-builder > :is(.schema-field, .schema-add-field, .schema-draft-details) { max-width: 560px; }
.schema-builder > .schema-field { margin-bottom: 12px; }
.schema-root-settings { max-width: 560px; margin-block: 12px; }
.schema-root-settings > summary { cursor: pointer; }
.schema-field-row, .schema-add-field { position: relative; display: grid; grid-template-columns: minmax(0, 260px) 112px minmax(128px, 1fr); align-items: center; gap: 8px; padding: 6px 0 2px; }
.schema-field-name { display: flex; align-items: center; gap: 2px; min-width: 0; }
.schema-field-name > :first-child { flex: 1; min-width: 0; }
.schema-field-name > label:first-child > span, .schema-add-field > label:first-child > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.schema-builder .schema-required { flex: none; display: flex; flex-direction: row-reverse; align-items: center; gap: 4px; padding-inline: 4px; white-space: nowrap; cursor: pointer; }
.schema-field-row .language-select, .schema-add-field .language-select { flex: 1; min-width: 0; }
.schema-children { container-type: inline-size; margin: 2px 0 0 8px; padding-left: 13px; }
.schema-children > .schema-field::before { content: ""; position: absolute; left: -13px; top: 0; height: 20px; border-left: 1px solid var(--c-line-soft); }
.schema-children > .schema-field:has(~ .schema-field, ~ .schema-add-field)::before { height: auto; bottom: 0; }
.schema-children > .schema-field > .schema-field-row::before { content: ""; position: absolute; left: -13px; top: 20px; width: 9px; border-top: 1px solid var(--c-line-soft); }
.schema-children > .schema-add-field::before { content: ""; position: absolute; left: -13px; top: 0; width: 8px; height: 22px; border-left: 1px solid var(--c-line-soft); border-bottom: 1px solid var(--c-line-soft); }
.schema-builder .schema-extra-fields { flex-direction: row-reverse; align-items: center; justify-content: flex-end; gap: 8px; min-height: 28px; width: fit-content; cursor: pointer; }
.schema-expand[aria-expanded="true"] svg { transform: rotate(180deg); }
.schema-field-details { container-type: inline-size; }
.schema-field-details[hidden] { display: none; }
.schema-field-actions { justify-self: end; display: flex; gap: 2px; }
.schema-field-actions button, .schema-field-name button { display: grid; place-items: center; width: 24px; height: 28px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: var(--c-fg-muted); }
.schema-field-name > button, .schema-field-name > div { flex: none; }
.schema-expand:disabled { visibility: hidden; }
.schema-item-name { padding-left: 6px; height: 28px; line-height: 28px; color: var(--c-fg-muted); }
.schema-parameter-menu { width: 184px; overflow-y: auto; }
.schema-parameter-menu .language-options button { height: auto; min-height: 28px; width: 100%; display: block; padding: 5px 8px; text-align: left; }
.schema-parameter-menu .language-options button:focus-visible { background: var(--c-raised); outline: none; }
.schema-parameter-group { margin: 10px 0 16px 24px; }
.schema-parameter { display: grid; grid-template-columns: minmax(0, 1fr) 24px; align-items: center; gap: 2px; min-width: 0; grid-column: 1 / -1; }
.schema-parameter[data-schema-bound="min"] { grid-column: 1; }
.schema-parameter[data-schema-bound="max"] { grid-column: 2; }
.schema-parameter label { display: grid; grid-template-columns: 100px minmax(0, 1fr); align-items: center; gap: 8px; }
.schema-parameter label > span { overflow-wrap: anywhere; }
.schema-parameter-help { grid-column: 1 / -1; color: var(--c-fg-muted); overflow-wrap: anywhere; }
.schema-parameter label:has(> textarea) { align-items: start; }
.schema-parameter label:has(> input[type="checkbox"]) { display: flex; flex-direction: row-reverse; align-items: center; justify-content: flex-end; gap: 8px; min-height: 28px; cursor: pointer; }
.schema-parameter > button { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; background: transparent; color: var(--c-fg-muted); }
.schema-parameter:has(textarea) > button { align-self: start; }
.schema-builder [hidden] { display: none; }
.schema-parameters { display: grid; gap: 6px; }
.schema-parameter-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.schema-parameter-row:not(.schema-range) > .schema-parameter { grid-column: 1 / -1; }
.schema-range { grid-template-columns: minmax(0, 1fr) minmax(48px, .7fr) minmax(0, 1fr); align-items: center; }
.schema-range .schema-parameter { grid-row: 1; }
.schema-range [data-schema-bound="max"] { grid-column: 3; }
.schema-range .schema-parameter label { grid-template-columns: minmax(0, 1fr) 60px; gap: 4px; }
.schema-range .schema-parameter input { font-variant-numeric: tabular-nums; }
.schema-range-track { position: relative; grid-column: 1 / -1; height: 24px; }
.schema-range > .schema-range-track { grid-column: 2; grid-row: 1; }
.schema-range-track::before, .schema-range-track > span { content: ""; position: absolute; top: 11px; left: 5px; right: 5px; height: 2px; background: var(--c-line); }
.schema-range-track > span { left: calc(5px + (100% - 10px) * var(--range-min)); right: calc(5px + (100% - 10px) * (1 - var(--range-max))); background: var(--c-fg-muted); }
.schema-builder .schema-range-track input { appearance: none; position: absolute; inset: 0; width: 100%; height: 24px; margin: 0; padding: 0; border: 0; background: transparent; pointer-events: none; }
.schema-range-track input::-webkit-slider-runnable-track { height: 2px; background: transparent; }
.schema-range-track input::-webkit-slider-thumb { appearance: none; width: 10px; height: 10px; margin-top: -4px; border: 0; border-radius: 50%; background: var(--c-fg-muted); pointer-events: auto; cursor: ew-resize; }
.schema-range-track input::-moz-range-track { height: 2px; background: transparent; }
.schema-range-track input::-moz-range-thumb { width: 10px; height: 10px; border: 0; border-radius: 50%; background: var(--c-fg-muted); pointer-events: auto; cursor: ew-resize; }
.schema-range-track input:focus-visible { z-index: 1; }
.schema-range-track input:disabled { opacity: .45; }
.schema-range-track input:disabled::-webkit-slider-thumb { pointer-events: none; }
.schema-range-track input:disabled::-moz-range-thumb { pointer-events: none; }
.schema-add-field { padding: 8px 0 4px; }
.schema-add-actions { justify-self: end; display: flex; align-items: center; }
.schema-add-actions > button { min-height: 28px; padding: 4px; white-space: nowrap; }
.schema-add-actions > button + button { margin-left: 4px; border: 0; background: transparent; color: var(--c-fg-muted); }
.schema-builder input[aria-invalid="true"], .schema-builder input[aria-invalid="true"]:focus-visible, .subformat-register-fields input:user-invalid { outline: 1px solid var(--c-danger); outline-offset: 1px; }
.schema-json-note { margin: 8px 0 0; color: var(--c-fg-muted); font-size: 11px; }
.schema-builder .schema-extra-fields { margin: 6px 0; }
.subformat-value-form fieldset { min-width: 0; margin: 12px 0; padding: 0 12px; border: 0; }
.subformat-value-form legend { max-width: 100%; padding-inline: 4px; overflow-wrap: anywhere; color: var(--c-fg-muted); font-size: 11px; }
.subformat-value-form .subformat-value-field { padding: 0 6px 6px; border-radius: 4px; }
.subformat-value-form small { overflow-wrap: anywhere; }
.schema-builder.subformat-value-form :is(input:not([type="checkbox"]), select, textarea, .language-select-input):is(:enabled, :disabled, :hover, :focus-visible) { border: 0; background: transparent; }
.schema-builder.subformat-value-form :is(input, select, textarea):focus-visible:not([aria-invalid="true"]) { outline: 1px solid var(--c-fg-muted); outline-offset: 1px; }
.date-control { position: relative; }
.schema-builder .date-control > input { padding-right: 34px; font-variant-numeric: tabular-nums; }
.schema-builder .date-trigger { position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 30px; height: 100%; padding: 0; border: 0; background: transparent; color: var(--c-fg-muted); }
.schema-builder .date-picker { box-sizing: border-box; width: min(272px, calc(100vw - 16px)); padding: 10px; overflow-y: auto; }
.date-picker-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.date-picker-header > span { color: var(--c-fg); font-weight: 500; }
.schema-builder .date-picker button { display: grid; place-items: center; height: 32px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: var(--c-fg); font: inherit; font-variant-numeric: tabular-nums; }
.schema-builder .date-picker button:is(:hover, :focus-visible) { background: var(--c-raised); }
.schema-builder .date-picker button:focus-visible { outline: 1px solid var(--c-accent); outline-offset: -1px; }
.date-picker-header button { width: 32px; }
.date-picker table { width: 100%; margin: 0; border: 0; border-collapse: collapse; table-layout: fixed; }
.date-picker :is(th, td) { padding: 0; border: 0; text-align: center; }
.date-picker th { height: 28px; color: var(--c-fg-muted); font-size: 11px; font-weight: inherit; }
.date-picker td button { position: relative; width: 100%; }
.schema-builder .date-picker [data-outside="true"] { color: var(--c-fg-muted); }
.schema-builder .date-picker [aria-selected="true"] button { background: var(--c-raised); box-shadow: inset 0 0 0 1px var(--c-accent); }
.date-picker [aria-current="date"]::after { content: ""; position: absolute; bottom: 3px; width: 3px; height: 3px; border-radius: 50%; background: var(--c-accent); }
.date-picker-footer { display: flex; justify-content: space-between; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--c-line); }
.schema-builder .date-picker-footer button { padding-inline: 8px; color: var(--c-fg-muted); }
@container(max-width:440px) { .schema-field-row, .schema-add-field { grid-template-columns: minmax(0, 1fr) 128px; } .schema-field-row > :first-child, .schema-add-field > :first-child { grid-column: 1 / -1; } }
@container(max-width:440px) { .schema-add-field { grid-template-columns: minmax(0, 1fr) auto; } }
@container(max-width:440px) { .schema-range { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 8px; } .schema-range [data-schema-bound="max"] { grid-column: 2; } .schema-range > .schema-range-track { grid-column: 1 / -1; grid-row: 2; } .schema-range .schema-parameter label { grid-template-columns: minmax(0, 1fr); gap: 0; } }

/* Workspace and document controls share the editor's compact header. */
#phead { flex: none; display: grid; grid-template-columns: minmax(32px, 1fr) clamp(144px, calc(100% - 160px), clamp(280px, calc(var(--workspace-labels-width, 0px) + 150px), 560px)) minmax(max-content, 1fr); align-items: center; gap: 4px; height: 36px; padding: 0 6px; container: editor-header / inline-size;
  border-bottom: 1px solid var(--c-line); }
#editor-header-context, #editor-header-actions { display: flex; align-items: center; gap: 2px; min-width: 0; }
#editor-header-actions { justify-content: flex-end; }
#editor-header-workspace { display: flex; align-items: center; gap: 4px; width: 100%; min-width: 0; }
#editor-header-workspace .workspace-select { display: flex; align-items: center; justify-content: center; flex: 1 1 0; min-width: 0; }
.workspace-select .pbtn[hidden] { display: none; }
.workspace-select .workspace-commit[data-pending=true], .workspace-select .workspace-pull,
#phead:has(#save:is([data-state=pending], [data-state=saving], [data-state=error])) .workspace-select .workspace-commit { color: var(--c-accent); }
.workspace-select .pbtn:disabled, .workspace-picker .language-options button:disabled { cursor: default; }
/* Keep the branch name visible during a workspace switch. */
.workspace-select .workspace-picker-input[aria-disabled="true"] { opacity: 1; cursor: default; }
.workspace-select .pbtn:focus-visible { outline: 1px solid currentColor; outline-offset: -2px; }
.workspace-select .git-icon { display: flex; }
#editor-header-workspace:not(:has(.merge-comparison:not([hidden]))) .workspace-select:has(.pbtn:not([hidden])) .workspace-picker-input { max-width: max(32px, var(--workspace-label-width, 100%)); }
/* Where the browser can size a field to its text, the branch name is never measured by script. */
@supports (field-sizing: content) {
  #editor-header-workspace:not(:has(.merge-comparison:not([hidden]))) .workspace-select:has(.pbtn:not([hidden])) .workspace-picker-input { field-sizing: content; width: auto; max-width: 100%; }
}
@media (pointer: coarse) {
  #editor-header-workspace .workspace-select { min-height: 32px; }
  .workspace-select .pbtn { width: 32px; height: 32px; }
}
@container editor-header (max-width: 350px) {
  #editor-header-workspace[data-split=true] .workspace-select .pbtn { width: 23px; }
  #editor-header-workspace[data-split=true] .workspace-select[data-active=true] { flex-grow: 1.8; }
}
#editor-header-context .file-editor-heading { margin-left: 0; }
.workspace-select::after { display: none; }
.workspace-select .workspace-picker-input { display: block; width: 100%; min-width: 0; height: 28px; padding: 4px; color: var(--c-fg-faint); background: transparent; border: 0; border-radius: 0; outline: 0; font: 12px var(--font-sans); text-align: center; text-decoration: none; text-underline-offset: 3px; caret-color: transparent; cursor: pointer; }
#editor-header-workspace[data-split="true"] .workspace-picker-input { padding-inline: 0; }
.workspace-select[data-active="true"] .workspace-picker-input { text-decoration-line: underline; }
.workspace-select .workspace-picker-input:is(:hover, :focus-visible) { background: transparent; outline: 0; text-decoration-thickness: 2px; }
.workspace-select .workspace-picker-input:focus-visible { text-decoration-line: underline; }
.workspace-select .workspace-picker-input::selection { color: inherit; background: transparent; }
.workspace-picker .language-options { max-height: calc(7 * 30px); overscroll-behavior: contain; }
.workspace-branch-actions:not([hidden]) { display: flex; flex: none; padding: 4px; border-top: 1px solid var(--c-line); }
.workspace-branch-actions button { flex: 1; min-width: 0; height: 24px; padding: 0 4px; border: 0; background: transparent; color: var(--c-fg-muted); font: 400 12px/16px var(--font-sans); cursor: pointer; }
.workspace-branch-actions .workspace-create { color: var(--c-ok); }
.workspace-branch-actions .workspace-delete { color: var(--c-danger); }
.workspace-branch-actions .workspace-settings { flex: 0 0 26px; }
.workspace-branch-row { display: flex; align-items: center; }
.workspace-branch-row:has([data-active="true"]), .workspace-branch-row:hover { background: var(--c-raised); }
.workspace-branch-row [role="option"] { flex: 1; min-width: 0; }
.workspace-branch-row .branch-default { flex: none; margin-inline-end: 9px; color: var(--c-fg-muted); font: 350 10.5px/1.4 var(--font-sans); white-space: nowrap; cursor: pointer; }
.workspace-picker .workspace-fetch { position: relative; padding-inline-end: 30px; }
.workspace-fetch .git-icon { position: absolute; inset-block: 0; inset-inline-end: 0; width: 30px; color: var(--c-fg-muted); }
.workspace-fetch:is(:hover,[data-active="true"]) .git-icon { color: var(--c-fg); }
.workspace-picker :is(.workspace-fetch,.workspace-settings) .git-icon { display: grid; place-items: center; }
.workspace-picker :is(.workspace-fetch,.workspace-settings) svg { width: 15px; height: 15px; }
.workspace-picker .workspace-settings:enabled:is(:hover,:focus-visible) { color: var(--c-fg); }
.app-dialog:has(.branch-settings) { width: min(360px, calc(100vw - 32px)); }
.branch-settings { display: grid; gap: 12px; padding-bottom: 20px; }
.branch-settings label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.branch-settings label:has(:disabled) { opacity: .55; cursor: default; }
.branch-settings input { accent-color: var(--c-accent); margin: 0; }
.branch-settings strong { overflow-wrap: anywhere; }
.branch-creation .branch-settings, .git-new-branch .branch-settings { padding-block: 12px 4px; font-size: 13px; }
.branch-creation .branch-settings label { display: flex; font-weight: var(--fw-body); }
.workspace-picker { --branch-column: clamp(68px, 21vw, 86px); }
.workspace-branch-header:not([hidden]) { display: flex; align-items: center; flex: none; padding-block: 7px; border-bottom: 1px solid var(--c-line); color: var(--c-fg-muted); font: 500 11px/1.4 var(--font-sans); }
.workspace-branch-header span:first-child { flex: 1; padding-inline-start: 8px; }
.workspace-branch-header span:not(:first-child) { width: var(--branch-column); text-align: center; }
.workspace-branch-row .branch-settings { display: flex; align-self: stretch; flex: none; padding: 0; gap: 0; }
.workspace-branch-row .branch-settings label { width: var(--branch-column); justify-content: center; min-height: 30px; }
.workspace-branch-row .branch-settings label:hover { background: var(--c-line); }
.workspace-branch-row .branch-settings input:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
@media (pointer: coarse) {
  .workspace-branch-row .branch-settings label, .workspace-picker .workspace-branch-row button { min-height: 44px; }
  .workspace-branch-actions button { min-height: 36px; }
}
.branch-settings small { color: var(--c-fg-muted); overflow-wrap: anywhere; }
.workspace-branch-actions button:disabled { opacity: .45; cursor: default; }
.workspace-branch-actions button:enabled:is(:hover, :focus-visible) { text-decoration: underline; text-underline-offset: 3px; }
.workspace-picker .language-options button { white-space: normal; overflow-wrap: anywhere; text-overflow: clip; }
.workspace-picker .language-options button[data-unavailable] { display: flex; align-items: center; gap: 8px; color: light-dark(var(--c-danger), var(--doc-danger-2)); cursor: not-allowed; }
.workspace-picker .language-options button[data-unavailable] > :first-child { flex: 1; min-width: 0; }
.workspace-unavailable-icon { display: flex; flex: none; }
.workspace-picker .language-options button[aria-selected="true"] { text-decoration: underline; text-underline-offset: 3px; }
.workspace-picker .language-options button:focus-visible { outline: 0; background: var(--c-raised); }
#phead #status { padding-inline: 0; }
#fm-lang-picker .language-options button { white-space: normal; overflow-wrap: anywhere; }
@container editor-panel (max-width: 459px) {
  #phead { grid-template-columns: 36px minmax(0, 1fr) auto; }
  body.textfile-open #phead { grid-template-columns: minmax(0, 1fr) 96px auto; }
}
@container editor-header (max-width: 640px) {
  .subformat-register-fields { grid-template-columns: minmax(30px, .75fr) 42px minmax(30px, 1fr); gap: 2px; }
  .subformat-register-fields .language-select-input { padding-inline: 3px 12px; }
  .subformat-register-fields .language-select::after { right: 4px; }
}
/* Document metadata is edited in the tree, without changing the row's size. */
body.edit #nav-docs { --nav-pad: 21px; --nav-tree-start: 56px; }
#nav-docs > .nav-item:has(> .nav-doc-row) { --nav-pad: 20px; }
#nav-docs .nav-item:has(> .nav-doc-row) { --nav-icon-half: 10px; }
.nav-doc-row { --nav-art-size: 18px; --nav-row-gap: 3px; gap: var(--nav-row-gap); min-height: 38px; }
.nav-row.nav-doc-row > a { padding: 4px 2px; background: transparent; }
.nav-doc-row > a::before { display: none; }
.nav-doc-name { display: flex; flex: 1; flex-direction: column; min-width: 0; line-height: 17px; }
.nav-doc-icon { position: relative; flex: none; display: flex; align-items: center; justify-content: center;
  width: 20px; height: 24px; cursor: pointer; border-radius: 3px; color: var(--c-fg-faint); }
.nav-doc-icon:hover, .nav-doc-icon.file-drop-over, .nav-doc-icon:focus-within { --nav-icon-surface: var(--c-line); background: var(--nav-icon-surface); color: var(--c-fg); }
.nav-doc-icon .nav-icon-pick { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.nav-doc-icon > :is(.nav-icon, .doc-icon-frame) { width: var(--nav-art-size, 18px); height: var(--nav-art-size, 18px); }
.nav-icon-clear { position: absolute; right: -4px; top: -4px; width: 13px; height: 13px; padding: 0;
  border: 1px solid var(--c-line); border-radius: 50%; font: 10px/11px sans-serif;
  color: var(--c-fg); background: var(--c-surface); cursor: pointer; visibility: hidden; }
.nav-doc-icon:hover .nav-icon-clear, .nav-doc-icon:focus-within .nav-icon-clear { visibility: visible; }
.nav-icon-clear:hover { color: var(--c-danger); }
.nav-rename-form { position: absolute; top: 0; bottom: 0; z-index: 4; display: flex; flex-direction: column; justify-content: center;
  background: var(--c-bg0); }
.nav-rename-form input { width: 100%; min-width: 0; box-sizing: border-box; color: var(--c-fg);
  background: transparent; border: 0; border-radius: 2px; padding: 0 2px; font: inherit; line-height: 17px; }
.nav-rename-form input[name="name"] { font: 10px/12px var(--doc-mono); color: var(--c-fg-faint); }
.nav-rename-form input:invalid { outline: 1px solid var(--c-danger); }
.nav-rename-form input:focus, .nav-new input:focus { outline: 1px solid var(--c-line); }
@media (forced-colors: active) { .nav-rename-form input:focus, .nav-new input:focus { outline: 1px solid CanvasText; } }
.nav-doc-row .nav-rename-form { background: transparent; }
.nav-doc-row .nav-rename-form input { border-bottom: 1px solid transparent; border-radius: 0; outline: none; caret-color: var(--c-fg); }
.nav-doc-row .nav-rename-form input:focus { border-bottom-color: var(--c-fg-muted); }
.nav-doc-row .nav-rename-form input:invalid { border-bottom-color: var(--c-danger); }
.nav-doc-row .nav-rename-form input::selection { color: var(--c-fg); background: color-mix(in srgb, var(--c-fg) 22%, var(--c-raised)); }
@media (forced-colors: active) {
  .nav-doc-row .nav-rename-form input:focus { border-bottom-color: Highlight; }
  .nav-doc-row .nav-rename-form input::selection { color: HighlightText; background: Highlight; }
}
.nav-doc-row.renaming > a { visibility: hidden; }
.nav-delete:hover, .nav-delete:focus-visible { color: var(--c-danger); }
#status { flex: 1; min-width: 0; padding: 0 8px; text-align: right; color: var(--c-fg-faint);
  font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#status.err { color: var(--c-danger); }
.cm-file-preview { display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; margin-left: 4px; vertical-align: middle; color: var(--c-fg-faint); }
.cm-file-preview[data-state="valid"] { color: var(--c-ok); }
.cm-file-preview[data-state="error"] { color: var(--c-danger); }
.cm-file-preview[data-state="loading"] { color: var(--c-accent); }
.cm-file-preview[data-state="loading"] svg { animation: preview-spin 1s linear infinite; }
@keyframes preview-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .cm-file-preview[data-state="loading"] svg { animation: none; } }
.app-dialog:has(.conflict-columns) { width: min(1000px, calc(100vw - 32px)); }
.conflict-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 16px; }
.conflict-columns h3 { font-size: 13px; margin: 0; }
.conflict-columns pre { max-height: 45vh; overflow: auto; font-size: 12px; padding: 10px; border: 1px solid var(--c-line); }
@media (max-width: 600px) { .conflict-columns { grid-template-columns: 1fr; } .conflict-columns pre { max-height: 25vh; } }
#gear { position: relative; flex: none; }
#save[hidden], #editor-llm[hidden], body.edit:not(.llm-enabled) :is(#panel .llm-trigger, .pane-resource .llm-page) { display: none; }
#gearmenu { display: none; position: absolute; right: 0; top: calc(100% + 6px); z-index: 8;
  min-width: 220px; padding: 4px; flex-direction: column; gap: 1px; color: var(--c-fg);
  background: var(--c-surface); border: 1px solid var(--c-line); border-radius: 6px;
  box-shadow: 0 10px 28px var(--c-shadow); font-size: 12.5px; }
#gear.open #gearmenu { display: flex; }
#gearmenu > .pbtn { width: 100%; gap: 10px; justify-content: flex-start; padding-inline: 10px; font: inherit; }
#gearmenu label { display: flex; gap: 10px; align-items: center; cursor: pointer;
  padding: 7px 10px; border-radius: 4px; }
#gearmenu label:hover { background: var(--c-raised); }
#gearmenu input { accent-color: var(--c-accent); margin: 0; }
.editor-setting { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: center; gap: 8px; padding: 8px 8px 4px; }
.editor-setting > .nav-icon, .editor-setting-icon { color: var(--c-fg-muted); }
.editor-setting-icon { display: grid; place-items: center; }
.editor-setting .subformat-control { min-width: 0; max-width: none; margin: 0; }
.editor-setting .subformat-control-label { background: var(--c-surface); }
.editor-setting .setting-picker, .editor-setting .language-select-input { box-sizing: border-box; width: 100%; min-width: 0; height: 30px; min-height: 30px; padding: 4px 8px; border: 1px solid var(--c-line); border-radius: 4px; background: var(--c-surface); color: var(--c-fg); font: 12px/18px var(--font-sans); }
.editor-setting .setting-picker { display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; }
.editor-setting .setting-picker > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.editor-setting .setting-picker > svg { flex: none; }
.editor-setting .language-select-input { padding-right: 26px; }
.editor-setting .setting-picker:hover { background: var(--c-raised); }
.editor-setting select.setting-picker { display: block; }
.read-edit-switch { display: inline-flex; flex: none; align-items: stretch; pointer-events: auto; padding: 2px;
  border: 1px solid var(--c-line); border-radius: 5px; }
.read-edit-switch button { min-height: 24px; border: 0; border-radius: 3px; padding: 2px 7px; background: transparent;
  color: var(--c-fg-muted); font: 12px/18px var(--font-sans); cursor: pointer; }
.read-edit-switch button:is(:hover, :focus-visible) { background: var(--c-raised); color: var(--c-fg); }
.read-edit-switch button[aria-pressed="true"] { background: var(--c-raised); color: var(--c-fg); font-weight: 600; }
.read-edit-switch button:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -1px; }
#editor-page-actions, #editor-layout-setting, #compact-editor-tools:empty { display: none; }
#compact-editor-tools { display: flex; gap: 4px; padding: 4px; border-bottom: 1px solid var(--c-line); }
body[data-editor-page="read"] #panel, body[data-editor-page="edit"] main.editor-workspace,
body[data-editor-page] #resize { display: none; }



main.editor-workspace { padding: 0; height: 100dvh; display: flex; flex-direction: column; position: sticky; top: 0; }
#split-preview[aria-pressed="true"] { color: var(--c-accent); background: var(--c-raised); }
.resources-pane .pane-actions { display: none; }
.pane-actions { top: 0; margin: 0 -24px 16px; padding: 4px 12px; min-height: 38px; background: var(--c-bg0); }
.preview-pane:has(> .pane-actions:empty) > .preview-content { padding-top: 16px; }
.pane-resource { min-width: 0; }
#preview-panes { display: flex; flex: 1; min-height: 0; }
#preview-panes[hidden] { display: none; }
.preview-pane.resources-pane { min-height: 0; padding-bottom: 24px; }
.resources-pane .resource-tabs { margin-inline: -24px; padding: 0 12px; }
.preview-pane { flex: 1; min-width: 0; overflow: auto; padding: 0 24px 50vh; border-top: 2px solid transparent; }
#preview-panes.split .preview-pane { padding: 0 16px 16px; }
#preview-panes .preview-pane.resources-pane { padding-top: 0; }
#preview-panes.split .pane-actions { margin: 0 -16px 16px; padding-inline: 10px; }
#preview-panes.split .preview-pane + .preview-pane { border-left: 1px solid var(--c-line); }
#preview-panes.split .preview-pane.active { border-top-color: var(--c-accent); }
#preview-panes .preview-pane:not([data-continuous]):has(> .pane-resource .document-web, > .preview-content:not([hidden]) .document-web) { position: relative; padding: 0; border: 0; overflow: hidden; }
.preview-pane:has(> .preview-content:not([hidden]) .document-web) > .pane-actions { display: none; }
body[data-editor-page="read"] .preview-pane:is(.resources-pane, :has(.document-web)) > .pane-actions {
  display: flex; margin: 0; padding-inline: 8px; }
body[data-editor-page="read"] .preview-pane:not([data-continuous]) .document-web { top: 38px; }
#preview-panes:not(.split) > .preview-pane:focus-visible { outline:none; }
#preview-panes.split .preview-pane:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -2px; }
@media (max-width: 820px) {
  body.edit${stateOn("panel", 1)} { --editor-head-height: 52px; display: grid; grid-template-columns: 52px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) clamp(var(--editor-head-height), var(--editor-height, 50%), 100%); height: 100dvh; min-height: 0; overflow: hidden; }
  body.edit${stateOn("panel", 1)} #sidebar-slot { grid-column: 1; grid-row: 1 / -1; width: 52px; }
  body.edit${stateOn("panel", 1)} main.editor-workspace { grid-column: 2; grid-row: 1; height: 100%; min-height: 0; min-width: 0; }
  body.edit${stateOn("panel", 1)} #panel { grid-column: 2; grid-row: 2; width: auto; height: 100%; min-width: 0; min-height: 0; border-left: 0; }
  body.edit${stateOn("panel", 1)} #sidebar-resize { display: none; }
  #editor-layout-setting { display: grid; }
  body.edit[data-editor-page]${stateOn("panel", 1)} { grid-template-rows: minmax(0, 1fr); overscroll-behavior-x: contain; }
  body.edit[data-editor-page]${stateOn("panel", 1)} #panel { grid-row: 1; }
  body[data-editor-page] #editor-page-actions { display: inline-flex; flex: none; align-items: center; gap: 2px; pointer-events: auto; }
  body[data-editor-page] .pane-actions:has(> #editor-page-actions) { padding-inline: 6px; }
  body[data-editor-page="edit"] #phead { height: 38px; }
  .read-edit-switch button { min-height: 30px; min-width: 38px; }
  body.edit:not([data-editor-page]) #phead { height: var(--editor-head-height); padding-top: 14px; border-top: 1px solid var(--c-line); touch-action: none; cursor: row-resize; }
  body.edit:not([data-editor-page]) #resize { inset: -8px 0 auto; width: 100%; height: 24px; cursor: row-resize; }
  body.edit:not([data-editor-page]) #resize::before { inset: 14px auto auto 50%; width: 38px; height: 4px; border-radius: 4px;
    transform: translateX(-50%); background: var(--c-fg-faint); }
  body.edit:not([data-editor-page]) #resize:is(:hover,:focus-visible,.drag)::before { background: var(--c-accent); }
  body.resizing${stateOn("panel-drag", 1, 1)}, body.resizing${stateOn("panel-drag", 1, 1)} * { cursor: row-resize !important; }
  body.edit:not([data-editor-page])[data-editor-height="full"] main.editor-workspace,
  body.edit:not([data-editor-page])[data-editor-height="collapsed"] #panel > :not(#phead, #resize, .link-graph-details) { visibility: hidden; }
  body.edit${stateOn("panel", 1)} #cm { min-height: 0; }
  #gearmenu { max-height: var(--gear-room, 50dvh); overflow-y: auto; }
  #gear.opens-up #gearmenu { top: auto; bottom: calc(100% + 6px); }
  #preview-panes.split { overflow-x: auto; scroll-snap-type: x mandatory; }
  #preview-panes.split .preview-pane { flex: 0 0 100%; scroll-snap-align: start; }
}
@container editor-panel (max-width: 370px) {
  #phead, body[data-editor-page="edit"] #phead { padding-inline: 2px; gap: 2px; grid-template-columns: 26px minmax(0, 1fr) auto; }
  #editor-header-context, #editor-header-actions { gap: 1px; }
  #editor-open-workspace, #editor-header-actions > .pbtn, #gear > .pbtn { width: 24px; }
}
@media (max-width: 422px) {
  body[data-editor-page] .read-edit-switch button { min-width: 32px; padding-inline: 3px; }
  body[data-editor-page="read"] .pane-actions:has(> #editor-page-actions) { padding-inline: 2px; }
}
#language-setting { padding-bottom: 8px; margin-bottom: 4px; border-bottom: 1px solid var(--c-line); }
#language-setting .language-select { width: 100%; }
.cm-code-diagnostic { text-decoration:underline wavy var(--c-warn); text-underline-offset:3px; }
#save[data-state="error"], .cm-textfile-save-status[data-state="error"] { color:var(--c-danger); }
#save[data-state="saved"] { color:var(--c-ok); }
#save[data-state="pending"] { color:var(--c-accent); }
.cm-textfile-save-status { font-size: 10px; color: var(--c-fg-faint); margin-left: 4px; }
.cm-textfile-save-status[hidden], .cm-textfile-retry[hidden] { display: none; }
.cm-textfile-retry { width: auto; padding: 0 5px; font-size: 11px; }
#cm { flex: 1; min-height: 200px; overflow: hidden; }
#cm .cm-inline-fold { display:inline-flex; align-items:center; justify-content:center; vertical-align:middle; width:16px; height:16px; margin-left:2px; padding:0; border:0; border-radius:3px; background:transparent; color:var(--c-fg-faint); cursor:pointer; }
#cm .cm-inline-fold:hover, #cm .cm-inline-fold:focus-visible { color:var(--c-fg); background:var(--c-raised); }
#cm .cm-inline-fold:focus-visible { outline:1px solid var(--c-accent); outline-offset:1px; }
#cm .cm-inline-fold[aria-expanded="false"] svg { transform:rotate(-90deg); }
#cm .cm-editor { height: 100%; }
#cm .cm-editor.cm-focused { outline: none; }
#cm .cm-textfile-controls { display: inline-flex; align-items: center; gap: 1px;
  vertical-align: middle; margin-left: 4px; user-select: none; }
#cm .cm-textfile-controls .pbtn { width: 20px; height: 20px; border-radius: 3px; }
#cm .cm-textfile-controls .pbtn svg { width: 14px; height: 14px; }
#cm .cm-textfile-controls .pbtn:disabled { opacity: .45; cursor: default; }
#cm .cm-textfile { margin: 2px 6px 8px; border: 1px solid var(--c-line);
  border-radius: 4px; min-width: 0; overflow: hidden; }
#cm .cm-textfile-status { padding: 4px 8px; color: var(--c-fg-muted); font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
#cm .cm-textfile-status.error { color: var(--c-danger); }
#cm .cm-textfile-editor > .cm-editor { height: auto; max-height: 360px; background: transparent; }
#cm .cm-textfile-editor .cm-content { padding: 6px 0; }
#cm .cm-textfile-editor .cm-gutters { background: transparent; border: 0; }
#cm .cm-textfile-editor .cm-scroller { overflow: auto; }
#cm.dropping { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--c-accent) 70%, transparent);
  background: color-mix(in srgb, var(--c-accent) 5%, transparent); }

/* Correspondence display (body element ↔ source line) — body.corr when enabled in the gear menu */
body.corr main article > [data-ln] { cursor: pointer; }
body.corr main article > [data-ln].corr-hi {
  background: color-mix(in srgb, var(--c-accent) 12%, transparent);
  box-shadow: -6px 0 0 color-mix(in srgb, var(--c-accent) 55%, transparent); border-radius: 2px; }

.files-toolbar {display:flex;gap:8px;align-items:center;min-width:0;}
.files-toolbar > span {flex:none;}
.files-toolbar .resource-search {flex:1;}
.files-toolbar button {flex:none;position:relative;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;cursor:pointer;}
.files-toolbar button {border:0;background:none;padding:3px;}
.files-toolbar button:disabled {opacity:.5;cursor:default;}.files-toolbar button[data-state=loading] {opacity:1;}
.files-toolbar button[data-state=loading] svg {animation:files-spin .8s linear infinite;}
@keyframes files-spin {to{transform:rotate(360deg);}}
@media(prefers-reduced-motion:reduce){.files-toolbar button[data-state=loading] svg{animation:none;}}
.files-viewport {container-type:inline-size;overflow:auto;min-height:360px;max-height:70vh;}
.files-table {width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;}
.files-table th,.files-table td {height:24px;padding:0 6px;text-align:left;}
.files-table th {height:30px;border-bottom:1px solid var(--c-line);}
.files-table th:nth-child(2) {width:76px;}.files-table th:last-child {width:28px;}
.files-table th:nth-child(2),.files-table td:nth-child(2) {text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;}
.files-table td:nth-child(2) {font-size:11px;color:var(--c-fg-muted);}
.files-table tbody tr:hover,.files-table tbody tr:focus-within {background:var(--c-surface);}
.files-table tbody {user-select:none;}
.files-table tr[data-path] {cursor:pointer;}
.files-table tr.selected {background:var(--c-raised);}
.files-table button {border:0;background:none;color:inherit;cursor:pointer;padding:3px;}
.files-name {display:flex;min-width:0;}
.files-name a,.files-name .files-folder {display:flex;align-items:center;gap:6px;min-width:0;white-space:nowrap;width:100%;height:24px;padding:0;color:var(--c-fg);font:inherit;text-align:left;text-decoration:none;}
.files-name .files-symbol {display:flex;flex:none;}
.files-toolbar svg,.files-symbol svg,.files-copy svg {width:16px;height:16px;color:var(--c-fg-muted);}
.files-name .files-basename {display:block;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;}
.files-copy {display:flex;opacity:0;}
.files-table tr:hover .files-copy,.files-table tr:focus-within .files-copy {opacity:1;}
@media(hover:none){.files-copy{opacity:1;}}
.files-table [data-drop=into], .files-viewport[data-drop=into] {outline:2px solid var(--c-accent);outline-offset:-2px;}
.files-table .files-placeholder {height:96px;text-align:center;vertical-align:middle;color:var(--c-fg-muted);}
.app-dialog textarea {display:block;box-sizing:border-box;width:100%;min-height:64px;max-height:65vh;resize:both;font:inherit;}
@media(max-width:600px){.files-table {min-width:0;}.files-table th:nth-child(2){width:65px;}.files-name{max-width:100%;}}

@container(max-width:360px){.files-table th:nth-child(2),.files-table td:nth-child(2){display:none;}}
@container(max-width:260px){
  .files-toolbar {flex-wrap:wrap;row-gap:2px;}
  .files-toolbar > span {margin-inline-end:auto;}
  .files-toolbar .resource-search {flex-basis:100%;order:1;}
}

/* Files pages */
.res-page h1 { margin-bottom: 6px; }
.files-page h1 { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.res-crumbs { color: var(--c-fg-faint); font-size: 12.5px; margin: 0 0 20px; }
.res-crumbs a { color: var(--c-fg-muted); text-decoration: none; }
.res-crumbs a:hover { color: var(--c-fg); }
.res-sub { color: var(--c-fg-faint); font-size: 11.5px; font-weight: 400; }
.res-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.res-card { display: flex; flex-direction: column; border: 1px solid var(--c-line); border-radius: 6px;
  overflow: hidden; color: inherit; text-decoration: none; background: var(--c-bg1);
  transition: border-color 120ms ease; }
.res-card:hover { border-color: var(--c-fg-faint); }
.res-thumb { aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center; padding: 10px;
  background: var(--c-bg0); overflow: hidden; }
.res-thumb .res-img { max-width: 100%; max-height: 100%; height: auto; object-fit: contain; }
.res-thumb .res-icon { width: 48px; height: 48px; }
.res-thumb .fig-frame { width: 100% !important; height: 100% !important; aspect-ratio: auto !important;
  pointer-events: none; }
.res-preview .res-svg { max-height: 480px; }
.res-preview .res-html { width: 100% !important; }
.res-meta { display: flex; flex-direction: column; gap: 1px; padding: 7px 10px; border-top: 1px solid var(--c-line); }
.res-name { font-family: var(--doc-mono); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.res-preview { display: flex; align-items: center; justify-content: center; min-height: 160px; padding: 16px;
  border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-bg0); }
.res-preview .res-img { max-width: 100%; max-height: 480px; height: auto; object-fit: contain; }
.res-preview.square .res-img { width: 160px; height: 160px; outline: 1px dashed var(--c-line); }
.res-markdown { width: 100%; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.res-thumb .res-markdown { max-height: 100%; overflow: hidden; font-size: 11px; }
.res-preview .res-markdown { max-height: 480px; overflow: auto; }
.res-dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 16px 0 0; font-size: 13px; }
.res-dl dt { color: var(--c-fg-faint); }
.res-dl dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.resources-pane .preview-content, .res-file-page { min-width: 0; width: 100%; max-width: none; }
.resources-pane .res-file-page > h1 { margin: 8px 0 14px; font-size: 17px; overflow-wrap: anywhere; }
.res-file-page .res-preview { display: block; min-width: 0; min-height: 0; padding: 0; border: 0; background: transparent; }
.res-file-page .res-preview > :is(img, video), .res-file-page .res-preview .downloadable-resource :is(img, video):not(.resource-modal *, .video-player *) { display: block; max-width: 100%; max-height: calc(100vh - 160px); margin: auto; object-fit: contain; }
.res-file-page .video-player > video:not(:fullscreen) { max-height: calc(100vh - 210px); object-fit: contain; }
.res-file-page .res-preview > :is(.codeblk, .data-table, pre) { margin-top: 0; width: 100%; min-width: 0; box-sizing: border-box; }
.res-file-page .res-preview .codeblk > pre { max-height: calc(100vh - 180px); overflow: auto; }
.res-file-page .res-preview .fig-frame:not(.resource-modal *) { max-width: 100%; min-height: 300px; }
.res-details { border-top: 1px solid var(--c-line); margin-top: 16px; padding-top: 8px; font-size: 12px; }
.res-details > summary { cursor: pointer; color: var(--c-fg-muted); }


/* Draft placeholders, the in-sidebar create form, and drag moves */
.nav-row :is(.new, .nav-delete, .nav-create, .nav-rename-save, .nav-rename-cancel) { flex: none; width: 20px; height: 24px; display: flex;
  align-items: center; justify-content: center; border: none; border-radius: 4px; padding: 0;
  background: transparent; color: var(--c-fg-muted); cursor: pointer; }
@media (hover: hover) {
  .nav-row:not(:hover, :has(:focus-visible)) > :is(.nav-delete, .new, .nav-tree-spacer) {
    position: absolute; opacity: 0; pointer-events: none; }
}
.nav-row.renaming > :is(.new, .nav-delete, .nav-tree-toggle, .nav-tree-spacer) { display: none; }
.nav-row :is(.new, .nav-delete, .nav-create, .nav-rename-save, .nav-rename-cancel):is(:hover, :focus-visible) { background: var(--c-line); }
.nav-row :is(.nav-rename-save, .nav-rename-cancel):disabled { opacity: .5; cursor: wait; }
.nav-row :is(.nav-rename-save, .nav-rename-cancel) svg { width: 15px; height: 15px; }
.nav-doc-row .nav-rename-save { margin-right: 3px; }
.nav-doc-row .nav-tree-toggle, .nav-tree-spacer { width: 18px; margin-right: 3px; }
.nav-tree-spacer { flex: none; height: 28px; }
.nav-row > .nav-create { margin: 7px 12px; }
#sidebar .nav-list:has(> .nav-new-item) > .nav-placeholder { display: none; }
.nav-page-menu { position: fixed; inset: auto; margin: 0; padding: 4px; width: 200px;
  max-width: calc(100vw - 16px); box-sizing: border-box; overflow: auto;
  border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-surface); color: var(--c-fg);
  box-shadow: 0 8px 24px var(--c-shadow); font: 12px/1.5 var(--font-sans); }
.nav-page-menu > button { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 36px;
  padding: 7px 10px; border: 0; border-radius: 4px; background: transparent; color: inherit;
  font: inherit; text-align: left; cursor: pointer; }
.nav-page-menu > button svg { width: 16px; height: 16px; flex: none; color: var(--c-fg-muted); }
.nav-page-menu > button:not(:disabled):hover { background: var(--c-raised); }
.nav-page-menu :focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: -2px; }
.nav-page-menu button:disabled { color: var(--c-fg-muted); cursor: default; }
.nav-page-menu .nav-page-chevron { display: flex; margin-left: auto; }
.nav-page-menu .nav-page-chevron svg { width: 12px; height: 12px; }
.nav-page-menu .subformat-setting-option > button:is(:hover, :focus-visible) { background: var(--c-raised); }
.nav-page-menu .err { margin: 0; padding: 4px 10px; color: var(--c-danger); overflow-wrap: anywhere; }
.nav-page-menu .err:empty { display: none; }
/* Keep the title and filename together in a compact create form. */
.nav-row > .nav-new { position: relative; display: flex; flex: 1; min-width: 0;
  flex-direction: column; justify-content: center; align-items: stretch; cursor: auto;
  margin: 4px 0; gap: 10px; padding: 12px;
  border: 1px solid var(--c-line); border-radius: 6px; background: var(--c-raised); }
.nav-new-heading { margin: 0; color: var(--c-fg-muted); font-size: 11px; }
.nav-new :is(input, button):focus-visible { outline: 1px solid var(--c-fg-muted); outline-offset: 2px; }
.nav-new [hidden] { display: none; }
.nav-tree .nav-new { margin-left: calc(var(--nav-pad) - 12px); }
.nav-new > .nav-icon { position: absolute; left: 12px; top: 10px; color: var(--c-fg-faint); }
.nav-new input { font: inherit; color: var(--c-fg); background: transparent; border: none;
  padding: 0; min-width: 0; outline: none; }
.nav-new input::placeholder { color: var(--c-fg-faint); }
.nav-new input[name="title"] { font-size: 13px; line-height: 17px; }
.nav-new-file { display: flex; align-items: center; color: var(--c-fg-faint);
  font: 10px/12px var(--doc-mono); }
.nav-new-file input { flex: 1; font-family: inherit; font-size: inherit; color: var(--c-fg-muted); }
.nav-new-actions { display: flex; justify-content: flex-end; gap: 8px; }
.nav-new-cancel { padding: 4px 8px; color: var(--c-fg-muted); background: none; border: 0; border-radius: 4px; font: inherit; cursor: pointer; }
.nav-new-go { flex: none; display: flex; align-items: center; justify-content: center;
  min-height: 30px; padding: 4px 10px; font: inherit; color: var(--c-fg); background: var(--c-bg0);
  border: 1px solid var(--c-line); border-radius: 4px; cursor: pointer; }
.nav-new-go:hover { color: var(--c-accent); border-color: var(--c-accent); }
.nav-new .err { position: absolute; top: 100%; left: 0; right: 0; z-index: 5; padding: 4px;
  background: var(--c-surface); color: var(--c-danger); font-size: 11px; line-height: 1.4; }
.nav-new .err:empty { display: none; }
.nav-tree > .nav-new-item > .nav-row::before { width: calc(var(--nav-pad) - 12px - var(--nav-line)); }
body.edit .nav-row { cursor: grab; }
.nav-item.dragging { opacity: .35; }
#nav-docs:has(.nav-drop-preview) { overflow-anchor: none; }
#nav-docs[hidden]:has(.nav-drop-preview) { display: block; }
#nav-docs .nav-item:not(.open):has(.nav-drop-preview) { display: block; }
#nav-docs .nav-tree:has(.nav-drop-preview) { visibility: visible; transition: none; }
#nav-docs .nav-drop-preview > .nav-row::after {
  content: ""; position: absolute; pointer-events: none; inset-block: 2px;
  inset-inline: max(2px, calc(var(--nav-icon-start) - 5px)) 2px; border-radius: 5px;
  border: 1px dashed var(--c-accent); background: color-mix(in srgb, var(--c-accent) 7%, transparent); }
.nav-drop-preview .nav-row > * { pointer-events: none; }
.nav-drop-preview .nav-label { padding: 4px 2px; color: var(--c-fg); line-height: 17px; }
.nav-tree .nav-drop-preview .nav-label { font-size: 13px; }
.nav-drop-preview .nav-doc-icon { color: var(--c-accent); }
`;

    // Contents of #nav-groups (the doc tree). Used by both page()'s initial render and
    /** Sidebar glyph of a page: its own icon, else its subformat's or Library view's, else the book. */
    const entryIcon = (e: NavigationEntry, cls: string): string => {
        const svg = e.icon ?? e.subformat?.iconSvg;
        return svg
            ? svgImg(svg, cls)
            : e.subformat
              ? SUBFORMATS_ICON
              : e.library || e.format
                ? (libraryIcon(e.library ?? e.format ?? "") ?? STATICS_ICON)
                : DOCS_ICON;
    };
    // `GET /api/nav` (edit mode; the client reconciles changed nodes after an md change)
    // (= the same value isn't declared in two places).
    // Each item is a page row and its children list, emitted even when empty
    // (it's the insertion target for the sidebar create form / drag).
    const navGroupsHtml = (
        mode: ServeMode,
        site: NavigationSite,
        currentId?: string,
        currentRes?: string,
        { editor = mode === "edit", published = false, empty = false } = {},
    ): string => {
        if (historicalReadOnly) mode = "preview";
        const rootPage = site.entries.find((entry) => entry.root);
        const open = new Set(
            currentId == null
                ? []
                : [...ancestorsOf(site.entries, currentId).map((e) => e.id), currentId],
        );
        const list = (parent: string | undefined, depth: number): string => {
            const items = childrenOf(site.entries, parent)
                .map((e) => {
                    const label = escapeHtml(docDisplayName(e.frontmatter, e.id));
                    const cur = e.id === currentId ? " cur" : "";
                    // Top level = nav-link with an icon, descendants = nav-tree-link with guide lines.
                    // A doc-specific icon (icons/<id>.svg), if any, replaces the book icon at top
                    // level and goes before the label below that.
                    let link = readerNavLink(
                        docDisplayName(e.frontmatter, e.id),
                        `/${e.id}`,
                        entryIcon(e, depth === 0 ? "nav-icon doc-icon" : "doc-icon"),
                        depth,
                        e.id === currentId,
                    );
                    let actions = "";
                    let editableIcon = "";
                    // shortcut: Edit included tree structure in its manifest until cross-manifest transactions are supported.
                    if (mode === "edit" && !e.origin) {
                        link = `<a class="${depth === 0 ? "nav-link" : "nav-tree-link"}${cur}" href="/${e.id}" title="${label}" aria-keyshortcuts="F2"><span class="nav-doc-name"><span class="nav-label">${label}</span></span></a>`;
                        editableIcon = `<span class="nav-doc-icon" title="icon" data-i18n-title="icon">${entryIcon(e, "doc-icon")}<button class="nav-icon-pick" type="button" aria-label="Choose an icon" data-i18n-aria-label="Choose an icon" aria-haspopup="dialog"></button>${e.icon ? '<button class="nav-icon-clear" type="button" title="Remove icon" data-i18n-title="Remove icon" aria-label="Remove icon" data-i18n-aria-label="Remove icon">×</button>' : ""}</span>`;
                        actions = `<button class="nav-delete" type="button" data-doc-action="delete" title="Delete doc" data-i18n-title="Delete doc" aria-label="Delete doc" data-i18n-aria-label="Delete doc">${DELETE_ICON}</button><button class="new" type="button" data-parent="${escapeHtml(e.id)}" popovertarget="nav-page-menu" aria-haspopup="menu" title="Add doc" data-i18n-title="Add doc" aria-label="Add doc" data-i18n-aria-label="Add doc">${PLUS_ICON}</button>`;
                    }
                    if (
                        mode === "edit" &&
                        e.included &&
                        !site.entries.find((parent) => parent.id === e.parent)?.origin &&
                        !actions
                    )
                        actions = `<button class="nav-delete" type="button" data-doc-action="delete" title="Delete doc" data-i18n-title="Delete doc" aria-label="Delete doc" data-i18n-aria-label="Delete doc">${DELETE_ICON}</button>`;
                    const branch = childrenOf(site.entries, e.id).length > 0;
                    const toggle = branch
                        ? `<button class="nav-tree-toggle" type="button" aria-expanded="${open.has(e.id)}" aria-label="Toggle ${label}">${DISCLOSURE_ICON}</button>`
                        : mode === "edit"
                          ? '<span class="nav-tree-spacer" aria-hidden="true"></span>'
                          : "";
                    return `<div class="nav-item${open.has(e.id) ? " open" : ""}" data-doc-id="${escapeHtml(e.id)}" ${readingAttributes(docPath(site.entries, e.id), e)}${mode === "edit" && isContentPage(e) ? ` data-source-file="${escapeHtml(e.sourceFile ?? CONTENT_PREFIX + e.file)}"` : ""}${!isContentPage(e) ? " data-subformat-nav" : ""}><div class="nav-row${mode === "edit" && !e.origin ? " nav-doc-row" : ""}"${mode === "edit" && !e.origin ? ' draggable="true"' : ""}>${editableIcon}${link}${actions}${toggle}</div>${list(e.id, depth + 1)}</div>`;
                })
                .join("");
            const placeholder =
                mode === "edit" && depth === 0
                    ? `<div class="nav-item nav-placeholder"><div class="nav-row"><button class="nav-create" type="button" data-parent="${rootPage?.file ? escapeHtml(rootPage.id) : ""}" popovertarget="nav-page-menu" aria-haspopup="menu" title="Add doc" data-i18n-title="Add doc" aria-label="Add doc" data-i18n-aria-label="Add doc">${PLUS_ICON}</button></div></div>`
                    : "";
            return depth === 0
                ? `<div class="nav-list nav-root" id="nav-docs" data-parent="${rootPage?.file ? escapeHtml(rootPage.id) : ""}"${rootPage ? ` ${readingAttributes("/", rootPage)}` : ""}${mode === "edit" && rootPage && isContentPage(rootPage) ? ` data-source-file="${escapeHtml(rootPage.sourceFile ?? CONTENT_PREFIX + rootPage.file)}"` : ""}${rootPage && !isContentPage(rootPage) ? " data-root-resource" : ""}${rootPage && isLinkedEntry(rootPage) ? " data-document-link" : ""}>${items}${placeholder}</div>`
                : `<div class="nav-list nav-tree" data-parent="${escapeHtml(parent ?? "")}" style="--nav-depth:${depth + 1}">${items}${placeholder}</div>`;
        };
        const languages =
            site.entries.find((entry) => entry.id === currentId)?.translatedLanguages ?? [];
        const languageControl = editor
            ? `<button class="pbtn pane-language" id="sidebar-language" type="button"${empty ? " disabled" : ""} aria-haspopup="listbox" aria-expanded="false" aria-controls="fm-lang-options" aria-label="Change language" data-i18n-aria-label="Change language" title="Change language" data-i18n-title="Change language">${GLOBE_ICON}</button>`
            : !published && languages.length > 1
              ? `<label class="pbtn reader-language" title="Change language" data-i18n-title="Change language">${GLOBE_ICON}<select aria-label="Change language" data-i18n-aria-label="Change language">${languages.map((code) => `<option value="${escapeHtml(code)}"${code === site.contentLanguage ? " selected" : ""}>${escapeHtml(contentLanguages.find((language) => language.code === code)?.name ?? code)}</option>`).join("")}</select></label>`
              : "";
        const reading = `<button type="button" id="continuous-reading" class="pbtn" data-reading-mode="joined" aria-label="Page layout" data-i18n-aria-label="Page layout" title="Page layout" data-i18n-title="Page layout" aria-haspopup="menu" aria-expanded="false" aria-controls="reading-layout-menu" popovertarget="reading-layout-menu"${empty ? " disabled" : ""}>${PAGE_LAYOUT_ICON}</button>`;
        // Adapted from the MCP project mark in modelcontextprotocol/modelcontextprotocol, docs/logo/dark.svg.
        const mcp =
            editor && !published
                ? `<button id="open-mcp" type="button" class="pbtn" aria-label="MCP connection" title="MCP connection" aria-haspopup="menu" aria-controls="mcp-picker" aria-expanded="false" popovertarget="mcp-picker" disabled><svg width="18" height="18" viewBox="0 0 194 194" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round" aria-hidden="true"><path d="M25 98 93 30a24 24 0 0 1 34 34l-51 51m51-51a24 24 0 0 1 34 34l-61 62a8 8 0 0 0 0 11l12 12M110 47 60 97a24 24 0 0 0 34 34l50-50"/></svg></button>`
                : "";
        const display = `<div class="sidebar-display-slot"><div id="sidebar-display">${languageControl}<button id="sidebar-theme" class="pbtn" type="button" data-theme-picker="document" aria-label="Preview theme"></button>${fontButton("reader")}${reading}${mcp}${editor || published ? "" : `<a class="pbtn" id="nav-extensions" data-scope="${viewerProject}" href="/_extensions" aria-label="Plugins" title="Plugins">${PLUGINS_ICON}</a>`}</div></div>`;
        const html =
            list(rootPage?.id, 0) +
            display +
            (published
                ? ""
                : '<div id="document-versions" aria-busy="true"><div class="subformat-control"><span class="subformat-control-label" data-i18n="version">version</span><div class="language-select version-select"><input class="language-select-input" readonly aria-disabled="true" aria-label="version" tabindex="-1"></div></div></div>') +
            (mode === "edit"
                ? `<template data-page-libraries>${escapeHtml(JSON.stringify([...REFERENCE_LIBRARIES].filter((view) => !site.entries.some((entry) => entry.library === view))))}</template><template data-page-subformats>${escapeHtml(JSON.stringify((site.subformats ?? []).map((format) => ({ ext: format.ext, added: site.entries.some((entry) => entry.subformat?.ext === format.ext) }))))}</template>${managerTemplates(site)}${navFilesHtml(site, currentRes)}`
                : "");
        const links = docLinks(site, html);
        return site.contentLanguage ? languageLinks(links, site.contentLanguage) : links;
    };

    // ── Resources (file management in edit mode; linked figures and terms also in preview) ──
    // Structure: Resources (list page of everything) › kind (list pages for figures / html / icons) › individual file.
    // Route is `/_files[/<kind>[/<file>]]` (doc ids can't start with `_`, so no collision).
    const RESOURCE_KINDS = ["markdown", "figures", "html", "icons", "terms"] as const;

    const siteResources = (site: Site): Resource[] => [
        ...site.entries.filter(isContentPage).map((entry) => ({
            kind: "markdown" as const,
            file: entry.file,
            path: entry.sourceFile ?? CONTENT_PREFIX + entry.file,
        })),
        ...site.ctx.terms.map((term) => ({
            kind: "terms" as const,
            file: term.id,
            path: isTermFile(term.id)
                ? term.id
                : CONTENT_PREFIX +
                  (site.entries.find((entry) =>
                      entry.blocks.some(
                          (block) => block.type === "term" && block.entry.id === term.id,
                      ),
                  )?.file ?? ""),
        })),
        ...[...site.ctx.figures.values()].map((f) => ({
            kind: f.kind === "html" ? ("html" as const) : ("figures" as const),
            file: f.file.replace(/^figures\//, ""),
            path: f.file,
        })),
        ...site.entries
            .filter((e) => e.icon != null)
            .map((e) => ({
                kind: "icons" as const,
                file: `${e.id}.svg`,
                path: e.iconFile ?? `${ICONS_DIR}/${e.id}.svg`,
            })),
    ];
    const resourceHref = (kind?: ResourceKind, file?: string): string =>
        `/_files${kind ? `/${kind}` : ""}${file ? `/${encodeURIComponent(file)}` : ""}`;

    const navFilesHtml = (site: NavigationSite, currentRes?: string): string => {
        const source = site.workspace;
        const format =
            currentRes?.startsWith("_format") ||
            ["codeblocks", "_library/codeblocks", "dictionary", "code"].includes(currentRes ?? "");
        const library =
            !format && (currentRes?.startsWith("_library") || isReferenceLibrary(currentRes));
        const hint = `<span class="files-drop-hint" aria-hidden="true">${UPLOAD_ICON}<strong data-i18n="Drop files here">Drop files here</strong><span data-i18n="Choose where to place them">Choose where to place them</span></span>`;
        const location =
            source?.protocol === "git"
                ? `<summary class="workspace-location" aria-label="Workspace tools" data-i18n-aria-label="Workspace tools" data-workspace-protocol="git" title="${escapeHtml(`${source.repo ?? "repo"}[${source.branch}]`)}">${GIT_ICON}<button class="workspace-address" type="button" aria-haspopup="dialog" title="Open project" data-i18n-title="Open project"><span class="git-repo-name">${escapeHtml(source.repo ?? "repo")}</span><span class="git-branch-caption">[${escapeHtml(source.branch)}]</span></button>${CHEVRON_ICON}${hint}</summary>`
                : `<summary class="workspace-location" aria-label="Workspace tools" data-i18n-aria-label="Workspace tools" id="nav-storage" data-workspace-protocol="storage" title="${escapeHtml(workspaceName(site))}">${workspaceIcon(site)}<span class="workspace-address">${escapeHtml(source?.folder ?? "Files")} / ${escapeHtml(source?.service ?? "Local")}</span>${CHEVRON_ICON}${hint}</summary>`;
        const git =
            source?.protocol === "git" && sharedBranch === undefined
                ? `<div class="nav-resources" id="nav-git"><div class="nav-item" data-node-id="_git"><div class="nav-row"><a class="nav-link${currentRes === "_git" ? " cur" : ""}" href="/_git" title="Git controls" data-i18n-title="Git controls">${GIT_ICON}<span class="nav-label">Git</span></a></div></div></div>`
                : "";
        const extensions = `<div class="nav-resources" id="nav-extensions" data-scope="${viewerProject}"><div class="nav-item" data-node-id="_extensions"><div class="nav-row"><a class="nav-link${currentRes === "_extensions" ? " cur" : ""}" href="/_extensions" title="Plugins" data-i18n-title="Plugins">${PLUGINS_ICON}<span class="nav-label" data-i18n="Plugins">Plugins</span></a></div></div><div class="extensions-drop-hint" aria-hidden="true">${PLUGINS_ICON}<span data-i18n="Add plugins">Add plugins</span></div></div>`;
        const subformats = `<div class="nav-resources" id="nav-subformats"><div class="nav-item" data-node-id="_subformats"><div class="nav-row"><a class="nav-link${currentRes === "_subformats" ? " cur" : ""}" href="/_subformats" title="Subformats" data-i18n-title="Subformats">${SUBFORMATS_ICON}<span class="nav-label" data-i18n="Subformats">Subformats</span></a></div></div></div>`;
        return `<details id="nav-tools" open${site.uploadDirectory ? ` data-upload-directory="${escapeHtml(site.uploadDirectory)}"` : ""}>${location}<div class="nav-tool-cards"><div class="nav-resources" id="nav-manifest"><div class="nav-item" data-node-id="_manifest"><div class="nav-row"><a class="nav-link${currentRes === "_manifest" ? " cur" : ""}" href="/_manifest" title="dooc.yaml">${GEAR_ICON}<span class="nav-label">dooc.yaml</span></a></div></div></div><div class="nav-resources" id="nav-files"><div class="nav-item" data-node-id="_files"><div class="nav-row"><a class="nav-link${currentRes !== undefined && currentRes !== "_manifest" && currentRes !== "_git" && currentRes !== "_extensions" && currentRes !== "_subformats" && currentRes !== "_llm" && !library && !format ? " cur" : ""}" href="/_files" title="Files" data-i18n-title="Files">${FOLDER_ICON}<span class="nav-label" data-i18n="Files">Files</span></a><span class="files-upload-status" role="status"></span></div></div></div><div class="nav-resources" id="nav-library"><div class="nav-item" data-node-id="_library"><div class="nav-row"><a class="nav-link${library ? " cur" : ""}" href="/_library" title="Library" data-i18n-title="Library">${STATICS_ICON}<span class="nav-label" data-i18n="Library">Library</span></a></div></div></div><div class="nav-resources" id="nav-format"><div class="nav-item" data-node-id="_format"><div class="nav-row"><a class="nav-link${format ? " cur" : ""}" href="/_format" title="Format" data-i18n-title="Format">${libraryIcon("codeblocks") ?? STATICS_ICON}<span class="nav-label" data-i18n="Format">Format</span></a></div></div></div>${subformats}${git}${extensions}</div></details>`;
    };

    const formatSize = (bytes: number): string =>
        bytes < 1024
            ? `${bytes} B`
            : bytes < 1024 * 1024
              ? `${(bytes / 1024).toFixed(1)} KB`
              : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    const sizeOf = (path: string): string => {
        try {
            return formatSize(statSync(join(root, path)).size);
        } catch {
            return "—";
        }
    };

    // Thumbnail in the lists / preview on the individual page. svg is confined to an img (avoids id
    // collisions), raster is already <img data:>, and html figures are shown
    // isolated in a sandboxed iframe.
    const staticResourcePreview = (site: Site, r: Resource): string => {
        if (r.kind === "markdown") {
            const entry = site.entries.find((e) => e.file === r.file);
            return `<pre class="res-markdown">${escapeHtml(entry?.raw ?? "")}</pre>`;
        }
        if (r.kind === "terms")
            return termsHtml(site.ctx.terms.filter((term) => term.id === r.file));
        if (r.kind === "figures" || r.kind === "html") {
            const f = site.ctx.figures.get(figureName(r.path));
            if (!f) {
                return "";
            }
            // svg figures are inline, as in the body (figures.ts has already namespaced the ids and
            // embedded the theme).
            return f.kind === "image"
                ? f.markup.replace("<img ", '<img class="res-img" ')
                : (site.ctx.figurePreview ?? figureFrameHtml)(f, `fig-frame res-${f.kind}`);
        }
        const e = site.entries.find((x) => `${x.id}.svg` === r.file);
        return e?.icon ? svgImg(e.icon, "res-img res-icon") : "";
    };

    const resourcePreview = (site: Site, r: Resource): string => {
        const html = staticResourcePreview(site, r);
        return site.ctx.fileView?.({ file: r.path }, r.kind === "markdown" ? "" : html) ?? html;
    };

    const resourceUsage = (site: Site, r: Resource): Entry[] =>
        r.kind === "markdown"
            ? site.entries.filter((e) => e.file === r.file)
            : r.kind === "figures" || r.kind === "html"
              ? site.entries.filter((e) => e.figureRefs?.includes(figureName(r.path)))
              : r.kind === "icons"
                ? site.entries.filter((e) => `${e.id}.svg` === r.file)
                : site.entries.filter((e) => e.termRefs?.includes(r.file));

    const resourceCards = (site: Site, list: Resource[]): string =>
        list.length === 0
            ? ""
            : `<div class="res-grid">${list
                  .map((r) => {
                      const used = resourceUsage(site, r).length;
                      return `<a class="res-card" href="${resourceHref(r.kind, r.file)}"><div class="res-thumb">${resourcePreview(site, r)}</div><div class="res-meta"><span class="res-name">${escapeHtml(r.file)}</span><span class="res-sub">${sizeOf(r.path)} · used by ${used}</span></div></a>`;
                  })
                  .join("")}</div>`;

    /** Path after `/_files` → main content (unknown → undefined = 404). */
    const textfilePreview = (
        site: Site,
        file: string,
        source: string,
    ): { html: string; errors: string[] } => {
        const language = (file.split(".").at(-1) ?? "text").toLowerCase();
        const parsed = parseContentSource(language, source, file);
        const errors = parsed?.errors.map(({ message }) => message) ?? [];
        if (errors.length) return { html: "", errors };
        try {
            if (language === "md" || language === "markdown") {
                const { doc, source: parsed } = compileDraft(draftContext(site), file, source);
                return {
                    html: blocksHtml(doc.blocks, {
                        ...site.ctx,
                        terms: [...site.ctx.terms, ...parsed.terms],
                        pageContents: (file, recursive, title) =>
                            contentsLibrary(site, file, recursive, title),
                        linkGraph: draftLinkGraph(site, doc.file, doc.refs.documents),
                    }),
                    errors: parsed.errors,
                };
            }
            return {
                html: blocksHtml(
                    parsed?.blocks ?? [
                        {
                            type: "code",
                            lang: language,
                            lines: source.split(/\r?\n/),
                            filename: file,
                        },
                    ],
                    site.ctx,
                ),
                errors,
            };
        } catch (error) {
            return { html: "", errors: [error instanceof Error ? error.message : String(error)] };
        }
    };
    const textfilePreviewHtml = (site: Site, file: string, source: string): string => {
        const { html, errors } = textfilePreview(site, file, source);
        return errors.length
            ? `<div class="errors" role="status">${errors.map(escapeHtml).join("<br>")}</div>`
            : html;
    };
    const withMissingFigures = (site: Site, missing: string[]) => {
        if (!missing.length) return site.ctx.figures;
        const figures = new Map(site.ctx.figures);
        const loaded = loadFigures(
            join(site.root ?? root, "figures"),
            missing,
            new Set(missing),
            site.ctx.figurePreview === deferredFigureHtml ? INLINE_FIGURE_LIMIT : undefined,
        );
        for (const figure of loaded.figures) figures.set(figure.name, figure);
        return figures;
    };

    const fileViews = (site: Site, interactive: boolean): NonNullable<RenderCtx["fileView"]> => {
        const active = new Set<string>();
        const minimum = site.previews?.viewers === "minimum";
        return (ref, html) => {
            const links = site.download !== "block" && ref.link !== false;
            const ext = fileExtension(ref.file);
            const record = ref.record || site.subformats?.some((format) => format.ext === ext);
            const viewer = record ? "record" : defaultViewerMap.get(ext);
            if (viewer === "markdown" && !ref.page && !html) {
                if (active.has(ref.file)) return fileViewFallback(ref, links);
                ref = {
                    ...ref,
                    origin: ref.origin ?? sourceOrigin(readManifest(site.root ?? root), ref.file),
                };
                const bytes =
                    ref.source ??
                    (site.readLinkedFile
                        ? site.readLinkedFile(ref.file)
                        : readProjectFile(ref.file, site.root));
                if (bytes !== undefined) {
                    active.add(ref.file);
                    try {
                        const { doc, source } = compileDraft(
                            draftContext(site),
                            ref.file,
                            bytes.toString(),
                        );
                        const names = new Set(doc.refs.figures);
                        const missing = source.referencedFiles.filter(
                            (file) =>
                                names.has(figureName(file)) &&
                                !site.ctx.figures.has(figureName(file)),
                        );
                        html = blocksHtml(doc.blocks, {
                            ...site.ctx,
                            figures: withMissingFigures(site, missing),
                            linkGraph: draftLinkGraph(site, doc.file, doc.refs.documents),
                            terms: [...site.ctx.terms, ...source.terms],
                        });
                    } finally {
                        active.delete(ref.file);
                    }
                }
            }
            if (interactive)
                return fileViewHtml(
                    { ...ref, record },
                    record && !ref.record ? "" : html,
                    minimum,
                    links,
                );
            return viewer && (!minimum || viewer === "markdown") && html
                ? html
                : fileViewFallback(ref, links);
        };
    };
    const textfilePreviewErrors = (site: Site, file: string, source: string): string[] => {
        const errors = textfilePreview(site, file, source).errors;
        try {
            validateSubformatFile(root, file, source, site.previews?.domains);
        } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
        }
        return errors;
    };

    /** Hidden skill entries are readable only through the validated project skill list. */
    const readProjectFile = (file: string, projectRoot = root): Buffer | undefined => {
        try {
            // One embedded file is checked on its own path: a page asks for many of them.
            const manifest = readManifest(projectRoot);
            if (manifest.errors.length) return undefined;
            return isProjectFile(projectRoot, file)
                ? readFileSync(textfilePath(projectRoot, file))
                : isSkillFile(file)
                  ? readProjectSkills(projectRoot)
                        .find((skill) => skill.file === file)
                        ?.files.get("SKILL.md")
                  : undefined;
        } catch {
            return undefined;
        }
    };

    const filePage = (
        site: Site,
        file: string,
        content: Buffer,
        download = site.ctx.downloads?.get(file),
    ): { title: string; main: string; sourceFile?: string } => {
        const staticSite = { ...site, ctx: { ...site.ctx, fileView: undefined } };
        const viewer = defaultViewerMap.get(fileExtension(file));
        let preview = "";
        let sourceFile: string | undefined;
        if (/\.(svg|png|jpe?g|gif|webp)$/i.test(file)) {
            const extension = file.split(".").pop()?.toLowerCase();
            const mime = extension === "svg" ? "svg+xml" : extension === "jpg" ? "jpeg" : extension;
            preview = `<img alt="" src="data:image/${mime};base64,${content.toString("base64")}">`;
            if (extension === "svg") sourceFile = file;
        } else if (/\.(pdf|dxf|html?)$/i.test(file)) {
            preview = formatPreview(staticSite, [file])(file);
            if (!/\.pdf$/i.test(file)) sourceFile = file;
        } else if (/\.(mp4|webm|ogg)$/i.test(file)) {
            preview = `<video data-dooc-video controls playsinline preload="metadata" aria-label="Video preview" src="data:video/${file.split(".").pop()};base64,${content.toString("base64")}"></video>`;
        } else {
            try {
                const source = new TextDecoder("utf-8", { fatal: true }).decode(content);
                if (source.includes("\0")) throw new Error("Binary file");
                sourceFile = file;
                // The heading carries the download, so blocks do not repeat it.
                preview = textfilePreviewHtml(
                    { ...staticSite, ctx: { ...staticSite.ctx, downloads: undefined } },
                    file,
                    source,
                );
            } catch {
                preview = BOX_ICON;
            }
        }
        preview = site.ctx.fileView?.({ file }, viewer === "markdown" ? "" : preview) ?? preview;
        if (!site.ctx.minimumViewers && (viewer === "image" || viewer === "video"))
            preview = resourcePreviewHtml(preview, { file });
        return {
            title: file,
            sourceFile,
            main: `<article class="res-page res-file-page"><nav class="res-crumbs"><a href="/_files">${workspaceText(site)}</a></nav><h1>${escapeHtml(file)}${download ? resourceDownloadHtml(file, download) : ""}</h1><div class="res-preview${sourceFile ? " res-text-preview" : ""}">${preview}</div></article>`,
        };
    };

    const formatPreview = (site: Site, files: string[]): ((file: string) => string) => {
        const visual = files.filter(isFigureFile);
        const missing = visual.filter((file) => !site.ctx.figures.has(figureName(file)));
        const figures = withMissingFigures(site, missing);
        return (file) => {
            const figure = figures.get(figureName(file));
            if (figure)
                return blocksHtml([{ type: "figureRef", name: figure.name }], {
                    ...site.ctx,
                    figures,
                });
            try {
                const html = textfilePreviewHtml(
                    { ...site, ctx: { ...site.ctx, fileView: undefined } },
                    file,
                    readTextfile(site.root ?? root, file),
                );
                return site.ctx.fileView?.({ file }, html) ?? html;
            } catch {
                return site.ctx.fileView?.({ file }, "") ?? "";
            }
        };
    };

    const renderFormatCollection = (
        site: Site,
        selector: string,
        query = "",
        title = selector,
    ): string => {
        const project = site.root ?? root;
        const alias = selector && fenceFormat(selector);
        if (!query && site.subformats?.some(({ ext }) => ext === selector || ext === alias)) {
            const files = site.filePaths ?? filesSnapshot(project).files.map((item) => item.path);
            const index = resourceIndex(project, files, site.previews?.domains);
            const format = index.formats?.includes(selector) ? selector : alias;
            if (index.subformats.some(({ ext }) => ext === format))
                return `<div class="subformat-page">${formatPageHtml(index, format, title)}</div>`;
        }
        const options = parseFormatQuery(query);
        const collection = readFormatCollection(project, selector, options);
        const missing = collection.records
            .filter((record) =>
                record.preview?.some(
                    (block) => block.type === "figureRef" && !site.ctx.figures.has(block.name),
                ),
            )
            .map((record) => record.file);
        return blocksHtml([formatCollectionBlock(collection, options)], {
            ...site.ctx,
            figures: withMissingFigures(site, missing),
        });
    };

    // These tools read their own data after mounting. Share their empty hosts with direct URLs.
    const managerPage = (
        site: Pick<Site, "root" | "workspace">,
        rest: string,
    ): { title: string; main: string; sourceFile?: string } | undefined => {
        if (rest === "") {
            return {
                title: workspaceName(site),
                main: `<article class="res-page files-page resource-library"><div id="files-manager"></div></article>`,
            };
        }
        if (rest === "_manifest") {
            const file = manifestFile(site.root ?? root);
            return {
                title: file,
                sourceFile: file,
                main: `<article class="res-page resource-library manifest-page"><div id="manifest-manager" data-file="${escapeHtml(file)}"></div></article>`,
            };
        }
        if (rest === "_llm")
            return {
                title: "LLM",
                main: '<article class="res-page resource-library llm-page"><div id="llm-providers"></div></article>',
            };
        if (rest === "_extensions")
            return {
                title: "Plugins",
                main: '<article class="res-page resource-library"><div id="extensions-manager"></div></article>',
            };
        if (rest === "_git")
            return site.workspace?.protocol === "git" && sharedBranch === undefined
                ? {
                      title: `${site.workspace.repo ?? "repo"} [${site.workspace.branch}]`,
                      main: '<article class="res-page resource-library git-page"><div id="git-manager"></div></article>',
                  }
                : undefined;
    };

    const managerTemplates = (site: NavigationSite): string =>
        ["_files", "_manifest", "_git", "_extensions"]
            .map((name) => {
                const page = managerPage(site, name === "_files" ? "" : name);
                if (!page) return "";
                const title = pageTitle("edit", page.title, site);
                return `<template data-tool="/${name}" data-title="${escapeHtml(title)}"${page.sourceFile ? ` data-file="${escapeHtml(page.sourceFile)}"` : ""}>${page.main}</template>`;
            })
            .join("");

    const resourcesMain = (
        site: Site,
        rest: string,
    ): { title: string; main: string; sourceFile?: string } | undefined => {
        const download = (file: string): string => {
            const href = site.ctx.downloads?.get(file);
            return href ? resourceDownloadHtml(file, href) : "";
        };
        const manager = managerPage(site, rest);
        if (manager) return manager;
        if (/^_format(?:[/?]|$)/.test(rest)) {
            const [path, query = ""] = rest.split("?");
            const selector = path?.slice(8) ?? "";
            if (selector) formatSelector(selector);
            const files =
                site.filePaths ?? filesSnapshot(site.root ?? root).files.map((item) => item.path);
            const formats = [...new Set(files.map(fileFormat))].sort();
            const choices = new Set(["", ...Object.keys(FORMAT_TRAITS), ...formats]);
            for (const [trait, members] of Object.entries(FORMAT_TRAITS)) {
                for (const [child, formats] of Object.entries(FORMAT_TRAITS))
                    if (child !== trait && formats.every((format) => members.includes(format)))
                        choices.add(`${trait}/${child}`);
                for (const format of formats)
                    if (matchesFormat(format, trait)) choices.add(`${trait}/${format}`);
            }
            choices.add(selector);
            const navigation = `<nav class="format-navigation" aria-label="Format collections" data-i18n-aria-label="Format collections"><label><span data-i18n="Collection">Collection</span><select data-format-path>${[...choices].map((value) => `<option value="${escapeHtml(value)}"${value === selector ? " selected" : ""}${value ? "" : ' data-i18n="All formats"'}>${escapeHtml(value || "All formats")}</option>`).join("")}</select></label><code>format/${escapeHtml(selector || "all")}</code></nav>`;
            const content = renderFormatCollection(site, selector, query);
            return {
                title: "Format",
                main: `<article class="res-page resource-library resource-results">${navigation}${content}</article>`,
            };
        }
        if (rest === "_library" || rest.startsWith("_library/")) {
            const view =
                rest.slice("_library".length).replace(/^\//, "") ||
                (readManifest(site.root ?? root).libraries?.[0] ?? "urls");
            return isReferenceLibrary(view) || ["codeblocks", "dictionary", "code"].includes(view)
                ? resourcesMain(site, view)
                : undefined;
        }
        const [kind = "", ...tail] = rest.split("/");
        const file = tail.length > 0 ? decodeURIComponent(tail.join("/")) : undefined;
        if (!file && (kind === "dictionary" || kind === "code"))
            return resourcesMain(site, "codeblocks");
        if (!file && kind === "link-graph") {
            const manifest = siteManifest(site);
            const url = libraryUrl({ file: manifest, view: kind });
            return {
                title: "Link graph",
                main: `<article class="res-page resource-library link-graph-page">${resourceTabs(kind, readManifest(site.root ?? root).libraries)}<div class="format-navigation toc-library-options"><code>![](${escapeHtml(url)})</code></div>${linkGraphHtml(site, manifest, manifest)}</article>`,
            };
        }
        if (!file && kind === "toc") {
            const owner = site.root ?? root;
            const manifest = manifestFile(owner);
            const sources = new Map([[manifest, ""]]);
            for (const entry of site.entries) {
                if (entry.included && entry.origin)
                    sources.set(entry.origin, entry.root ? "" : entry.id);
                if (isContentPage(entry) && entry.sourceFile)
                    sources.set(entry.sourceFile, entry.root ? "" : entry.id);
            }
            const choices = [...sources]
                .map(
                    ([path, id]) =>
                        `<option value="${escapeHtml(path)}" data-page="${escapeHtml(id)}">${escapeHtml(path)}</option>`,
                )
                .join("");
            return {
                title: "Table of contents",
                main: `<article class="res-page resource-library" data-toc-library>${resourceTabs("toc", readManifest(owner).libraries)}<div class="format-navigation toc-library-options"><label><span data-i18n="Page or manifest file">Page or manifest file</span><select data-toc-source>${choices}</select></label><label><input type="checkbox" data-toc-recursive checked><span data-i18n="Include all descendants">Include all descendants</span></label><code data-toc-embed aria-live="polite">![](${escapeHtml(tocUrl(manifest))})</code></div><div data-toc-results>${contentsLibrary(site, manifest, true)}</div></article>`,
            };
        }
        if (kind === "schema" && file) {
            const config = site.subformats?.find((format) => format.ext === file);
            if (!config) return undefined;
            const title = `${config.ext} — JSON Schema`;
            const schemaRoot = site.root ?? root;
            let content: string;
            try {
                if (!filesSnapshot(schemaRoot).files.some((item) => item.path === config.schema))
                    throw new Error("Subformat schema is not available in the workspace");
                const raw = readTextfile(schemaRoot, config.schema);
                const { schema, context } = compileSubformatSchema(raw, {
                    root: schemaRoot,
                    file: config.schema,
                    domains: site.previews?.domains,
                });
                content = jsonSchemaHtml(schema, context);
                content += `<details><summary data-i18n="JSON text">JSON text</summary>${blocksHtml([{ type: "code", lang: "json", lines: raw.split("\n") }])}</details>`;
            } catch (error) {
                content = `<p class="err" role="alert">${escapeHtml(error instanceof Error ? error.message : String(error))}</p>`;
            }
            return {
                title,
                main: `<article class="res-page json-schema-page"><h1>${escapeHtml(title)}</h1><p><a href="/_files/file/${encodeURIComponent(config.schema)}" data-resource-source="${escapeHtml(config.schema)}">${escapeHtml(config.schema)}</a></p>${content}</article>`,
            };
        }
        if (
            !file &&
            (kind === "codeblocks" || isReferenceLibrary(kind) || kind === "_subformats")
        ) {
            const index = resourceIndex(
                site.root ?? root,
                site.filePaths ?? filesSnapshot(site.root ?? root).files.map((item) => item.path),
                site.previews?.domains,
            );
            if (site.workspace?.protocol === "git" && index.subformats.length)
                setSubformatChanges(root, index.subformats);
            return {
                title:
                    kind === "_subformats"
                        ? "Subformats"
                        : kind === "codeblocks"
                          ? "Format"
                          : "Library",
                main: `<article class="res-page files-page resource-library">${kind === "_subformats" ? "" : resourceTabs(kind, index.libraries)}${resourceLibraryHtml(index, kind === "_subformats" ? "subformats" : kind, undefined, false, formatPreview(site, index.files?.map((item) => item.file) ?? []))}</article>`,
            };
        }
        const all = siteResources(site);
        if (kind === "file" && file) {
            const resource = all.find((item) => item.path === file);
            if (resource)
                return resourcesMain(site, `${resource.kind}/${encodeURIComponent(resource.file)}`);
            const content = readProjectFile(file, site.root);
            return content && filePage(site, file, content);
        }
        if (!RESOURCE_KINDS.includes(kind as ResourceKind)) {
            return undefined;
        }
        const k = kind as ResourceKind;
        const crumbs = `<nav class="res-crumbs"><a href="/_files">${workspaceText(site)}</a> › ${file ? `<a href="${resourceHref(k)}" data-i18n="${k}">${k}</a> › ${escapeHtml(file)}` : k}</nav>`;
        if (file == null) {
            return {
                title: `${k} — ${workspaceName(site)}`,
                main: `<article class="res-page">${k === "terms" ? "" : crumbs}<h1 data-i18n="${k}">${translate("eng", k)}</h1>${
                    k === "terms"
                        ? termsHtml(
                              site.ctx.terms,
                              resolveLanguage(
                                  site.contentLanguage ?? site.defaultLang,
                                  site.languages,
                              ),
                              true,
                          )
                        : resourceCards(
                              site,
                              all.filter((r) => r.kind === k),
                          )
                }</article>`,
            };
        }
        const r = all.find((x) => x.kind === k && x.file === file);
        if (!r) {
            return undefined;
        }
        const fig =
            k === "figures" || k === "html" ? site.ctx.figures.get(figureName(r.path)) : undefined;
        const used = resourceUsage(site, r);
        const snippet =
            k === "terms"
                ? isTermFile(r.file)
                    ? `[](${termFileUrl(r.file)})`
                    : undefined
                : fig
                  ? `![](${r.path})`
                  : undefined;
        const rows = [
            ["path", `<code>${escapeHtml(r.path)}</code>`],
            ["size", sizeOf(r.path)],
            ...(fig ? [["kind", fig.kind]] : []),
            ...(fig?.title ? [["title", escapeHtml(fig.title)]] : []),
            ...(fig?.desc ? [["desc", escapeHtml(fig.desc)]] : []),
            ...(snippet
                ? [["syntax", `<code class="res-snippet">${escapeHtml(snippet)}</code>`]]
                : []),
            [
                k === "icons" || k === "markdown" ? "doc" : "used in",
                used.length === 0
                    ? `<span class="res-sub" data-i18n="none">none</span>`
                    : used
                          .map(
                              (e) =>
                                  `<a href="/${e.id}">${escapeHtml(docDisplayName(e.frontmatter, e.id))}</a>`,
                          )
                          .join(", "),
            ],
        ];
        let preview = resourcePreview(site, r);
        if (!site.ctx.minimumViewers && (fig || k === "icons"))
            preview = resourcePreviewHtml(preview, { file: r.path });
        return {
            title: `${r.file} — Files`,
            ...(/\.(?:svg|html|termth|md|markdown)$/i.test(r.path) ? { sourceFile: r.path } : {}),
            main: `<article class="res-page res-file-page">${crumbs}<h1>${escapeHtml(r.file)}${download(r.path)}</h1><div class="res-preview${k === "icons" ? " square" : ""}">${preview}</div><details class="res-details"><summary data-i18n="File details">File details</summary><dl class="res-dl">${rows.map(([dt, dd]) => `<dt data-i18n="${dt}">${dt}</dt><dd>${dd}</dd>`).join("")}</dl></details></article>`,
        };
    };

    const figurePage = (site: Site, fig: FigureEntry): { title: string; main: string } => {
        const title = fig.title ?? fig.file;
        return {
            title,
            main: docHtml(
                { title },
                [{ type: "figureRef", name: fig.name, caption: title }],
                [],
                site.ctx,
            ),
        };
    };

    /** View-mode page for a file that a document links to; catalog figures keep their framed page. */
    const linkedFilePage = (
        site: Site,
        file: string,
    ): { title: string; main: string } | undefined => {
        const fig = [...site.ctx.figures.values()].find((fig) => fig.file === file);
        if (fig) return figurePage(site, fig);
        const content = site.readLinkedFile
            ? site.readLinkedFile(file)
            : readProjectFile(file, site.root);
        if (!content) return undefined;
        // Builds only map exported dependencies, so link-only files are embedded here.
        const page = filePage(
            site,
            file,
            content,
            site.ctx.downloads &&
                (site.ctx.downloads.get(file) ??
                    `data:application/octet-stream;base64,${content.toString("base64")}`),
        );
        // Breadcrumbs lead to the editor's file manager, which view mode does not serve.
        return {
            title: page.title,
            main: page.main.replace(/<nav class="res-crumbs">.*?<\/nav>/, ""),
        };
    };

    // Browser tab title — shared by page() and `/api/page` (doc switching via client-side navigation).
    const pageTitle = (mode: ServeMode, title: string, site: NavigationSite): string =>
        mode === "preview"
            ? (site.entries.find((entry) => entry.root)?.frontmatter?.title ?? site.title ?? title)
            : title === site.title
              ? title
              : `${title} — ${site.title ?? "dooc edit"}`;

    // Navigation follows the manifest hierarchy via routing.docPath.
    const siteIconImages = (site: Pick<Site, "icon" | "iconVariants">): string => {
        const iconImg = `<img id="site-icon" alt=""${site.icon ? ` src="${svgDataUri(site.icon)}"` : " hidden"}>`;
        const iconVariants = Object.entries(site.iconVariants ?? {});
        // The base image sits in a wrapper so theme switching and edit-client's #site-icon.hidden never fight.
        return iconVariants.length
            ? `<span class="site-icon-variants" data-theme-variants><span data-theme-variant="">${iconImg}</span>${iconVariants.map(([theme, svg]) => `<img data-theme-variant="${escapeHtml(theme)}" alt="" src="${svgDataUri(svg)}" hidden>`).join("")}</span>`
            : iconImg;
    };

    const page = (mode: ServeMode, site: Site, opts: PageOpts): string => {
        const emptyEditor = opts.client === "empty-editor";
        const currentDocument = site.entries.find((entry) => entry.id === opts.currentId);
        const rootPage = site.entries.find((entry) => entry.root);
        const rootJump = rootPage ? docHref(site.entries, rootPage.id) : "";
        const rootCurrent = currentDocument?.root && (!opts.currentRes || opts.currentRes === "/");
        const nav = navGroupsHtml(
            historicalReadOnly || opts.client ? "preview" : mode,
            site,
            opts.currentId,
            opts.currentRes,
            { editor: mode === "edit", published: !!opts.publish, empty: !!opts.client },
        );
        const editorButtons = mode === "edit" ? "<dooc-editor-buttons></dooc-editor-buttons>" : "";
        const siteTitle = escapeHtml(site.title ?? "dooc");
        const rootEdit =
            mode === "edit" && !historicalReadOnly && !emptyEditor
                ? `<button type="button" data-root-source aria-haspopup="dialog" aria-label="Edit root page" title="Edit root page" data-i18n-aria-label="Edit root page" data-i18n-title="Edit root page">${icon('<path d="m4 12 8.8-8.8a1.6 1.6 0 0 1 2.3 2.3L6.3 14.3l-3.4.9Z"/><path d="m11.4 4.6 2.3 2.3"/>', 16)}</button>`
                : "";
        const tabIcons = { "": site.icon, ...site.iconVariants };
        const favicons =
            mode === "preview"
                ? Object.entries(tabIcons)
                      .flatMap(([theme, svg]) =>
                          svg && ["", "light", "dark"].includes(theme)
                              ? `<link data-document-icon="${theme}" rel="icon" type="image/svg+xml" href="${svgDataUri(squareSvg(svg) ?? svg)}"${theme ? ` media="(prefers-color-scheme: ${theme})"` : ""}>`
                              : [],
                      )
                      .join("\n")
                : "";
        const editableIcon = mode === "edit" && !emptyEditor;
        const siteIcon = `<span id="site-icon-slot"${editableIcon ? ' title="Change site icon" data-i18n-title="Change site icon"' : ""}>${siteIconImages(site)}${DOCS_ICON}${editableIcon ? '<button class="nav-icon-pick" type="button" aria-label="Change site icon" data-i18n-aria-label="Change site icon" aria-haspopup="dialog"></button>' : ""}</span>`;
        const output = opts.publish?.output;
        const script = (js: string): string =>
            output
                ? `<script src="${escapeHtml(output.asset(js, "js"))}"></script>`
                : `<script>${inlineScript(js)}</script>`;
        const selectionSearch = opts.publish?.selectionSearch;
        const css = selectionSearch
            ? ""
            : `dooc-file-view, dooc-viewer-table-header, ${PREVIEWERS.map(({ id }) => `dooc-viewer-${id}`).join(", ")} { display: contents; }
${fontCss(Boolean(opts.publish))}${CSS}${mode === "edit" ? EDIT_CSS : ""}`;
        const readerStyleId =
            selectionSearch || (opts.publish && site.download === "easy")
                ? ' id="reader-style"'
                : "";
        const stylesheet = output
            ? `<link${readerStyleId} rel="stylesheet" href="${escapeHtml(output.asset(css, "css"))}">`
            : `<style${readerStyleId}>${css}</style>`;
        const bootScripts =
            opts.boot != null
                ? `<script id="boot" type="application/json">${JSON.stringify(opts.boot).replace(/</g, "\\u003c")}</script>
<script src="/assets/edit.js"></script>
<script src="/assets/client.js"></script>`
                : !opts.publish
                  ? `<script src="/assets/${mode === "edit" && opts.currentRes === "_manifest" ? "manifest" : "ui"}.js"></script>`
                  : opts.publish.subformatJs
                    ? script(opts.publish.subformatJs)
                    : "";
        // Interaction layer of the schema graph (zoom / pan / box drag / enlarged view). Shared by
        // preview / edit. Figures are readable without JS, so defer is enough (= progressive
        // enhancement).
        const languageMenu = opts.boot
            ? languageFieldHtml(
                  site.defaultLang,
                  site.contentLanguage,
                  currentDocument?.translatedLanguages,
                  site.contentLanguages,
              )
            : "";
        const main =
            opts.boot != null || (opts.client && mode === "edit")
                ? `<main class="editor-workspace">
<div id="preview-panes"${opts.currentRes !== undefined ? " hidden" : ""}><section class="preview-pane active" aria-label="Active pane" data-i18n-aria-label="Active pane"><div class="pane-actions"></div><div class="preview-content">${opts.main}</div></section></div></main>${script(`(${captureBlockSources.toString()})(document.currentScript.previousElementSibling);`)}`
                : mode === "edit" && opts.currentRes !== undefined
                  ? `<main class="resources-pane">${opts.main}</main>`
                  : `<main tabindex="-1"${pageTitle("preview", "", site) ? "" : " data-use-page-title"}><div class="page-actions"></div>${opts.main}</main>`;
        const graphScript = output?.graph
            ? `<script type="module" src="${escapeHtml(output.graph)}"></script>`
            : opts.publish
              ? script(opts.publish.graphJs)
              : `<script>(${loadPreviewScript.toString()})("/assets/graph.js", "svg[data-sg-layout], [data-mermaid]", "module");</script>`;
        const resource =
            mode === "edit" && opts.client === "loading"
                ? `(${isToolPath.toString()})(location.pathname)`
                : String(mode === "edit" && opts.currentRes !== undefined);
        const initialTheme = `var __name = (f) => f;
${selectionSearch ? "if (!document.documentElement.dataset.theme) " : ""}(${initializeThemes.toString()})(${JSON.stringify(site.themes)}, ${resource});`;
        const frame = `<!doctype html><html lang="en"${site.accentColor ? ` style="--project-accent:${escapeHtml(site.accentColor)}"` : ""}><head><meta charset="utf-8">
${opts.publish ? `<meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">${opts.publish.network ? "" : offlinePolicy(Boolean(output))}` : ""}
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${inlineScript(initialTheme)}</script>
<style data-initial-theme>${INITIAL_THEME_CSS}</style>
<title>${escapeHtml(pageTitle(mode, opts.title, site))}</title>
${favicons}
${script(`(${mountFigureFrames.toString()})(document);
(${mountThemeVariants.toString()})(document);`)}
${stylesheet}</head>
<body${opts.webMcp ? " data-web-mcp" : ""}${opts.client === "loading" ? " data-client-loading" : emptyEditor ? " data-empty-editor" : ""}${!opts.publish && mode === "preview" ? " data-viewer-read-only" : ""}${opts.publish ? "" : ` data-viewer-scope="${viewerProject}" data-viewer-records="${escapeHtml((site.subformats ?? []).map(({ ext }) => ext).join(","))}"`}${site.previews?.viewers === "minimum" ? " data-minimum" : ""}${mode === "edit" ? ` data-draft-project="${escapeHtml(root)}"` : ""} data-content-language="${escapeHtml(site.contentLanguage ?? site.defaultLang)}" data-document-manifest="${escapeHtml(currentDocument?.origin ?? "")}" data-document-path="${escapeHtml(currentDocument ? docPath(site.entries, currentDocument.id) : mode === "edit" ? "/" : "")}"${mode === "edit" ? ' class="edit"' : ""}${site.download ? ` data-download="${site.download}"` : ""}${site.sourceBase ? ` data-source-base="${escapeHtml(site.sourceBase)}"` : ""}><div id="sidebar-slot"><nav id="sidebar"><div id="sidebar-resize" class="panel-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="sidebar" aria-label="Resize sidebar" data-i18n-aria-label="Resize sidebar" title="Resize sidebar" data-i18n-title="Resize sidebar"></div><div id="sidebar-head">${siteIcon}<a id="site-title" class="site-title${rootCurrent ? " cur" : ""}"${emptyEditor ? "" : ' href="/"'}${/^https?:\/\//i.test(rootJump) ? ` data-jump-url="${escapeHtml(rootJump)}"` : ""} title="${siteTitle}"${rootCurrent ? ' aria-current="page"' : ""}${mode === "edit" && !emptyEditor ? ` data-title="${escapeHtml(site.title ?? "")}" aria-keyshortcuts="F2"` : ""}>${siteTitle}</a>${rootEdit}<button class="nav-tree-toggle" type="button"${emptyEditor ? " disabled" : ""} data-nav-root-toggle aria-controls="nav-docs" aria-expanded="true" aria-label="Toggle ${siteTitle}">${DISCLOSURE_ICON}</button><button id="sidebar-toggle" type="button" aria-controls="sidebar-content" aria-expanded="true" title="Close sidebar" data-i18n-title="Close sidebar">${SIDEBAR_ICON}</button></div><div id="sidebar-content"><div id="nav-groups">${nav}</div>${editorButtons}<div id="nav-status" role="status" aria-live="polite"></div></div></nav></div>${languageMenu}${readingLayoutMenu}${main}${opts.aside ?? ""}
${script(`(${mountLayoutStates.toString()})(${JSON.stringify(Object.entries(LAYOUT_STATES))});`)}
`;
        const toolsSpace =
            mode === "edit" && !emptyEditor
                ? `(() => {
  // Keep the display controls in place until the workspace tools are rendered.
  const nav = document.getElementById("nav-groups");
  const key = "docs:nav-tools-height";
  if (document.body.hasAttribute("data-client-loading")) {
    try { nav.style.paddingBottom = Number(sessionStorage.getItem(key)) + "px"; } catch {}
  } else {
    window.addEventListener("pagehide", () => {
      const versions = document.getElementById("document-versions");
      if (!versions || !versions.offsetHeight) return;
      const height = nav.getBoundingClientRect().bottom - versions.getBoundingClientRect().bottom;
      try { sessionStorage.setItem(key, String(height)); } catch {}
    });
  }
})();`
                : "";
        const sidebarScripts = `${toolsSpace}
(${mountSidebarTooltips.toString()})();
(${mountCollapsedSidebarNavigation.toString()})();`;
        const themePickers = `(${mountThemePickers.toString()})(${JSON.stringify(THEME_ICONS)}, ${JSON.stringify(site.themes)});`;
        if (opts.client)
            return `${frame}<script>
try { document.body.classList.toggle("sidebar-closed", matchMedia("(max-width: ${mode === "edit" ? 820 : 600}px)").matches || localStorage.getItem("docs:sidebar-open") === "0"); } catch {}
const toggle = document.getElementById("sidebar-toggle");
const open = !document.body.classList.contains("sidebar-closed");
toggle.setAttribute("aria-expanded", String(open));
toggle.title = toggle.ariaLabel = open ? "Close sidebar" : "Open sidebar";
${sidebarScripts}
${mode === "edit" ? themePickers : ""}
</script><script src="/assets/client.js"></script></body></html>`;
        return `${frame}${script(`
${sidebarScripts}
(${mountLinkPreviews.toString()})(${workspaceFetch.toString()}, ${!opts.publish || !!opts.publish.network}, ${JSON.stringify(SCROLLBAR_CSS)});
(${mountDocumentLinks.toString()})(${showDialog.toString()}, ${!opts.publish || !!opts.publish.network}${opts.publish ? "" : `, ${workspaceFetch.toString()}`});
${themePickers}
${site.download === "block" ? `(${inlineScript(mountDownloadBlock.toString())})();` : ""}
(${mountResourceExpand.toString()})();
(${mountResourceTabs.toString()})(document${site.download === "block" ? `, ${mountDownloadBlock.toString()}` : ""});
`)}
${bootScripts}${site.ctx.downloads ? (opts.publish ? (opts.publish.downloadData ?? "") + script(site.downloadClient ?? "") : '<script src="/assets/download.js"></script>') : ""}${graphScript}
${opts.publish ? (opts.publish.openApiJs ? script(opts.publish.openApiJs) : "") : script(openApiScript({ url: "/assets/scalar.js" }))}
<script id="code-grammars" type="application/json"${opts.publish ? "" : ' data-src="/assets/code-grammars.json"'}>${opts.publish ? JSON.stringify(site.codeGrammars ?? []).replace(/</g, "\\u003c") : "[]"}</script>
${opts.publish ? script(opts.publish.codeJs) : `<script>(${loadPreviewScript.toString()})("/assets/code.js", ".codeblk");</script>`}
${script(`
(() => {
// Functions toString'd under tsx (esbuild keepNames) contain __name(...) calls; define a no-op.
var __name = (f) => f;
const focusPage = ${focusNavTree.toString()};
const readVisible = ${readWithVisibleRetry.toString()};
const contentLanguage = () => JSON.parse(document.getElementById("boot")?.textContent || "null")?.contentLanguage || ${JSON.stringify(site.contentLanguage ?? site.defaultLang)};
const localeFetch = (url, init = {}) => (${workspaceFetch.toString()})(url, { ...init, headers: { ...init.headers, "x-docs-language": contentLanguage() } });
(${mountTerms.toString()})(document);
(${mountTables.toString()})(document);
const projectFonts = ${JSON.stringify(site.fonts ?? []).replace(/</g, "\\u003c")};
${site.ctx.downloads ? `(${mountResourceDownloads.toString()})(${workspaceFetch.toString()});` : ""}
(${mountToc.toString()})(document);
${linkGraphScript()}
(${mountSectionFolds.toString()})(document);
(${mountVideos.toString()})(document);
${opts.publish ? "" : `(${mountFigurePreviews.toString()})(readVisible, ${workspaceFetch.toString()});`}
void (${mountFontPickers.toString()})(${createFontSettings.toString()}, projectFonts);
(() => {
  const KEY = "docs:sidebar-open";
  const toggle = document.getElementById("sidebar-toggle");
  if (!toggle) return;
  const apply = (open) => {
    document.body.classList.toggle("sidebar-closed", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.dataset.i18nTitle = toggle.dataset.i18nAriaLabel = open ? "Close sidebar" : "Open sidebar";
    toggle.title = toggle.ariaLabel = window.__docsTranslate ? window.__docsTranslate(toggle.dataset.i18nTitle) : toggle.dataset.i18nTitle;
  };
  const narrow = matchMedia("(max-width: ${opts.boot ? 820 : 600}px)");
  let preferred;
  try { const saved = localStorage.getItem(KEY); if (saved !== null) preferred = saved !== "0"; } catch {}
  let open = !narrow.matches && preferred !== false;
  apply(open);
  narrow.addEventListener("change", () => { open = !narrow.matches && preferred !== false; apply(open); });
  toggle.addEventListener("click", () => {
    open = !open;
    preferred = open;
    try { localStorage.setItem(KEY, open ? "1" : "0"); } catch {}
    apply(open);
  });
  document.getElementById("sidebar-content")?.addEventListener("click", (event) => {
    if (open || !event.isTrusted || !(event.target instanceof Element) || !event.target.closest(".nav-row") || event.target.closest(".nav-create")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle.click();
  }, true);
})();
(${mountPanelResize.toString()})();
(() => {
  // Open/close: by default "the branch containing the current doc is open" (the server adds
  // .open), overridden by explicit user actions (sessionStorage = per tab only).
  const OPEN_KEY = "docs:nav-open";
  const nav = document.getElementById("nav-groups");
  const readOpen = () => { try { return JSON.parse(sessionStorage.getItem(OPEN_KEY) || "{}"); } catch { return {}; } };
  const applyOpen = () => {
    const o = readOpen();
    const tools = document.getElementById("nav-tools");
    if (tools) tools.open = o._tools !== false;
    const documents = document.getElementById("nav-docs");
    if (documents) documents.hidden = o._document === false;
    for (const it of document.querySelectorAll("#nav-groups .nav-item")) {
      const key = it.dataset.docId || it.dataset.nodeId;
      if (key in o) it.classList.toggle("open", o[key]);
    }
    focusPage(nav);
  };
  window.__docsNavOpen = (id, v) => {
    const o = readOpen();
    o[id] = v;
    try { sessionStorage.setItem(OPEN_KEY, JSON.stringify(o)); } catch {}
    if (id !== "_tools") applyOpen();
  };
  document.addEventListener("click", (ev) => {
    const t = ev.target instanceof Element ? ev.target.closest(".nav-tree-toggle") : null;
    if (!t) return;
    ev.preventDefault();
    const it = t.closest(".nav-item");
    const list = it?.querySelector(":scope > .nav-list") ?? document.getElementById("nav-docs");
    if (!list) return;
    const descendants = [...list.querySelectorAll(".nav-tree-toggle")];
    const open = it ? it.classList.contains("open") : !list.hidden;
    const expandAll = open && descendants.length > 0 && t.dataset.expansion !== "all";
    const o = readOpen();
    const set = (item, value) => {
      o[item?.dataset.docId || item?.dataset.nodeId || "_document"] = value;
      if (item) item.classList.toggle("open", value);
      else list.hidden = !value;
    };
    set(it, !open || expandAll);
    for (const child of descendants) set(child.closest(".nav-item"), expandAll);
    try { sessionStorage.setItem(OPEN_KEY, JSON.stringify(o)); } catch {}
    focusPage(nav, undefined, false, [t, ...descendants]);
  });
  document.addEventListener("toggle", (event) => {
    const tools = event.target;
    if (tools instanceof HTMLDetailsElement && tools.id === "nav-tools" && tools.isConnected)
      window.__docsNavOpen("_tools", tools.open);
  }, true);
  applyOpen();
  window.__docsNavRestore = applyOpen;
  document.addEventListener("docs:ui-language", () => focusPage(nav));
  // The focused path depends on the preferred width, never the animated rail width.
  const slot = document.getElementById("sidebar-slot");
  let width = slot.style.getPropertyValue("--sidebar-width");
  new MutationObserver(() => {
    const next = slot.style.getPropertyValue("--sidebar-width");
    if (next === width) return;
    width = next;
    focusPage(nav);
  }).observe(slot, { attributes: true, attributeFilter: ["style"] });
})();
(${mountPageJump.toString()})(focusPage);
(${mountContinuousReading.toString()})(${workspaceFetch.toString()}, ${!!opts.publish}, focusPage, readVisible);
${
    mode === "edit"
        ? `(() => {
  // Sidebar tree editing stays delegated while navigation nodes are reconciled.
  //   drag: top 1/4 of a row = before, bottom 1/4 = after, middle = move into that doc's children
  //         (at the end). A temporary row previews the destination until the move is saved.
  // The root placeholder and row buttons open the page type menu.
  const t = (key) => window.__docsTranslate?.(key) ?? key;
  const status = document.getElementById("nav-status");
  const setStatus = (message, error) => {
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("err", Boolean(error));
  };
  const refresh = async () => {
    if (window.__docsRefreshNav) return window.__docsRefreshNav();
    const cur = focusPage(document.getElementById("nav-groups"));
    const id = (cur && cur.closest(".nav-item")?.dataset.docId) || "";
    const currentLocation = globalThis.__doocAppNavigation?.page ?? location;
    const pathname = currentLocation.pathname.slice((globalThis.__doocClientBase ?? "").length) || "/";
    const rp = pathname.startsWith("/_library") ? pathname.slice(1) : ["/_manifest", "/_git", "/_extensions", "/_llm", "/_subformats", "/_format"].includes(pathname) ? pathname.slice(1) : pathname.startsWith("/_files") ? pathname.slice(8).replace(/^\\/|\\/$/g, "") : null;
    const res = await localeFetch("/api/nav?current=" + encodeURIComponent(id) + (rp == null ? "" : "&res=" + encodeURIComponent(rp)));
    if (res.ok) {
      const data = await res.json();
      document.documentElement.style.setProperty("--project-accent", data.accentColor || "");
      const slot = document.getElementById("site-icon-slot");
      if (slot && data.iconImages && slot.dataset.images !== data.iconImages) {
        slot.querySelector(".site-icon-variants, #site-icon")?.remove();
        slot.insertAdjacentHTML("afterbegin",data.iconImages);
        slot.dataset.images = data.iconImages;
      }
      (${updateNav.toString()})(document.getElementById("nav-groups"), data.html);
      const currentPage = document.querySelector('[data-subformat-nav][data-doc-id="' + CSS.escape(id) + '"] > .nav-row > a');
      if (currentPage && currentPage.pathname !== currentLocation.pathname) {
        const href = currentPage.getAttribute("href");
        const route = currentPage.dataset.doocClientHref === href ? href : (globalThis.__doocClientBase ?? "") + href;
        history.replaceState(null, "", globalThis.__doocAppNavigation?.href(route) ?? route);
      }
      const label = document.getElementById("site-title");
      if (!label.querySelector("form")) label.textContent = label.title = data.siteTitle || "dooc";
      label.dataset.title = data.siteTitle || "";
    }
    if (window.__docsNavRestore) window.__docsNavRestore();
    document.dispatchEvent(new Event("docs:ui-refresh"));
  };
  const context = () => ({ workspace: globalThis.__doocConnections?.active, language: contentLanguage() });
  const current = (target) => target.workspace === globalThis.__doocConnections?.active && target.language === contentLanguage();
  const post = async (path, body, target = context()) => {
    // Tell HMR, so the watch notification for our own write (dooc.yaml etc.) doesn't reload.
    const res = await (${workspaceFetch.toString()})(path, { method: "POST", headers: { "content-type": "application/json", "x-docs-language": target.language }, body: JSON.stringify(body) }, target.workspace);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || String(res.status));
    return data;
  };

  window.__docsRefreshSidebar = refresh;
  const docAction = (item, action) => {
    if (action === "delete") {
      document.dispatchEvent(new CustomEvent("docs:remove-sidebar-entry", {detail: item}));
      return;
    }
    if (item.hasAttribute("data-subformat-nav") || !window.__docsDocAction) {
      document.dispatchEvent(new CustomEvent("docs:rename-sidebar-entry", { detail: item }));
    } else {
      void window.__docsDocAction(item.dataset.docId, action);
    }
  };
  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-doc-action]") : null;
    if (!button) return;
    event.preventDefault();
    docAction(button.closest(".nav-item"), button.dataset.docAction);
  });
  const editSiteTitle = (label) => {
    if (document.body.dataset.versionReadOnly === "true") return;
    const target = context();
    if (document.querySelector(".nav-rename-form")) return;
    const original = label.textContent;
    const href = label.getAttribute("href");
    const baseTitle = label.dataset.title || null;
    const form = document.createElement("form");
    form.className = "nav-rename-form";
    form.title = t("Enter to save / Esc to cancel");
    const input = document.createElement("input");
    input.name = "title";
    input.value = original;
    input.required = true;
    input.maxLength = 256;
    input.setAttribute("aria-label", t("Site title"));
    form.append(input);
    label.replaceChildren(form);
    label.removeAttribute("href");
    input.select();
    let busy = false;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      form.remove();
      label.textContent = original;
      label.setAttribute("href", href);
      void refresh();
    };
    form.addEventListener("focusout", (event) => {
      if (!busy && !form.contains(event.relatedTarget)) close();
    });
    form.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        close();
        label.focus();
      } else if (event.key === "Enter") {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || closed || !input.value.trim()) return;
      busy = true;
      input.readOnly = true;
      try {
        const result = await post("/api/site-title", { title: input.value, baseTitle, language: target.language }, target);
        if (!current(target)) { close(); return; }
        const restoreFocus = form.contains(document.activeElement);
        closed = true;
        form.remove();
        label.textContent = label.title = result.title;
        label.dataset.title = result.title;
        label.setAttribute("href", href);
        if (restoreFocus) label.focus({preventScroll:true});
        await refresh();
        setStatus("", false);
      } catch (error) {
        setStatus(error.message, true);
        if (form.contains(document.activeElement)) input.focus();
      } finally {
        busy = false;
        input.readOnly = false;
      }
    });
  };
  const editLabel = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("button, input, form, .nav-doc-icon")) return;
    const label = target.closest("#site-title");
    if (label) {
      event.preventDefault();
      editSiteTitle(label);
      return;
    }
    const row = target.closest("#nav-groups [data-doc-id] > .nav-row");
    if (!row) return;
    event.preventDefault();
    docAction(row.closest("[data-doc-id]"), "rename");
  };
  document.addEventListener("dblclick", editLabel);
  document.addEventListener("keydown", (event) => { if (event.key === "F2") editLabel(event); });
  let dragContext;
  let dragged = null;
  let moving = false;
  const preview = (${createSidebarDropPreview.toString()})(${JSON.stringify(DOCS_ICON)});
  const clearDrag = () => {
    dragged?.classList.remove("dragging");
    dragged = null;
    preview.clear();
  };
  document.addEventListener("dragstart", (event) => {
    const row = event.target instanceof Element ? event.target.closest("#nav-groups .nav-row") : null;
    if (!row || !event.dataTransfer) return;
    if (moving || document.body.dataset.versionReadOnly === "true" || row.getAttribute("draggable") !== "true" || event.target.closest("input, button, .nav-doc-icon") || row.classList.contains("renaming")) {
      event.preventDefault();
      return;
    }
    clearDrag();
    dragContext = context();
    dragged = row.closest(".nav-item[data-doc-id]");
    if (!dragged) { event.preventDefault(); return; }
    dragged.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-doc-id", dragged.dataset.docId);
    if (dragged.dataset.sourceFile) {
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData("application/x-dooc-files", JSON.stringify([dragged.dataset.sourceFile]));
      event.dataTransfer.setData("application/x-dooc-workspace", dragContext.workspace ?? "local");
    }
  });
  const cancelDrag = () => {
    const wasDragging = !!dragged;
    clearDrag();
    if (wasDragging && !moving) void refresh();
  };
  document.addEventListener("dragend", cancelDrag);
  document.addEventListener("keydown", (event) => { if (dragged && event.key === "Escape") cancelDrag(); });
  window.addEventListener("blur", cancelDrag);
  document.addEventListener("dooc:workspace-changed", clearDrag);
  document.addEventListener("dragover", (event) => {
    if (!dragged || !event.dataTransfer || !current(dragContext)) return;
    const drop = preview.destination(event, dragged);
    const title = dragged.querySelector(":scope > .nav-row .nav-label").textContent;
    preview.show(drop, [title], dragged);
    if (!drop) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  });
  document.addEventListener("dragleave", (event) => {
    if (dragged && !(event.relatedTarget instanceof Element && event.relatedTarget.closest("#nav-docs, #sidebar-head"))) preview.clear();
  });
  document.addEventListener("drop", async (event) => {
    if (!dragged || !current(dragContext)) return;
    const drop = preview.destination(event, dragged);
    if (!drop) return;
    event.preventDefault();
    const target = dragContext;
    const id = dragged.dataset.docId;
    const { parent, index } = drop;
    clearDrag();
    moving = true;
    setStatus("Moving…", false);
    try {
      await post("/api/move", { id, parent, index }, target);
      if (!current(target)) return;
      preview.reveal(drop, window.__docsNavOpen);
      setStatus("Moved", false);
    } catch (error) {
      if (current(target)) setStatus("Failed to move: " + error.message, true);
    } finally {
      moving = false;
      if (current(target)) await refresh();
    }
  });

  document.addEventListener("docs:files-changed", () => { void refresh(); });

  // ── Page type menu and in-sidebar create form ──
  const suggestFileName = ${suggestDocFileName.toString()};
  const availableLibraries = () => JSON.parse(document.querySelector("[data-page-libraries]")?.content.textContent || "[]");
  const pageSubformats = () => JSON.parse(document.querySelector("[data-page-subformats]")?.content.textContent || "[]");
  const closeForm = () => { for (const f of document.querySelectorAll(".nav-new-item")) f.remove(); };
  const openForm = (trigger) => {
    const target = context();
    closeForm();
    if (document.body.classList.contains("sidebar-closed")) document.getElementById("sidebar-toggle")?.click();
    const parent = trigger.dataset.parent || "";
    const host = document.querySelector('#nav-groups .nav-list[data-parent="' + CSS.escape(parent) + '"]');
    if (!host) return;
    if (parent) window.__docsNavOpen(parent, true);
    const item = document.createElement("div");
    item.className = "nav-item nav-new-item";
    const row = document.createElement("div");
    row.className = "nav-row";
    const form = document.createElement("form");
    form.className = "nav-new";
    form.innerHTML =
      '<p class="nav-new-heading" data-i18n="Markdown page">Markdown page</p>' +
      '<input name="title" placeholder="title" data-i18n-placeholder="title" aria-label="title" data-i18n-aria-label="title" required autocomplete="off">' +
      '<div class="nav-new-file"><input name="name" placeholder="File path" data-i18n-placeholder="File path" aria-label="File path" data-i18n-aria-label="File path" required autocomplete="off" spellcheck="false"></div>' +
      '<div class="nav-new-actions"><button type="button" class="nav-new-cancel" data-i18n="Cancel">Cancel</button><button class="nav-new-go" type="submit" data-i18n="Create">Create</button></div>' +
      '<div class="err" role="alert"></div>';
    row.append(form);
    item.append(row);
    host.append(item);
    document.dispatchEvent(new Event("docs:ui-refresh"));
    const title = form.elements.namedItem("title");
    const nameInput = form.elements.namedItem("name");
    const submit = form.querySelector(".nav-new-go");
    const err = form.querySelector(".err");
    let nameTouched = false;
    let busy = false;
    const cancel = () => {
      if (busy) return;
      closeForm();
      trigger.focus();
    };
    form.querySelector(".nav-new-cancel").addEventListener("click", cancel);
    const directory = document.getElementById("nav-tools")?.dataset.uploadDirectory;
    title.addEventListener("input", () => {
      const name = suggestFileName(title.value);
      if (!nameTouched) nameInput.value = name && directory && directory !== "." ? directory + "/" + name : name;
    });
    nameInput.addEventListener("input", () => { nameTouched = true; });
    form.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); cancel(); }
    });
    // Keep partially filled forms when focus moves elsewhere.
    form.addEventListener("focusout", (e) => {
      if (busy || form.contains(e.relatedTarget) || title.value.trim() || nameInput.value.trim()) return;
      setTimeout(() => { if (item.isConnected && !item.contains(document.activeElement)) item.remove(); }, 0);
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = submit.disabled = title.readOnly = nameInput.readOnly = true;
      submit.setAttribute("aria-busy", "true");
      err.textContent = "";
      try {
        await post("/api/create", { parent: parent || undefined, title: title.value.trim(), path: nameInput.value.trim() }, target);
        if (!current(target)) return;
        closeForm();
        await refresh();
      } catch (error) {
        err.textContent = error.message;
      } finally {
        busy = submit.disabled = title.readOnly = nameInput.readOnly = false;
        submit.removeAttribute("aria-busy");
      }
    });
    item.scrollIntoView({ block: "nearest" });
    title.focus();
  };
  const menu = document.createElement("div");
  menu.id = "nav-page-menu";
  menu.className = "nav-page-menu";
  menu.popover = "auto";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", t("Page type"));
  menu.dataset.i18nAriaLabel = "Page type";
  menu.innerHTML =
    '<button type="button" role="menuitem" tabindex="-1" data-page-type="markdown" aria-haspopup="menu">${DOCS_ICON}<span data-i18n="Markdown">Markdown</span><span class="nav-page-chevron">${CHEVRON_ICON}</span></button>' +
    '<button type="button" role="menuitem" tabindex="-1" data-page-type="subformat" aria-haspopup="menu" popovertarget="nav-subformat-menu">${SUBFORMATS_ICON}Subformat<span class="nav-page-chevron">${CHEVRON_ICON}</span></button>' +
    '<button type="button" role="menuitem" tabindex="-1" data-page-type="library" aria-haspopup="menu">${STATICS_ICON}Library<span class="nav-page-chevron">${CHEVRON_ICON}</span></button>' +
    '<button type="button" role="menuitem" tabindex="-1" data-page-type="format" aria-haspopup="menu">${libraryIcon("codeblocks") ?? STATICS_ICON}<span data-i18n="Format">Format</span><span class="nav-page-chevron">${CHEVRON_ICON}</span></button>' +
    '<div id="nav-subformat-menu" class="subformat-picker-menu subformat-setting-menu" role="menu" aria-label="Subformat" popover="auto"></div><p class="err" role="alert"></p>';
  document.body.append(menu);
  const formatsMenu = menu.querySelector("#nav-subformat-menu");
  formatsMenu.tabIndex = -1;
  const formatTrigger = menu.querySelector('[data-page-type="subformat"]');
  const libraryTrigger = menu.querySelector('[data-page-type="library"]');
  const collectionTrigger = menu.querySelector('[data-page-type="format"]');
  const markdownTrigger = menu.querySelector('[data-page-type="markdown"]');
  const menuError = menu.querySelector(".err");
  let menuTrigger;
  let addingPage = false;
  document.addEventListener("dooc:workspace-changed", () => {
    closeForm();
    if (formatsMenu.matches(":popover-open")) formatsMenu.hidePopover();
    if (menu.matches(":popover-open")) menu.hidePopover();
  });
  const showMenu = (popup, trigger) => {
    popup.style.maxHeight = "";
    popup.showPopover();
    const rect = trigger.getBoundingClientRect();
    let left = rect.left;
    let top = rect.top;
    if (popup !== menu) {
      const parent = menu.getBoundingClientRect();
      left = parent.right + 4;
      if (left + popup.offsetWidth > innerWidth - 8 && parent.left - popup.offsetWidth - 4 >= 8)
        left = parent.left - popup.offsetWidth - 4;
      top = Math.max(8, Math.min(top, innerHeight - popup.offsetHeight - 8));
    }
    const bottom = rect.bottom;
    const above = popup === menu && innerHeight - top < popup.offsetHeight + 8 && bottom > innerHeight - top;
    Object.assign(popup.style, {
      left: Math.max(8, Math.min(left, innerWidth - popup.offsetWidth - 8)) + "px",
      top: above ? "auto" : top + "px",
      bottom: above ? innerHeight - bottom + "px" : "auto",
      maxHeight: Math.max(80, (above ? bottom : innerHeight - top) - 8) + "px",
    });
    (popup.querySelector("button:not(:disabled)") ?? popup).focus();
  };
  let pageKind = "subformat";
  const libraryIcons = ${JSON.stringify(LIBRARY_ICONS)};
  const openPages = (trigger, kind, names) => async (event) => {
    event.preventDefault();
    if (addingPage) return;
    if (formatsMenu.matches(":popover-open")) { formatsMenu.hidePopover(); if (pageKind === kind) return; }
    pageKind = kind;
    trigger.id ||= "nav-page-" + kind;
    formatsMenu.setAttribute("aria-labelledby", trigger.id);
    formatsMenu.replaceChildren();
    let values;
    try { const available = names(); values = available instanceof Promise ? await available : available; }
    catch (error) { menuError.textContent = error.message; return; }
    if (!menu.matches(":popover-open") || pageKind !== kind) return;
    const added = new Set(kind === "subformat" ? pageSubformats().filter((format) => format.added).map((format) => format.ext) : []);
    for (const name of values) {
      const row = document.createElement("div");
      row.className = "subformat-setting-option";
      row.setAttribute("role", "none");
      const option = document.createElement("button");
      option.type = "button";
      option.tabIndex = -1;
      option.setAttribute("role", "menuitem");
      option.dataset.page = name;
      option.disabled = added.has(name);
      option.textContent = option.disabled ? name + " · " + t("Already added") : name;
      if (kind === "markdown") {
        option.innerHTML = name === "New" ? '${PLUS_ICON}' : '${UPLOAD_ICON}';
        if (name === "Import") option.setAttribute("aria-haspopup", "dialog");
        const label = document.createElement("span");
        label.dataset.i18n = name;
        label.textContent = t(name);
        option.append(label);
      } else if (Object.hasOwn(libraryIcons, name)) option.insertAdjacentHTML("afterbegin", libraryIcons[name]);
      row.append(option);
      formatsMenu.append(row);
    }
    if (!values.length) {
      const empty = document.createElement("p");
      empty.className = "language-empty";
      empty.textContent = t(kind === "subformat" ? "No subformats configured. Add subformats to dooc.yaml." : "No results");
      formatsMenu.append(empty);
    }
    showMenu(formatsMenu, trigger);
  };
  markdownTrigger.addEventListener("click", openPages(markdownTrigger, "markdown", () => ["New", "Import"]));
  const activePageType = () => menu.querySelector('[data-page-type="' + pageKind + '"]');
  formatsMenu.addEventListener("toggle", () => {
    for (const button of menu.querySelectorAll(':scope > [aria-haspopup="menu"]'))
      button.setAttribute("aria-expanded", String(formatsMenu.matches(":popover-open") && button === activePageType()));
  });
  formatTrigger.addEventListener("click", openPages(formatTrigger, "subformat", () => pageSubformats().map((format) => format.ext)));
  libraryTrigger.addEventListener("click", openPages(libraryTrigger, "library", availableLibraries));
  collectionTrigger.addEventListener("click", openPages(collectionTrigger, "format", async () => {
    const response = await localeFetch("/api/formats");
    if (!response.ok) throw new Error(t("Could not load formats"));
    return response.json();
  }));
  formatsMenu.addEventListener("click", async (event) => {
    const option = event.target.closest("button[data-page]");
    if (!option || option.disabled || addingPage) return;
    const target = context();
    const parent = menuTrigger.dataset.parent || undefined;
    const page = option.dataset.page;
    if (pageKind === "markdown") {
      formatsMenu.hidePopover();
      menu.hidePopover();
      if (page === "New") openForm(menuTrigger);
      else {
        menuTrigger.focus();
        document.dispatchEvent(new CustomEvent("docs:import-markdown", { detail: parent }));
      }
      return;
    }
    addingPage = markdownTrigger.disabled = formatTrigger.disabled = libraryTrigger.disabled = collectionTrigger.disabled = true;
    menu.setAttribute("aria-busy", "true");
    menuError.textContent = "";
    setStatus("", false);
    formatsMenu.hidePopover();
    try {
      const result = await post("/api/create", { parent, [pageKind]: page, title: page }, target);
      if (!current(target)) return;
      menu.hidePopover();
      await refresh();
      if (result.path) {
        if (window.__docsNavigate) await window.__docsNavigate(result.path);
        else location.href = globalThis.__doocAppNavigation?.href(result.path) ?? (globalThis.__doocClientBase ?? "") + result.path;
      }
    } catch (error) {
      menuError.textContent = error.message;
      if (!menu.matches(":popover-open")) setStatus(error.message, true);
    } finally {
      addingPage = markdownTrigger.disabled = formatTrigger.disabled = libraryTrigger.disabled = collectionTrigger.disabled = false;
      menu.removeAttribute("aria-busy");
      if (menu.matches(":popover-open")) activePageType()?.focus();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const popup = event.target.closest('[role="menu"]');
    const options = [...popup.querySelectorAll("button:not(:disabled)")].filter((button) => button.closest('[role="menu"]') === popup);
    const index = options.indexOf(document.activeElement);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length;
      options[next]?.focus();
    }
    if (event.key === "ArrowRight" && popup === menu && options[index]?.getAttribute("aria-haspopup") === "menu") {
      event.preventDefault();
      if (!formatsMenu.matches(":popover-open")) options[index].click();
    }
    if (event.key === "Escape" || event.key === "Tab" || (event.key === "ArrowLeft" && popup === formatsMenu)) {
      const dismiss = event.key === "Tab" ? menu : popup;
      dismiss.hidePopover();
      (dismiss === menu ? menuTrigger : activePageType())?.focus();
      if (event.key !== "Tab") event.preventDefault();
    }
  });
  document.addEventListener("click", (event) => {
    const btn = event.target instanceof Element ? event.target.closest("#sidebar .new, #sidebar .nav-create") : null;
    if (!btn) return;
    event.preventDefault();
    if (addingPage) return;
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      if (menuTrigger === btn) return;
    }
    menuTrigger = btn;
    menuError.textContent = "";
    menu.setAttribute("aria-label", t("Page type"));
    showMenu(menu, btn);
  });
})();`
        : ""
}
// code block copy — delegated to document so it keeps working after edit's innerHTML swaps.
document.addEventListener("click", async (event) => {
  const button = event.target instanceof Element ? event.target.closest("button.section-copy") : null;
  if (!button) return;
  const label = (key) => window.__docsTranslate ? window.__docsTranslate(key) : key;
  button.classList.remove("ok", "error");
  try {
    await navigator.clipboard.writeText(globalThis.__doocAppNavigation?.href(button.dataset.sectionUrl) ?? new URL((${clientPath.toString()})(button.dataset.sectionUrl), location.href).href);
    button.classList.add("ok");
    button.title = label("Copied");
  } catch {
    button.classList.add("error");
    button.title = label("Could not copy URL");
  }
  button.setAttribute("aria-label", button.title);
  setTimeout(() => {
    button.classList.remove("ok", "error");
    button.title = label("Copy section URL");
    button.setAttribute("aria-label", button.title);
  }, 1600);
});
document.addEventListener("click", (ev) => {
  const btn = ev.target instanceof Element ? ev.target.closest("button.codecopy") : null;
  if (!btn) return;
  const wrap = btn.closest(".codeblk");
  const code = wrap && wrap.querySelector("pre code");
  if (!code) return;
  navigator.clipboard.writeText(code.textContent || "").catch(() => {});
  btn.classList.add("ok");
  setTimeout(() => btn.classList.remove("ok"), 1200);
});
// Code blocks toggle from their border label.
document.addEventListener("click", (ev) => {
  const head = ev.target instanceof Element ? ev.target.closest(".codeblk-head") : null;
  if (!head || (ev.target instanceof Element && ev.target.closest("button:not(.codefold), a"))) return;
  const wrap = head.closest(".codeblk");
  if (!wrap) return;
  const collapsed = wrap.classList.toggle("collapsed");
  const button = head.querySelector(".codefold");
  if (button) {
    const label = collapsed ? "Expand code" : "Collapse code";
    button.setAttribute("aria-expanded", String(!collapsed));
    button.dataset.i18nTitle = label;
    button.dataset.i18nAriaLabel = label;
    const text = window.__docsTranslate ? window.__docsTranslate(label) : label;
    button.title = text;
    button.setAttribute("aria-label", text);
  }
});
})();
`)}
${selectionSearch ? `<script id="selection-search" type="application/json">${JSON.stringify(selectionSearch).replace(/</g, "\\u003c")}</script>` : ""}
${script(`(${mountSearch.toString()})(${selectionSearch ? 'JSON.parse(document.getElementById("selection-search").textContent)' : JSON.stringify(opts.publish ? searchIndex(site) : []).replace(/</g, "\\u003c")}, ${searchSections.toString()}, ${JSON.stringify(Object.fromEntries(SEARCH_LABELS.map((key) => [key, translate(site.defaultLang, key)]))).replace(/</g, "\\u003c")}, ${Boolean(opts.publish)}, ${workspaceFetch.toString()});`)}
${opts.publish ? `${opts.publish.pages}${script(`${publishRouterScript(opts.publish.first)}${opts.publish.network && !opts.publish.pluginJs ? `\n(${mountBundleNetwork.toString()})();` : ""}`)}${opts.publish.pluginJs ? script(opts.publish.pluginJs) : ""}` : ""}</body></html>`;
    };

    // A `</script` inside an inline <script> would close the script early, so escape it.
    const inlineScript = (js: string): string => js.replace(/<\/(script)/gi, "<\\/$1");

    // Router for the published output — keeps each route's main content in <template data-route>
    // and swaps <main> based on location.hash (`#/<ancestor/.../docId>[#<anchor>]`) (works without a server).
    const publishRouterScript = (first: string): string => `
(() => {
  const FIRST = ${JSON.stringify(first)};
  const main = document.querySelector("main");
  const pages = new Map([...document.querySelectorAll("template[data-route]")].map((t) => [t.dataset.route, t]));
  let navigation = 0;
  let controller;
  const show = async () => {
    const request = ++navigation;
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const [path, rawAnchor] = location.hash.slice(1).split("#");
    let anchor = "";
    try { anchor = decodeURIComponent(rawAnchor || ""); } catch {}
    const p = (path || "").split("?")[0].replace(/^\\/+|\\/+$/g, "");
    const route = pages.has(p) ? p : FIRST;
    const page = pages.get(route);
    if (!page) return;
    if (page.dataset.redirect) {
      const target = page.dataset.redirect;
      location.replace(target.startsWith("/") ? "#" + target : target);
      return;
    }
    (${focusNavTree.toString()})(document.getElementById("nav-groups"), "#/" + route);
    document.title = page.dataset.title;
    const actions = main.querySelector(":scope > .page-actions");
    const loading = page.dataset.src ? (${startNavLoading.toString()})(signal) : undefined;
    if (page.dataset.src) {
      main.setAttribute("aria-busy", "true");
      try {
        if (location.protocol === "file:") throw new Error("Serve split builds over HTTP(S).");
        const response = await fetch(page.dataset.src, { signal });
        if (!response.ok) throw new Error("Page request failed: " + response.status);
        page.innerHTML = await (${readNavigationText.toString()})(response, loading.update, signal);
        delete page.dataset.src;
      } catch (error) {
        loading.finish();
        if (request !== navigation) return;
        const notice = document.createElement("p");
        notice.setAttribute("role", "alert");
        notice.textContent = "Could not load page. " + error.message;
        main.replaceChildren(notice);
        if (actions) main.prepend(actions);
        main.removeAttribute("aria-busy");
        return;
      }
    }
    if (request !== navigation) return;
    document.dispatchEvent(new Event("docs:before-page-shown"));
    main.removeAttribute("aria-busy");
    document.body.dataset.documentPath = "/" + route;
    document.body.dataset.documentManifest = document.querySelector('#sidebar [data-reading-path="' + CSS.escape("/" + route) + '"]')?.dataset.documentManifest ?? "";
    main.innerHTML = page.innerHTML;
    loading?.finish(true);
    if (actions) main.prepend(actions);
    const target = anchor && document.getElementById(anchor);
    if (target) target.scrollIntoView(); else main.scrollTo(0, 0);
    requestAnimationFrame(() => {
      if (request === navigation) document.dispatchEvent(new Event("docs:page-shown"));
    });
  };
  window.addEventListener("hashchange", show);
  show();
})();`;

    // Maps the server's absolute-path links (`/<route>`) and in-body anchors (`#<id>`) to the
    // published output's hash routes.
    const toHashLinks = (html: string, route: string): string =>
        html
            .replace(/(href|data-section-url)="\/(?!\/)/g, '$1="#/')
            .replace(/href="#(?!\/)/g, `href="#/${route}#`);

    /**
     * Publish the Site with hash routes, either inline or through an external asset sink.
     */
    const publishHtml = (
        site: Site,
        graphJs: string,
        title = site.title ?? "dooc",
        codeJs = "",
        mode: "static" | "network" | "live" = "static",
        pluginJs = "",
        subformatJs = "",
        output?: PublishOutput,
    ): string => {
        site = { ...site, ctx: { ...site.ctx } };
        site.ctx.fileView = fileViews(site, false);
        const publishedSite = { ...site, title };
        const pages: {
            route: string;
            title: string;
            main: string;
            redirect?: string;
        }[] = site.entries.map((e) => ({
            route: docPath(site.entries, e.id).slice(1),
            title: docDisplayName(e.frontmatter, e.id),
            main: entryMain(site, e),
            redirect:
                docHref(site.entries, e.id, true) !== docPath(site.entries, e.id)
                    ? docHref(site.entries, e.id, true)
                    : undefined,
        }));
        const first = pages[0]?.route ?? "";
        for (const config of site.subformats ?? []) {
            const route = subformatSchemaPath(config.ext).slice(1);
            const schema = resourcesMain(site, route.slice("_files/".length));
            if (schema) pages.push({ route, ...schema });
        }
        if (site.ctx.terms.length > 0) {
            const terms = resourcesMain(site, "terms");
            if (terms) pages.push({ route: "_files/terms", ...terms });
        }
        const figureRefs = new Set(site.entries.flatMap((entry) => entry.figureRefs ?? []));
        for (const name of figureRefs) {
            const fig = site.ctx.figures.get(name);
            if (!fig) continue;
            const route = `_files/file/${encodeURIComponent(fig.file)}`;
            pages.push({ route, ...figurePage(site, fig) });
        }
        // Linked files get their previewer page too.
        // shortcut: file names containing HTML-escaped characters (& < > " ') get no page, decode entities if needed
        const routes = new Set(pages.map((p) => p.route));
        const addFileRoute = (route: string): void => {
            if (routes.has(route)) return;
            routes.add(route);
            const linked = linkedFilePage(
                site,
                decodeURIComponent(route.slice("_files/file/".length)),
            );
            if (linked) pages.push({ route, ...linked });
        };
        if (!/^https?:\/\//i.test(site.sourceBase ?? "")) {
            const addRecords = (collection: Entry["subformat"]): void => {
                if (!collection || collection.resource) return;
                for (const record of collection.records)
                    addFileRoute(`_files/file/${encodeURIComponent(record.file)}`);
            };
            for (const entry of site.entries) {
                addRecords(entry.subformat);
                for (const block of walkBlocks(entry.blocks))
                    if (block.type === "code") addRecords(block.subformat);
            }
        }
        for (const page of pages)
            for (const [, encoded] of page.main.matchAll(/href="\/(_files\/file\/[^"#&]+)/g))
                if (encoded) addFileRoute(encoded);
        const scalar = pages.some((p) => p.main.includes(OPENAPI_BUTTON))
            ? publicationScalar()
            : undefined;
        let downloadData: string | undefined;
        if (site.download === "easy") {
            const tree = downloadTree(site);
            const content = selectionContent(
                site,
                tree.map((item) => item.id),
            );
            if (scalar) content.openApi = openApiScript({ js: scalar });
            const assetIndex = (entries: Record<string, unknown>) =>
                Object.fromEntries(
                    Object.entries(entries).map(([name, value]) => [
                        name,
                        output?.asset(JSON.stringify(value), "json"),
                    ]),
                );
            const data = output
                ? {
                      ...content,
                      readerShell: undefined,
                      readerShellSrc:
                          content.readerShell &&
                          output.asset(JSON.stringify(content.readerShell), "json"),
                      parts: assetIndex(content.parts),
                      files: assetIndex(content.files),
                  }
                : content;
            const json = JSON.stringify(data).replace(/</g, "\\u003c");
            const source = output?.asset(json, "json");
            const labels = Object.fromEntries(
                [
                    "Download document",
                    "Move download card",
                    "Resize download card",
                    "Select all",
                    "Cancel",
                    "Loading…",
                    "Download failed. Retry.",
                ].map((key) => [key, translate(site.contentLanguage ?? site.defaultLang, key)]),
            );
            downloadData = `<script id="document-download-tree" type="application/json" data-labels="${escapeHtml(JSON.stringify(labels))}">${JSON.stringify(tree).replace(/</g, "\\u003c")}</script><script id="document-download-content" type="application/json"${source ? ` data-src="${escapeHtml(source)}"` : ""}>${source ? "" : json}</script>`;
        }
        const templates = pages
            .map((p) => {
                const content = toHashLinks(p.main, p.route);
                const source = output?.asset(content, "html");
                const route = escapeHtml(p.route);
                return `<template data-route="${route}" data-title="${escapeHtml(pageTitle("preview", p.title, publishedSite))}"${p.redirect ? ` data-redirect="${escapeHtml(p.redirect)}"` : ""}${source ? ` data-src="${escapeHtml(source)}"` : ""}>${source ? "" : content}</template>`;
            })
            .join("");
        return toHashLinks(
            page("preview", publishedSite, {
                title,
                main:
                    output && pages[0]
                        ? `<noscript><iframe sandbox title="${escapeHtml(pages[0].title)}" style="width:100%;height:90vh;border:0" src="${escapeHtml(output.asset(`<!DOCTYPE html><meta charset="utf-8"><base href="../">${toHashLinks(pages[0].main, pages[0].route)}`, "html"))}"></iframe></noscript>`
                        : `<noscript>${pages[0]?.main ?? ""}</noscript>`,
                publish: {
                    graphJs,
                    codeJs,
                    openApiJs: scalar
                        ? openApiScript(
                              output ? { url: output.asset(scalar, "js") } : { js: scalar },
                          )
                        : undefined,
                    pages: templates,
                    downloadData,
                    first,
                    network: mode !== "static",
                    pluginJs: mode === "live" ? pluginJs : undefined,
                    subformatJs,
                    output,
                },
            }),
            first,
        );
    };

    const entryMain = (site: Site, e: Entry): string => {
        const html = entryBody(site, e);
        return site.ctx.downloads && !html.includes('class="doc-title"')
            ? html.replace(
                  /<article[^>]*>/,
                  (open) => `${open}<header class="doc-title">${pageDownloadButton(e.id)}</header>`,
              )
            : html;
    };

    const entryBody = (site: Site, e: Entry): string => {
        if (e.url && /^https?:\/\//i.test(e.url)) {
            const title = docDisplayName(e.frontmatter, e.id);
            return `<article><section class="document-web" data-web-url="${escapeHtml(e.url)}" data-title="${escapeHtml(title)}"><div class="document-web-notice"><p data-web-status role="status" data-i18n="Loading website…">Loading website…</p><a href="${escapeHtml(e.url)}" data-web-open data-i18n="Open externally" hidden>Open externally</a></div></section></article>`;
        }
        if (e.url && pageUrlKind(e.url) === "file")
            return (
                linkedFilePage(site, e.url)?.main ??
                `<article><p role="alert">File not found: ${escapeHtml(e.url)}</p></article>`
            );
        const html = renderEntryHtml(site, e).html;
        const kids = childrenOf(site.entries, e.id);
        if (
            e.subformat ||
            e.library ||
            e.format ||
            (e.url && libraryReference(e.url)) ||
            e.blocks.length ||
            (e.root && isContentPage(e)) ||
            (!e.root && !kids.length)
        ) {
            return html;
        }
        return html.replace(/<\/article>\s*$/, () => `${contentsTree(site, e, true)}</article>`);
    };

    function contentsTree(site: Site, parent: Entry, recursive: boolean): string {
        const children = new Map<string | undefined, Entry[]>();
        for (const entry of site.entries) {
            const group = children.get(entry.parent) ?? [];
            group.push(entry);
            children.set(entry.parent, group);
        }
        const items = (id: string): string =>
            (children.get(id) ?? [])
                .map((entry) => {
                    const nested =
                        recursive && children.has(entry.id) ? `<ul>${items(entry.id)}</ul>` : "";
                    return `<li data-toc-page="${escapeHtml(entry.id)}"><a href="/${escapeHtml(entry.id)}">${entryIcon(entry, "doc-icon")}<span class="document-card-label">${escapeHtml(docDisplayName(entry.frontmatter, entry.id))}</span></a>${nested}</li>`;
                })
                .join("");
        return children.has(parent.id)
            ? docLinks(site, `<ul class="idx" data-library="toc">${items(parent.id)}</ul>`)
            : '<p data-library="toc" data-i18n="No child pages">No child pages</p>';
    }

    function contentsLibrary(site: Site, file: string, recursive: boolean, title?: string): string {
        const entry =
            file === manifestFile(site.root ?? root)
                ? site.entries.find((page) => page.root)
                : site.entries.find(
                      (page) =>
                          (page.included && page.origin === file) ||
                          (isContentPage(page) && page.sourceFile === file),
                  );
        const listing = entry
            ? contentsTree(site, entry, recursive)
            : `<p role="alert">Table of contents source is not in this document: ${escapeHtml(file)}</p>`;
        return title ? `<section><h2>${escapeHtml(title)}</h2>${listing}</section>` : listing;
    }

    const languageFieldHtml = (
        defaultLang: string,
        language = contentLanguageCode(defaultLang),
        translatedLanguages: readonly string[] = [contentLanguageCode(defaultLang)],
        declaredLanguages?: readonly string[],
    ): string => {
        const existing = new Set(translatedLanguages);
        // The complete ISO list is thousands of entries. The page only carries the languages
        // of this document; the picker reads the rest from `/api/languages` when it opens.
        const options = [...contentLanguages]
            .filter(({ code }) =>
                declaredLanguages
                    ? declaredLanguages.includes(code)
                    : existing.has(code) || code === language,
            )
            .sort((a, b) => Number(existing.has(b.code)) - Number(existing.has(a.code)))
            .map(
                ({ code, name }) =>
                    `<option value="${code}" data-name="${escapeHtml(name)}" data-added="${existing.has(code)}"${code === language ? " selected" : ""}>${escapeHtml(name)} (${code})</option>`,
            )
            .join("");
        return `<select id="fm-lang" hidden${declaredLanguages ? "" : " data-catalog"} data-source="${contentLanguageCode(defaultLang)}" aria-label="Change language" data-i18n-aria-label="Change language">${options}</select>`;
    };

    // The same thing is passed for the initial render (editorAside) and doc switch (`/api/page`)
    // (= the client only has to handle one boot shape, initially and after a switch).
    const editorBoot = (entry: Entry, site: Site): EditorBoot => {
        // Keep file candidates available before their previews or definitions are loaded.
        const directory = manifestDirectory(entry.origin);
        const figures = [
            ...new Set([
                ...[...site.ctx.figures.values()].map((f) => f.file),
                ...(site.filePaths ?? []).filter(isFigureFile),
            ]),
        ]
            .filter((file) => file.startsWith(directory))
            .map((file) => file.slice(directory.length));
        const terms = [...site.ctx.terms];
        for (const file of site.filePaths ?? [])
            if (isTermFile(file) && !terms.some((term) => term.id === file))
                terms.push({
                    id: file,
                    name: textfileName(file).replace(/\.termth$/i, ""),
                    definition: "",
                });
        const docs = site.entries
            .filter(isContentPage)
            .map((e) => ({
                ref: e.sourceFile ?? CONTENT_PREFIX + e.file,
                title: docDisplayName(e.frontmatter, e.id),
            }))
            .filter(({ ref }) => ref.startsWith(directory))
            .map((doc) => ({ ...doc, ref: doc.ref.slice(directory.length) }));
        return {
            ...(historicalReadOnly || (entry.origin && isRemoteSourceFile(entry.origin))
                ? { readOnly: true }
                : {}),
            gitBase: entryGitBase(entry, site),
            ...(site.title === undefined ? {} : { siteTitle: site.title }),
            ...(site.icon === undefined ? {} : { siteIcon: svgDataUri(site.icon) }),
            rootJump: docHref(site.entries, site.entries.find((entry) => entry.root)?.id ?? ""),
            ...(site.workspace
                ? {
                      workspaceLabel:
                          site.workspace.protocol === "git"
                              ? site.workspace.branch
                              : site.workspace.folder,
                  }
                : {}),
            ...(entry.frontmatter?.lang ? { docLanguage: entry.frontmatter.lang } : {}),
            ...(entry.translatedLanguages
                ? { translatedLanguages: entry.translatedLanguages }
                : {}),
            ...(site.contentLanguage
                ? {
                      contentLanguage: site.contentLanguage,
                      sourceLanguage: contentLanguageCode(site.defaultLang),
                  }
                : {}),
            file: entry.file,
            sourceFile: entry.sourceFile,
            origin: entry.origin,
            docId: entry.id,
            title: entry.frontmatter?.title ?? "",
            path: docPath(site.entries, entry.id),
            body: entry.body,
            figures,
            codeLanguages: site.codeLanguages ?? CODE_LANGS,
            docs,
            terms,
            blockLines: entry.blockLines,
            baseRaw: entry.raw,
            icon: entry.icon ? svgDataUri(entry.icon) : null,
            defaultLang: site.defaultLang,
            spellcheckLang:
                resolveLanguage(entry.lang, site.languages).spellcheckLang ?? entry.lang,
            ...editorChecks(entry, site),
            previews: site.previews,
        };
    };

    // The editor header acts on the active pane.
    const editorPanel = (entry?: Entry): string => {
        const disabled = entry ? "" : " disabled";
        return `<aside id="panel"><div id="resize" class="panel-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="panel" aria-label="Resize editor" data-i18n-aria-label="Resize editor" title="Resize editor" data-i18n-title="Resize editor"></div>
<div id="phead"><div id="editor-header-context">
<button id="editor-open-workspace" class="pbtn" type="button"${disabled} aria-label="Open project" data-i18n-aria-label="Open project" title="Open project" data-i18n-title="Open project">${icon('<path d="m10 2 8 4-8 4-8-4zM2 10l8 4 8-4M2 14l8 4 8-4"/>')}</button>
${entry ? '<span id="status"></span>' : '<span id="client-loading" role="status" aria-live="polite"></span><button id="retry-document" type="button" hidden>Retry</button>'}
</div><div id="editor-header-workspace"></div><div id="editor-header-actions">
<button id="save" class="pbtn" hidden${entry ? ' data-state="saved"' : disabled} type="button" title="Save (Ctrl+S)" data-i18n-title="Save (Ctrl+S)" aria-label="Save" data-i18n-aria-label="Save">${icon('<path d="M3 3h11l3 3v11H3z"/><path d="M6 3v5h7V3M6 17v-6h8v6"/>')}</button>
<button id="editor-llm" class="pbtn" type="button" hidden${disabled} aria-controls="llm-chat" aria-label="Open chat" data-i18n-aria-label="Open chat" title="Open chat" data-i18n-title="Open chat">${LLM_ICON}</button>
<div id="gear"><button class="pbtn" type="button" aria-expanded="false" aria-controls="gearmenu" aria-label="View settings" data-i18n-aria-label="View settings" title="View settings" data-i18n-title="View settings">${GEAR_ICON}</button><div id="gearmenu">
<div id="compact-editor-tools"></div>
<button id="split-preview" class="pbtn" type="button"${disabled} aria-pressed="false" aria-label="Split view" data-i18n-aria-label="Split view" title="Split view" data-i18n-title="Split view">${icon('<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M10 3v14"/>')}<span data-i18n="Split view">Split view</span></button>
<div class="editor-setting"><span class="editor-setting-icon" data-setting-theme-icon aria-hidden="true"></span><div class="subformat-control"><span class="subformat-control-label" data-i18n="Editor theme">Editor theme</span><button class="setting-picker" type="button" data-theme-picker="editor" aria-label="Editor theme"><span data-picker-value></span>${SELECT_ICON}</button></div></div>
<div class="editor-setting"><span class="editor-setting-icon" aria-hidden="true">${FONT_ICON}</span><div class="subformat-control"><span class="subformat-control-label" data-i18n="Editor font">Editor font</span>${fontButton("editor")}</div></div>
<div id="editor-layout-setting" class="editor-setting"><span class="editor-setting-icon" aria-hidden="true">${editorLayoutIcon}</span><div class="subformat-control"><span class="subformat-control-label" data-i18n="Editor layout">Editor layout</span><select id="editor-layout" class="setting-picker" aria-label="Editor layout" data-i18n-aria-label="Editor layout"><option value="split" data-i18n="Split layout">Split layout</option><option value="pages" data-i18n="Separate pages">Separate pages</option></select></div></div>
<div id="language-setting" class="editor-setting">${GLOBE_ICON}<div class="subformat-control"><span class="subformat-control-label" data-i18n="Language">Editor language</span><select id="ui-language" aria-label="Editor language" data-i18n-aria-label="Language"><option value="eng">English</option><option value="jpn">日本語</option><option value="zho">中文</option></select></div></div>
${
    entry
        ? `<label><input type="checkbox" id="opt-autovalidate"><span data-i18n="Auto validate">Auto validate</span></label>
<label><input type="checkbox" id="opt-autosave"><span data-i18n="Auto save">Auto save</span></label>
<label><input type="checkbox" id="opt-corr"><span data-i18n="Source mapping">Source mapping</span></label>
<label><input type="checkbox" id="opt-llm"><span data-i18n="LLM features">LLM features</span></label>
<label><input type="checkbox" id="opt-git-diff"><span data-i18n="Show Git changes">Show Git changes</span></label>
<label><input type="checkbox" id="opt-git-labels"><span data-i18n="Git buttons as text">Git buttons as text</span></label>
<label><input type="checkbox" id="opt-line-wrap" checked><span data-i18n="Wrap lines">Wrap lines</span></label>
<label><input type="checkbox" id="opt-page-jump" checked><span data-i18n="Space + arrow page jump">space+arrow page jump</span></label>
<button id="editor-presence" class="pbtn" type="button" aria-haspopup="dialog" data-i18n="Editor presence">Editor presence</button>`
        : ""
}
</div></div>
<div id="editor-page-actions">${readEditSwitch}</div></div></div>

${entry ? '<div id="editor-presence-status" role="status" hidden></div>' : ""}
<div id="cm"></div>
</aside>`;
    };

    const editorAside = (entry: Entry, site: Site): { aside: string; boot: EditorBoot } => ({
        aside: editorPanel(entry),
        boot: editorBoot(entry, site),
    });

    /**
     * Response for `GET /api/page?route=/<ancestor/.../docId>` (status + body). mode === "edit" only.
     * The diff for doing edit's doc switch via client-side navigation (= keep scroll position /
     * search term / open state without rebuilding the sidebar DOM); it returns only what the client
     * replaces: main html + the panel's variable parts (file name / front-matter fields) + the new
     * doc's boot.
     * File views replace the central workspace while retaining the current editor.
     */
    const pageDataResponse = (site: Site, path: unknown): { status: number; body: unknown } => {
        if (typeof path !== "string" || !path.startsWith("/")) {
            return { status: 400, body: { error: "route must be /<docId>" } };
        }
        if (isToolPath(path)) {
            try {
                const resource = resourcesMain(
                    site,
                    path.startsWith("/_library") || /^\/_format(?:[/?]|$)/.test(path)
                        ? path.slice(1)
                        : [
                                "/_manifest",
                                "/_git",
                                "/_extensions",
                                "/_llm",
                                "/_subformats",
                                "/_format",
                            ].includes(path)
                          ? path.slice(1)
                          : path.slice("/_files".length).replace(/^\/|\/$/g, ""),
                );
                return resource
                    ? {
                          status: 200,
                          body: {
                              resource: true,
                              path,
                              title: pageTitle("edit", resource.title, site),
                              html: docLinks(site, resource.main),
                              sourceFile: resource.sourceFile,
                          },
                      }
                    : { status: 404, body: { error: `${path} is not a file route` } };
            } catch {
                return { status: 400, body: { error: "Invalid file route" } };
            }
        }
        const id = resolveDocPath(site.entries, path);
        const doc = site.entries.find((e) => e.id === id);
        if (!doc) {
            return { status: 404, body: { error: `${path} is not a doc route` } };
        }
        const html = entryMain(site, doc);
        const href = docHref(site.entries, doc.id, true);
        if (href !== docPath(site.entries, doc.id))
            return { status: 200, body: { redirect: href } };
        if (!isContentPage(doc))
            return {
                status: 200,
                body: {
                    resource: true,
                    versionManifest: doc.origin ?? "",
                    path,
                    title: pageTitle("edit", docDisplayName(doc.frontmatter, doc.id), site),
                    html,
                },
            };
        const errors = [...site.errors, ...doc.errors];
        const boot = editorBoot(doc, site);
        return {
            status: 200,
            body: {
                title: pageTitle("edit", docDisplayName(doc.frontmatter, doc.id), site),
                file: doc.file,
                html,
                errors,
                toc: doc.toc,
                boot,
                filePreviews: boot.filePreviews,
            },
        };
    };

    const readJson = async (
        req: IncomingMessage,
        limit?: number,
    ): Promise<Record<string, unknown> | undefined> => {
        try {
            const v: unknown = JSON.parse(await readBody(req, limit));
            return typeof v === "object" && v != null ? (v as Record<string, unknown>) : undefined;
        } catch {
            return undefined;
        }
    };

    const notFound = (res: ServerResponse, path: string): void => {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end(`not found: ${path}`);
    };

    const sendJson = (res: ServerResponse, code: number, body: unknown): void => {
        const json = JSON.stringify(body);
        res.writeHead(code, {
            "content-type": "application/json; charset=utf-8",
            "content-length": String(Buffer.byteLength(json)),
        });
        res.end(json);
    };

    const sendOp = (res: ServerResponse, r: OpResult<object>): void => {
        if (isOpError(r)) {
            const { status, ...body } = r;
            sendJson(res, status, body);
        } else {
            sendJson(res, 200, { ok: true, ...r });
        }
    };

    const languageLinks = (html: string, locale: string): string =>
        html.replace(
            /href="(\/(?!\/)[^"#?]*)(#[^"]*)?"/g,
            (_match, path, hash = "") => `href="${path}?lang=${encodeURIComponent(locale)}${hash}"`,
        );

    const sendPage = (res: ServerResponse, mode: ServeMode, site: Site, opts: PageOpts): void => {
        let html = docLinks(site, page(mode, site, opts));
        if (site.contentLanguage) html = languageLinks(html, site.contentLanguage);
        res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "content-length": String(Buffer.byteLength(html)),
        });
        res.end(html);
    };

    const readBody = (req: IncomingMessage, limit = 5_000_000): Promise<string> =>
        "body" in req
            ? Promise.resolve(String(req.body))
            : new Promise((resolve, reject) => {
                  let data = "";
                  req.setEncoding("utf8");
                  req.on("data", (chunk: string) => {
                      data += chunk;
                      if (data.length > limit) {
                          reject(new Error("body too large"));
                          req.destroy();
                      }
                  });
                  req.on("end", () => resolve(data));
                  req.on("error", reject);
              });

    // Preview refresh (/api/render) and save (/api/save) — they differ only in the disk write and
    // share the response shape (the client can update the left pane straight from a save response).
    const handleDraft = async (
        req: IncomingMessage,
        res: ServerResponse,
        save: boolean,
        locale: string,
    ): Promise<void> => {
        let parsedBody: unknown;
        try {
            parsedBody = JSON.parse(await readBody(req));
        } catch {
            sendJson(res, 400, { error: "invalid JSON body" });
            return;
        }
        // A preview only reads, so its Git ignore checks are shared; a save writes in between.
        if (save) respondDraft(res, parsedBody, save, locale);
        else withIgnoredFilesCache(() => respondDraft(res, parsedBody, save, locale));
    };

    const respondDraft = (
        res: ServerResponse,
        parsedBody: unknown,
        save: boolean,
        locale: string,
    ): void => {
        const { file, frontmatter, body, baseRaw, baseTitle, textfiles } = (parsedBody ?? {}) as {
            file?: unknown;
            frontmatter?: unknown;
            body?: unknown;
            baseRaw?: unknown;
            baseTitle?: unknown;
            textfiles?: unknown;
        };
        if (baseTitle !== undefined && typeof baseTitle !== "string") {
            sendJson(res, 400, { error: "baseTitle must be a string" });
            return;
        }
        let fileDrafts: ReadonlyMap<string, string>;
        try {
            fileDrafts = previewTextfiles(root, textfiles);
        } catch (error) {
            sendJson(res, 400, { error: String(error) });
            return;
        }
        const target = resolveContentFile(file);
        if (!target) {
            sendJson(res, 400, { error: "file must be <id>.md" });
            return;
        }
        if (save && !existsSync(target.abs)) {
            sendJson(res, 404, { error: `${target.name} not found (use + in the nav to create)` });
            return;
        }
        const text = typeof body === "string" ? body : "";
        const raw = assembleDoc(text);
        let savedFile = target.file;
        if (save) {
            // Check the current language and title against disk before applying the draft.
            const disk = loadSite(locale, { id: target.id });
            const current = disk.entries.find((entry) => entry.id === target.id);
            const currentRaw = current?.raw ?? readFileSync(target.abs, "utf8");
            const currentTitle = current?.frontmatter?.title ?? "";
            const fm = sanitizeFrontmatter(frontmatter);
            const rename = baseTitle !== undefined && fm.title && fm.title !== currentTitle;
            if (
                isExternallyModified(baseRaw, currentRaw) ||
                (rename && baseTitle !== currentTitle)
            ) {
                const doc = renderDocFile(disk, target.name, currentRaw);
                sendJson(res, 200, { ...doc, saved: false, conflict: true });
                return;
            }
            // Only an explicit rename may update the manifest, even before HMR arrives.
            if (rename) {
                const result = ops.setTitle(target.id, fm.title);
                if (isOpError(result)) {
                    sendOp(res, result);
                    return;
                }
            }
            if (locale === contentLanguageCode(disk.defaultLang)) writeFileSync(target.abs, raw);
            else {
                const file = translationFile(target.file, locale, current?.origin);
                savedFile = file;
                const base = existsSync(textfilePath(root, file)) ? currentRaw : null;
                if (!writeTextfile(root, file, raw, base)) {
                    sendJson(res, 409, { error: "Translation changed. Reload before saving." });
                    return;
                }
            }
        }
        const site = loadSite(locale, { id: target.id, raw, textfiles: fileDrafts });
        const entry =
            site.entries.find((item) => item.id === target.id) ??
            draftEntry(site, target.name, raw, fileDrafts);
        sendJson(res, 200, {
            ...renderDraft(site, entry),
            saved: save,
            savedFile: save ? savedFile : undefined,
            conflict: false,
            raw,
        });
    };

    // Prose lint (/api/lint) = the `lint` of the doc language's adapter (language socket); languages
    // without one return no findings. Lints the body string (same coordinate system as the CM doc)
    // and returns findings with offsets — spellchecking is left to the browser (client side).
    const handleLint = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        let parsedBody: unknown;
        try {
            parsedBody = JSON.parse(await readBody(req));
        } catch {
            sendJson(res, 400, { error: "invalid JSON body" });
            return;
        }
        const { body, lang } = (parsedBody ?? {}) as { body?: unknown; lang?: unknown };
        const tag =
            typeof lang === "string" && isLangTag(lang)
                ? lang
                : (readManifest(root).defaultLang ?? DEFAULT_LANG);
        const { lint } = resolveLanguage(tag, siteLanguages.languages);
        const findings = lint ? await lint(typeof body === "string" ? body : "") : [];
        sendJson(res, 200, { findings });
    };

    // Create a new doc; the sidebar refresh keeps the current document open.
    const handleCreate = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        const name = typeof body?.name === "string" ? body.name.trim() : "";
        const title = typeof body?.title === "string" ? body.title.trim() : "";
        const parent =
            typeof body?.parent === "string" && body.parent !== "" ? body.parent : undefined;
        if (body?.position !== undefined) {
            const { path, position, anchor } = body;
            if (
                typeof path !== "string" ||
                (anchor !== undefined && typeof anchor !== "string") ||
                (position !== "before" && position !== "after" && position !== "into")
            ) {
                sendJson(res, 400, { error: "Invalid page drop destination" });
                return;
            }
            sendOp(res, ops.dropFile(path, title, anchor, position));
            return;
        }
        const result =
            typeof body?.format === "string"
                ? ops.addFormat(body.format, title, parent)
                : typeof body?.library === "string"
                  ? ops.addLibrary(body.library, title, parent)
                  : typeof body?.subformat === "string"
                    ? ops.addSubformat(body.subformat, title, parent)
                    : typeof body?.path === "string"
                      ? ops.addFile(
                            body.path,
                            title,
                            parent,
                            body.reference === true ? "reference" : "path",
                        )
                      : ops.addFile(name, title, parent);
        sendOp(
            res,
            isOpError(result)
                ? result
                : { ...result, path: docPath(loadSite().entries, result.id) },
        );
    };

    // Compatibility endpoint for clients that upload figure bytes.
    const handleFigure = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        if (typeof body?.name !== "string" || typeof body?.data !== "string") {
            sendJson(res, 400, { error: "specify an svg / png / webp / jpeg / html file" });
            return;
        }
        const result = ops.addFigure(body.name, Buffer.from(body.data, "base64"));
        sendOp(
            res,
            isOpError(result)
                ? result
                : { ...result, path: result.path ?? `figures/${result.file}` },
        );
    };

    const handleIcon = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        const manifest = readManifest(root);
        if (manifest.errors.length) {
            sendJson(res, 409, { error: manifest.errors.join("\n") });
            return;
        }
        const requestedId = typeof body?.file === "string" ? docIdOfFile(body.file) : undefined;
        const page = flattenTree(manifest.tree).find(
            (node) => node.id === requestedId && !isContentPage(node),
        );
        const target = page ? undefined : resolveContentFile(body?.file);
        const id = page?.id ?? (target && existsSync(target.abs) ? target.id : undefined);
        if (!id) {
            sendJson(res, 404, { error: "target doc not found" });
            return;
        }
        const previous = docIconFile(id, manifest.files);
        if (
            flattenTree(manifest.tree).some(
                (node) => node.id === id && node.origin && isRemoteSourceFile(node.origin),
            )
        ) {
            sendJson(res, 403, { error: "Remote document sources are read-only" });
            return;
        }
        if (body?.path !== undefined) {
            try {
                const svg = projectIcon(root, body.path);
                manifest.files ??= parseFileLayout({});
                manifest.files.icons ??= {};
                manifest.files.icons[id] = body.path as string;
                writeManifest(root, manifest.tree, manifest);
                sendJson(res, 200, { ok: true, icon: svgDataUri(svg) });
            } catch (error) {
                sendJson(res, 400, {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            return;
        }
        let file =
            manifest.format === undefined &&
            manifest.files?.defaultLayout !== false &&
            !Object.hasOwn(manifest.files?.icons ?? {}, id) &&
            !existsSync(textfilePath(root, previous))
                ? defaultFilePath(`${id}-icon.svg`)
                : previous;
        if (body?.data != null && manifest.subformats?.some((format) => format.icon === previous)) {
            file = defaultFilePath(`${id}-icon.svg`);
            for (let index = 2; existsSync(textfilePath(root, file)); index++)
                file = defaultFilePath(`${id}-icon-${index}.svg`);
        }
        const path = textfilePath(root, file);
        if (body?.data == null) {
            const owned = ownsDocIcon(id, manifest);
            const fallback = docIconFile(
                id,
                manifest.files && { ...manifest.files, icons: undefined },
            );
            if (!owned && existsSync(textfilePath(root, fallback))) {
                sendJson(res, 409, {
                    error: `Remove or relocate the default icon file before clearing this reference: ${fallback}`,
                });
                return;
            }
            if (owned && existsSync(path)) {
                unlinkSync(path);
            }
            if (manifest.files?.icons && Object.hasOwn(manifest.files.icons, id)) {
                delete manifest.files.icons[id];
                writeManifest(root, manifest.tree, manifest);
            }
            sendJson(res, 200, { ok: true, icon: null });
            return;
        }
        const svg =
            typeof body.data === "string"
                ? squareSvg(Buffer.from(body.data, "base64").toString("utf8"))
                : undefined;
        if (!svg) {
            sendJson(res, 400, { error: "specify an svg (viewBox or width / height required)" });
            return;
        }
        if (file !== previous && existsSync(path)) {
            sendJson(res, 409, { error: "File already exists" });
            return;
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, svg);
        if (file !== previous) {
            manifest.files ??= parseFileLayout({});
            manifest.files.icons ??= {};
            manifest.files.icons[id] = file;
            writeManifest(root, manifest.tree, manifest);
        }
        sendJson(res, 200, { ok: true, icon: svgDataUri(svg) });
    };

    // Sidebar DnD move (reorder + reparent). Rewrites only dooc.yaml (file / id unchanged).
    const handleMove = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        const { id, parent, index } = body ?? {};
        if (
            typeof id !== "string" ||
            (parent !== undefined && typeof parent !== "string") ||
            typeof index !== "number"
        ) {
            sendJson(res, 400, { error: "id / parent? / index required" });
            return;
        }
        sendOp(res, ops.move(id, parent, index));
    };

    // Rename the source file, update its references, and preserve the document's URL.
    const handleRename = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        const target = resolveContentFile(body?.file);
        if (!target) {
            sendJson(res, 404, { error: "target doc not found" });
            return;
        }
        try {
            const snapshot = filesSnapshot(root);
            const file = sourceDocFile(target.id, snapshot.layout);
            if (body?.sourceFile !== file)
                throw new Error("Files changed. Reload before retrying.");
            updateFiles(root, {
                action: "rename",
                file,
                name: typeof body?.name === "string" ? body.name.trim() : "",
                revision: snapshot.revision,
            });
            const next = file.slice(0, file.lastIndexOf("/") + 1) + String(body?.name).trim();
            const manifest = readManifest(root);
            const entries = flattenTree(manifest.tree);
            const renamed = entries.find(
                (entry) => isContentPage(entry) && sourceDocFile(entry.id, manifest.files) === next,
            );
            if (!renamed) throw new Error("Renamed page not found");
            sendOp(res, { id: renamed.id, path: docPath(entries, renamed.id), sourceFile: next });
        } catch (error) {
            sendJson(res, 409, { error: error instanceof Error ? error.message : String(error) });
        }
    };

    const handleDelete = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const body = await readJson(req);
        if (typeof body?.id === "string") {
            if (
                body.preview === true &&
                body.selected === undefined &&
                body.children === undefined
            ) {
                sendOp(res, previewSidebarRemoval(root, body.id));
                return;
            }
            if (
                (body.selected === undefined
                    ? body.children !== "remove" && body.children !== "promote"
                    : !Array.isArray(body.selected) ||
                      !body.selected.every((id) => typeof id === "string")) ||
                (body.files !== "keep" &&
                    body.files !== "delete" &&
                    (!Array.isArray(body.files) ||
                        !body.files.every((path) => typeof path === "string"))) ||
                (body.confirmation !== undefined && typeof body.confirmation !== "string") ||
                (body.preview !== undefined && typeof body.preview !== "boolean") ||
                typeof body.revision !== "string"
            ) {
                sendJson(res, 400, { error: "Review the sidebar and choose what to remove" });
                return;
            }
            const options: RemovalOptions = {
                children:
                    body.children === "remove" || body.children === "promote"
                        ? body.children
                        : undefined,
                selected: body.selected as string[] | undefined,
                files: body.files,
                revision: body.revision,
                confirmation: body.confirmation,
                force: body.force === true,
            };
            try {
                const changed =
                    options.files === "delete" ||
                    (Array.isArray(options.files) && options.files.length)
                        ? await host.changedTrackedFiles(root)
                        : new Set<string>();
                const operation = body.preview === true ? reviewSidebarRemoval : removeSidebarEntry;
                sendOp(res, operation(root, body.id, options, changed));
            } catch {
                sendJson(res, 409, {
                    error: "Could not check Git changes. Review the deletion again.",
                });
            }
            return;
        }
        if (body?.preview !== undefined || body?.confirmation !== undefined) {
            sendJson(res, 400, { error: "Use the sidebar entry ID to review or confirm deletion" });
            return;
        }
        const target = resolveContentFile(body?.file);
        if (!target) {
            sendJson(res, 404, { error: "target doc not found" });
            return;
        }
        sendOp(
            res,
            removeSidebarEntry(root, target.id, { files: "delete", force: body?.force === true }),
        );
    };
    const handle = async (
        mode: ServeMode,
        req: IncomingMessage,
        res: ServerResponse,
    ): Promise<void> => {
        const requestUrl = new URL(req.url ?? "/", "http://localhost");
        const startup = requestUrl.searchParams.get("startup");
        const layout = requestUrl.pathname === "/api/reading-layout";
        const navigation = requestUrl.pathname === "/api/nav";
        if (!navigation && !(layout && startup === "layout")) await host.prepareSources?.(root);
        const previewManifest = navigation || layout ? readManifest(root) : undefined;
        const requestedLanguage =
            req.headers["x-docs-language"] ??
            requestUrl.searchParams.get("lang") ??
            contentLanguageCode(
                (previewManifest ?? readManifest(root)).defaultLang ?? DEFAULT_LANG,
            );
        if (typeof requestedLanguage !== "string" || !isContentLanguage(requestedLanguage)) {
            sendJson(res, 400, { error: "Expected an ISO 639-3 language code" });
            return;
        }
        const locale = requestedLanguage;
        const path = decodeURIComponent(requestUrl.pathname);

        if (mode === "edit" && req.method === "GET" && path === "/api/llm-skills") {
            try {
                const skills = readProjectSkills(root);
                const name = requestUrl.searchParams.get("name");
                if (name === null)
                    sendJson(res, 200, {
                        skills: skills.map(({ frontmatter }) => ({
                            name: frontmatter.name,
                            description: frontmatter.description,
                        })),
                    });
                else {
                    const skill = skills.find(({ frontmatter }) => frontmatter.name === name);
                    if (!skill)
                        sendJson(res, 404, {
                            error: "Unknown project skill. Configure it in system.skills first.",
                        });
                    else
                        sendJson(res, 200, {
                            content: skill.files.get("SKILL.md")?.toString("utf8"),
                        });
                }
            } catch (error) {
                sendJson(res, 400, {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            return;
        }

        if (req.method === "GET" && path === "/api/viewer-file") {
            const file = requestUrl.searchParams.get("file") ?? "";
            const bytes = readProjectFile(file);
            if (!bytes) return notFound(res, file);
            res.writeHead(200, {
                "content-type": "application/octet-stream",
                "cache-control": "no-store",
                "x-content-type-options": "nosniff",
                "content-disposition": "attachment",
            });
            res.end(bytes);
            return;
        }
        if (
            mode === "edit" &&
            editDownloads &&
            path === "/api/download/tree" &&
            req.method === "GET"
        ) {
            sendJson(res, 200, downloadTree(loadSite(locale, "/")));
            return;
        }
        if (
            mode === "edit" &&
            editDownloads &&
            path === "/api/download/selection" &&
            req.method === "POST"
        ) {
            try {
                const input = await readJson(req);
                if (
                    !Array.isArray(input?.pages) ||
                    !input.pages.every((id: unknown) => typeof id === "string")
                )
                    throw new Error("Expected an array of page IDs");
                const site = loadSite(locale);
                const content = selectionContent(
                    site,
                    input.pages,
                    input.format === "zip"
                        ? false
                        : host.downloadFontCss
                          ? await host.downloadFontCss()
                          : fontCss(true),
                );
                if (
                    Object.values(content.parts).some((part) =>
                        part.html.includes(OPENAPI_BUTTON),
                    ) &&
                    host.scalarJs
                )
                    content.openApi = openApiScript({ js: await host.scalarJs() });
                sendJson(res, 200, content);
            } catch (error) {
                sendJson(res, 400, {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            return;
        }
        if (mode === "edit" && req.method === "GET" && path === "/api/download") {
            try {
                const route = requestUrl.searchParams.get("page");
                let filename: string;
                let data: string | Buffer;
                let contentType = "application/octet-stream";
                if (route !== null) {
                    const format = requestUrl.searchParams.get("format");
                    if (format !== "html" && format !== "md") {
                        sendJson(res, 400, { error: "Expected HTML or Markdown download format" });
                        return;
                    }
                    const site = loadSite(locale, route);
                    const id = resolveDocPath(site.entries, route);
                    const entry = site.entries.find(
                        (page) => page.id === id && isContentPage(page),
                    );
                    const file = entry && (entry.sourceFile ?? CONTENT_PREFIX + entry.file);
                    if (!entry || !file || !site.ctx.downloads?.has(file)) {
                        notFound(res, route);
                        return;
                    }
                    filename = format === "html" ? pageHtmlFilename(file) : textfileName(file);
                    data =
                        format === "html"
                            ? standalonePageHtml(
                                  site,
                                  entry,
                                  host.downloadFontCss
                                      ? await host.downloadFontCss()
                                      : fontCss(true),
                              )
                            : entry.raw;
                    if (format === "html" && host.scalarJs && data.includes(OPENAPI_BUTTON))
                        data = embedOpenApiViewer(data, await host.scalarJs());
                    contentType =
                        format === "html"
                            ? "text/html; charset=utf-8"
                            : "text/markdown; charset=utf-8";
                } else {
                    const file = requestUrl.searchParams.get("file") ?? "";
                    filename = textfileName(file);
                    data = readDownloadFile(root, file);
                }
                res.writeHead(200, {
                    "content-type": contentType,
                    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
                    "cache-control": "no-store",
                    "x-content-type-options": "nosniff",
                });
                res.end(data);
            } catch (error) {
                sendJson(res, 400, {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            return;
        }

        if (mode === "edit" && req.method === "POST") {
            if (path === "/api/subformat") {
                const result = subformatResponse(
                    root,
                    await readJson(req),
                    applicationPreviews.domains,
                );
                sendJson(res, result.status, result.body);
                return;
            }
            if (path === "/api/code-file") {
                const result = codeFileResponse(root, await readJson(req), applicationPreviews);
                sendJson(res, result.status, result.body);
                return;
            }
            if (path === "/api/textfile") {
                const input = await readJson(req);
                if (input?.action === "preview") {
                    try {
                        if (typeof input.file !== "string") throw new Error("Expected a file path");
                        const files = previewTextfiles(root, {
                            [input.file]: input.content,
                        });
                        const [file, content] = [...files][0] as [string, string];
                        sendJson(res, 200, {
                            html: textfilePreviewHtml(loadSite(locale), file, content),
                        });
                    } catch (error) {
                        sendJson(res, 400, { error: String(error) });
                    }
                    return;
                }
                if (input?.action === "validate") {
                    try {
                        if (
                            typeof input.file !== "string" ||
                            typeof input.content !== "string" ||
                            isRemoteTextfile(input.file)
                        )
                            throw new Error("Invalid text file tool request");
                        previewTextfiles(root, { [input.file]: input.content });
                        const name = textfileName(input.file);
                        const extension = (name.split(".").at(-1) || name).toLowerCase();
                        const grammar = siteLanguages.codeGrammars?.find(
                            (entry) =>
                                entry.name === extension || entry.aliases?.includes(extension),
                        );
                        const language = existsSync(
                            join(root, ".dooc/editor-tools", `${extension}.json`),
                        )
                            ? extension
                            : (recordSubformat(
                                  root,
                                  readManifest(root),
                                  input.file,
                                  applicationPreviews.domains,
                              )?.format ??
                              grammar?.name ??
                              extension);
                        const result = await validateTextfileCode(root, language, input.content);
                        for (const message of textfilePreviewErrors(
                            loadSite(locale),
                            input.file,
                            result.content,
                        ))
                            result.findings.push({
                                message,
                                range: [0, result.content.length],
                                ruleId: "preview",
                            });
                        sendJson(res, 200, result);
                    } catch (error) {
                        sendJson(res, 400, {
                            error: error instanceof Error ? error.message : String(error),
                        });
                    }
                    return;
                }
                const result = await textfileResponse(root, input, applicationPreviews.domains);
                if (
                    result.status === 200 &&
                    typeof input?.file === "string" &&
                    !isRemoteTextfile(input.file)
                ) {
                    result.body.gitBase =
                        (workspaceSource ?? readWorkspaceSource(root)).protocol === "git"
                            ? gitBaseText(root, input.file)
                            : null;
                }
                sendJson(res, result.status, result.body);
                return;
            }
            if (path === "/api/render" || path === "/api/save") {
                await handleDraft(req, res, path === "/api/save", locale);
                return;
            }
            if (path === "/api/translation") {
                const input = await readJson(req);
                const target = resolveContentFile(input?.file);
                if (
                    !target ||
                    typeof input?.language !== "string" ||
                    typeof input.added !== "boolean"
                ) {
                    sendJson(res, 400, { error: "file / language / added required" });
                    return;
                }
                try {
                    setDocTranslation(
                        root,
                        contentLanguageCode(readManifest(root).defaultLang ?? DEFAULT_LANG),
                        target.id,
                        input.language,
                        input.added,
                    );
                    sendJson(res, 200, {
                        translatedLanguages: loadSite().entries.find(
                            (entry) => entry.id === target.id,
                        )?.translatedLanguages,
                    });
                } catch (error) {
                    sendJson(res, 400, { error: String(error) });
                }
                return;
            }
            if (path === "/api/code-tool") {
                const input = await readJson(req);
                const target = resolveContentFile(input?.file);
                if (
                    !target ||
                    !existsSync(target.abs) ||
                    typeof input?.body !== "string" ||
                    (input.action !== "validate" && typeof input.position !== "number") ||
                    (input.action !== "format" &&
                        input.action !== "lint" &&
                        input.action !== "validate")
                ) {
                    sendJson(res, 400, { error: "Invalid code tool request" });
                    return;
                }
                try {
                    sendJson(
                        res,
                        200,
                        input.action === "validate"
                            ? await validateCodeTools(root, input.body)
                            : await runCodeTool(
                                  root,
                                  input.body,
                                  Number(input.position),
                                  input.action,
                              ),
                    );
                } catch (error) {
                    sendJson(res, 400, {
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
                return;
            }
            if (path === "/api/lint") {
                await handleLint(req, res);
                return;
            }
            if (path === "/api/create") {
                await handleCreate(req, res);
                return;
            }
            if (path === "/api/root-source") {
                const body = await readJson(req);
                if (body?.action !== "read" && body?.action !== "save") {
                    sendJson(res, 400, { error: "Unknown root page action" });
                    return;
                }
                sendOp(res, rootPageSource(root, body.action === "save" ? body : undefined));
                return;
            }
            if (path === "/api/sidebar-title") {
                const body = await readJson(req);
                const entry = loadNavigation(locale, null).entries.find(
                    (entry) => entry.id === body?.id,
                );
                if (!entry || entry.origin) {
                    sendJson(res, 404, { error: "Sidebar entry not found" });
                    return;
                }
                if (
                    typeof body?.title !== "string" ||
                    body.baseTitle !== docDisplayName(entry.frontmatter, entry.id)
                ) {
                    sendJson(res, 409, { error: "The title changed. Review it before renaming." });
                    return;
                }
                sendOp(res, ops.setTitle(entry.id, body.title));
                return;
            }
            if (path === "/api/subformat-page") {
                const body = await readJson(req);
                const id = typeof body?.id === "string" ? body.id : "";
                if (!loadSite().entries.some((entry) => entry.id === id && !isContentPage(entry))) {
                    sendJson(res, 404, { error: "Subformat page not found" });
                    return;
                }
                sendOp(
                    res,
                    body?.action === "delete"
                        ? ops.remove(id)
                        : body?.action === "rename" && typeof body.title === "string"
                          ? ops.setTitle(id, body.title)
                          : { status: 400, error: "Unknown page action" },
                );
                return;
            }
            if (path === "/api/icon") {
                await handleIcon(req, res);
                return;
            }
            if (path === "/api/site-icon" || path === "/api/site-title") {
                const input = await readJson(req);
                const result =
                    path === "/api/site-title"
                        ? siteTitleResponse(root, input)
                        : siteIconResponse(root, input);
                if (path === "/api/site-icon" && input?.path && result.status === 200)
                    sendJson(res, 200, {
                        ...result.body,
                        images: siteIconImages(loadSite(locale)),
                    });
                else sendJson(res, result.status, result.body);
                return;
            }
            if (path === "/api/figure") {
                await handleFigure(req, res);
                return;
            }
            if (path === "/api/move") {
                await handleMove(req, res);
                return;
            }
            if (path === "/api/rename") {
                await handleRename(req, res);
                return;
            }
            if (path === "/api/delete") {
                await handleDelete(req, res);
                return;
            }
        }

        if (req.method === "GET" && path === "/assets/code-grammars.json") {
            const grammars = subformatCodeGrammars(
                siteLanguages.codeGrammars ?? [],
                readManifest(root).subformats,
            );
            const language = requestUrl.searchParams.get("language");
            const json = JSON.stringify(
                language === null ? grammars : selectCodeGrammars(grammars, [language]),
            );
            const etag = `"${createHash("sha256").update(json).digest("hex")}"`;
            res.writeHead(req.headers["if-none-match"] === etag ? 304 : 200, {
                "content-type": "application/json; charset=utf-8",
                "cache-control": "no-cache",
                etag,
            });
            res.end(req.headers["if-none-match"] === etag ? undefined : json);
            return;
        }

        if (req.method === "GET" && path === "/api/reading-layout") {
            const manifest = previewManifest ?? readManifest(root);
            const nodes = flattenTree(manifest.tree);
            const id = resolveDocPath(nodes, requestUrl.searchParams.get("route") ?? "/");
            const entry = nodes.find((node) => node.id === id);
            let html = "";
            if (entry && isContentPage(entry)) {
                const file = sourceDocFile(entry.id, manifest.files);
                try {
                    assertNotIgnored(root, file);
                    let selected = textfilePath(root, file);
                    if (
                        existsSync(selected) &&
                        locale !== contentLanguageCode(manifest.defaultLang ?? DEFAULT_LANG)
                    ) {
                        const translation = translationFile(file, locale, entry.origin);
                        const translated = textfilePath(root, translation);
                        if (
                            existsSync(translated) &&
                            !ignoredFiles(root, [translation]).has(translation)
                        )
                            selected = translated;
                    }
                    html = layoutCache.get(selected, readingLayout);
                } catch {
                    // Missing Markdown still gets the full page's diagnostics.
                }
            }
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end(html);
            return;
        }
        if (mode === "edit" && req.method === "GET" && path === "/api/editor-issues") {
            const site = loadSite(locale);
            const pages = new Map<string, PageIssue[]>();
            for (const entry of site.entries) {
                if (!isContentPage(entry) || !entry.sourceFile) continue;
                if (
                    !entry.errors.length &&
                    !entry.referencedFiles?.length &&
                    !entry.body.includes("<<<<<<<")
                )
                    continue;
                const { issues } = editorChecks(entry, site);
                if (issues.length) pages.set(entry.sourceFile, issues);
            }
            for (const message of new Set(site.errors)) {
                const file = message.split(":")[0] || "dooc.yaml";
                const issues = pages.get(file) ?? [];
                issues.push({ kind: "validation", line: 0 });
                pages.set(file, issues);
            }
            sendJson(res, 200, Object.fromEntries(pages));
            return;
        }
        if (req.method === "GET" && path === "/api/nav") {
            const params = requestUrl.searchParams;
            const site = loadNavigation(
                locale,
                params.get("current"),
                previewManifest,
                startup === "outline",
            );
            if (startup === "icons") {
                sendJson(res, 200, {
                    iconImages: siteIconImages(site),
                    icons: Object.fromEntries(
                        site.entries
                            .filter(
                                (entry) => !entry.root && (entry.icon || entry.subformat?.iconSvg),
                            )
                            .map((entry) => [entry.id, entryIcon(entry, "doc-icon")]),
                    ),
                });
                return;
            }
            const currentId =
                params.get("current") || resolveDocPath(site.entries, params.get("route") ?? "/");
            const current = site.entries.find((entry) => entry.id === currentId);
            sendJson(res, 200, {
                siteTitle: site.title,
                accentColor: site.accentColor,
                ...(startup === "outline"
                    ? {
                          pageTitle: current && docDisplayName(current.frontmatter, current.id),
                          markdown: !!current && isContentPage(current),
                          resource:
                              mode === "edit" &&
                              (isToolPath(params.get("route") ?? "") ||
                                  (!!current && !isContentPage(current))),
                      }
                    : {
                          iconImages: siteIconImages(site),
                          siteIcon: site.icon ? svgDataUri(site.icon) : undefined,
                      }),
                themes: site.themes,
                rootJump: docHref(site.entries, site.entries.find((entry) => entry.root)?.id ?? ""),
                translatedLanguages: current?.translatedLanguages,
                html: navGroupsHtml(
                    params.has("route") ? "preview" : mode,
                    site,
                    currentId,
                    params.get("res") ?? undefined,
                    { editor: mode === "edit", empty: params.has("route") },
                ),
            });
            return;
        }
        if (mode === "edit" && req.method === "GET" && path === "/api/languages") {
            const declared = readManifest(root).languages;
            sendJson(
                res,
                200,
                contentLanguages
                    .filter(({ code }) => !declared || declared.includes(code))
                    .map(({ code, name }) => [code, name]),
            );
            return;
        }
        if (mode === "edit" && req.method === "GET" && path === "/api/formats") {
            const manifest = readManifest(root);
            const existing = new Set(
                flattenTree(manifest.tree).flatMap((node) => node.format ?? []),
            );
            const index = resourceIndex(
                root,
                filesSnapshot(root).files.map((file) => file.path),
            );
            sendJson(
                res,
                200,
                [...new Set([...Object.keys(FORMAT_TRAITS), ...(index.formats ?? [])])].filter(
                    (format) =>
                        requestUrl.searchParams.get("all") === "true" || !existing.has(format),
                ),
            );
            return;
        }
        if (mode === "edit" && req.method === "GET" && path === "/api/doc") {
            const file = requestUrl.searchParams.get("file");
            const site = loadSite(locale, { id: docIdOfFile(file ?? "") ?? "" });
            const { status, body } = docQueryResponse(site, file);
            sendJson(res, status, body);
            return;
        }
        const route =
            req.method === "GET"
                ? path === "/api/page" || path === "/api/reading-page"
                    ? (requestUrl.searchParams.get("route") ?? "/")
                    : !path.startsWith("/api/") && !path.startsWith("/_")
                      ? requestUrl.pathname
                      : undefined
                : undefined;
        const site = loadSite(locale, route, mode);
        if (req.method === "GET" && path === "/api/reading-page") {
            const id = resolveDocPath(site.entries, route ?? "/");
            const entry = site.entries.find((item) => item.id === id);
            if (!entry) return notFound(res, route ?? "/");
            const html = docLinks(site, entryMain(site, entry));
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end(site.contentLanguage ? languageLinks(html, site.contentLanguage) : html);
            return;
        }
        if (req.method === "GET" && path === "/api/figure-preview") {
            const figure = [...site.ctx.figures.values()].find(
                (figure) => figure.file === requestUrl.searchParams.get("file"),
            );
            if (!figure) {
                notFound(res, path);
                return;
            }
            res.writeHead(200, {
                "content-type": "text/html; charset=utf-8",
                "cache-control": "no-store",
            });
            res.end(
                figureFrameHtml(
                    figure,
                    `fig-frame res-${figure.kind}`,
                    requestUrl.searchParams.get("label") ?? undefined,
                ),
            );
            return;
        }
        if (req.method === "GET" && path === "/api/search") {
            sendJson(
                res,
                200,
                searchIndex(
                    site,
                    mode === "edit"
                        ? (site.filePaths ?? filesSnapshot(root).files.map((file) => file.path))
                        : [],
                ),
            );
            return;
        }
        if (req.method === "GET" && path === "/api/frame-policy") {
            const url = requestUrl.searchParams.get("url") ?? "";
            if (!site.entries.some((entry) => entry.url === url && /^https?:\/\//i.test(url))) {
                sendJson(res, 404, { error: "Website not found" });
                return;
            }
            sendJson(res, 200, {
                blocked: await host.frameBlocked?.(
                    url,
                    requestUrl.searchParams.get("parent") ?? "",
                ),
            });
            return;
        }
        // edit-mode-only APIs (used by edit-client.ts). handle() strips the query from path, so
        // the query is read from req.url via URL/URLSearchParams.
        if (mode === "edit" && req.method === "GET" && path === "/api/page") {
            const params = new URL(req.url ?? "/", "http://localhost").searchParams;
            const { status, body } = pageDataResponse(site, params.get("route"));
            sendJson(res, status, body);
            return;
        }
        const linkedFile =
            mode === "preview" && path.startsWith("/_files/file/")
                ? linkedFilePage(site, path.slice("/_files/file/".length))
                : undefined;
        if (linkedFile) {
            sendPage(res, mode, site, linkedFile);
            return;
        }
        if (
            (mode === "edit" && isToolPath(path)) ||
            path === "/_extensions" ||
            path === "/_files/terms" ||
            path.startsWith("/_files/schema/")
        ) {
            const rest =
                path.startsWith("/_library") || /^\/_format(?:[/?]|$)/.test(path)
                    ? path.slice(1)
                    : [
                            "/_manifest",
                            "/_git",
                            "/_extensions",
                            "/_llm",
                            "/_subformats",
                            "/_format",
                        ].includes(path)
                      ? path.slice(1)
                      : requestUrl.pathname.slice("/_files".length).replace(/^\/|\/$/g, "");
            const formatParams = new URLSearchParams(requestUrl.search);
            for (const key of ["lang", "editor", "version", "manifest"]) formatParams.delete(key);
            const page = resourcesMain(
                site,
                rest + (rest.startsWith("_format") && formatParams.size ? `?${formatParams}` : ""),
            );
            if (!page) {
                notFound(res, path);
                return;
            }
            const editor =
                mode === "edit"
                    ? (site.entries.find(
                          (entry) =>
                              !entry.subformat &&
                              !entry.library &&
                              !entry.format &&
                              entry.id === requestUrl.searchParams.get("editor"),
                      ) ?? site.entries.find(isContentPage))
                    : undefined;
            if (editor) {
                const { aside, boot } = editorAside(editor, site);
                sendPage(res, mode, site, {
                    title: page.title,
                    main: entryMain(site, editor),
                    currentId: editor.id,
                    currentRes: rest,
                    aside,
                    boot: {
                        ...boot,
                        resource: {
                            path,
                            title: pageTitle(mode, page.title, site),
                            html: docLinks(site, page.main),
                            sourceFile: page.sourceFile,
                        },
                    },
                });
                return;
            }
            sendPage(res, mode, site, { ...page, currentRes: rest });
            return;
        }
        const id = resolveDocPath(site.entries, requestUrl.pathname);
        const doc = site.entries.find((e) => e.id === id);
        if (!doc) {
            notFound(res, path);
            return;
        }
        const href = docHref(site.entries, doc.id, true);
        if (href !== docPath(site.entries, doc.id)) {
            const target = new URL(href, "http://localhost");
            if (href.startsWith("/"))
                for (const [key, value] of requestUrl.searchParams)
                    if (!target.searchParams.has(key)) target.searchParams.set(key, value);
            res.writeHead(302, {
                location: href.startsWith("/")
                    ? target.pathname + target.search + target.hash
                    : href,
            });
            res.end();
            return;
        }
        const opts: PageOpts = {
            title: docDisplayName(doc.frontmatter, doc.id),
            main: entryMain(site, doc),
            currentId: doc.id,
        };
        if (mode === "edit" && isContentPage(doc)) {
            Object.assign(opts, editorAside(doc, site));
        }
        if (mode === "edit" && !isContentPage(doc)) {
            const editor = site.entries.find(isContentPage);
            if (editor) {
                const { aside, boot } = editorAside(editor, site);
                Object.assign(opts, {
                    aside,
                    main: entryMain(site, editor),
                    currentRes: path,
                    boot: {
                        ...boot,
                        resource: {
                            path,
                            title: pageTitle(mode, opts.title, site),
                            html: entryMain(site, doc),
                            versionManifest: doc.origin ?? "",
                        },
                    },
                });
            }
        }
        sendPage(res, mode, site, opts);
    };
    return {
        clientShell(
            readOnly = false,
            server?: string,
            webMcp = false,
            appearance?: Pick<Site, "themes" | "accentColor">,
        ): string {
            const site: Site = {
                title: "dooc",
                themes: appearance?.themes,
                accentColor: appearance?.accentColor,
                entries: [],
                ctx: { figures: new Map(), terms: [] },
                errors: [],
                languages: DEFAULT_SITE_LANGUAGES.languages,
                defaultLang: DEFAULT_LANG,
            };
            if (!readOnly && !server)
                return page("edit", site, {
                    title: "dooc",
                    client: "empty-editor",
                    webMcp,
                    main: "",
                    aside: editorPanel(),
                });
            return page(readOnly ? "preview" : "edit", site, {
                title: "dooc",
                client: "loading",
                webMcp: !readOnly && webMcp,
                main: '<div id="client-loading" role="status" aria-live="polite"></div><div id="client-start" hidden><h1>dooc</h1><p>Choose a project from a local folder or browser storage.</p><button id="retry-document" type="button" hidden>Retry</button> <button id="open-workspace" type="button">Open project</button></div>',
                aside: readOnly ? "" : '<aside id="panel" aria-busy="true"></aside>',
            });
        },
        siteFrom,
        filePreviewResults: (entry: Entry, site: Site) => editorChecks(entry, site).filePreviews,
        renderEntryHtml,
        renderDocFile,
        docQueryResponse,
        sanitizeFrontmatter,
        isExternallyModified,
        resolveContentFile,
        navGroupsHtml,
        textfilePreviewHtml,
        textfilePreviewErrors,
        resourcesMain,
        publishHtml,
        languageFieldHtml,
        editorBoot,
        pageDataResponse,
        assembleDoc,
        handle,
        readJson,
        sendJson,
        notFound,
        configure(settings: {
            readOnly?: boolean;
            languages?: SiteLanguages;
            workspace?: WorkspaceSource;
            previews?: PreviewSettings;
            shared?: string;
            downloads?: boolean;
            watch?: (files: Iterable<string>) => void;
        }) {
            if (settings.readOnly !== undefined) historicalReadOnly = settings.readOnly;
            if (settings.languages) siteLanguages = settings.languages;
            workspaceSource = settings.workspace;
            sharedBranch = settings.shared;
            editDownloads = Boolean(settings.downloads);
            if ("watch" in settings) watchTextfiles = settings.watch;
            if (settings.previews) {
                applicationPreviews = settings.previews;
                compiler = liveCompiler(settings.previews);
                localeCompilers.clear();
            }
        },
    };
};
