import { visit } from "unist-util-visit";
import { flattenTree, isContentPage, pageUrlKind } from "../core/content-metadata.js";
import { docFile, docIconFile, fileExtension, localFile } from "../core/files.js";
import { formatReference, parseFormatQuery } from "../core/format-collections.js";
import { formatViewerFiles } from "../core/format-viewers.js";
import { libraryReference, missingLibrarySource } from "../core/library-reference.js";
import { contentLinks, inlineToText, parseMdast } from "../core/markdown.js";
import { dependencyUrls } from "../core/markdown-resources.js";
import { isBinaryAsset, resolvePreviewer } from "../core/previewers.js";
import { visitSchema } from "../core/schema-refs.js";
import { isRemoteTextfile, parseFileReference } from "../core/textfile.js";
import { assetReferences } from "./asset-references.js";
import { CODE_LANGUAGES_DIR } from "./code-languages.js";
import { CONFIG_FILE } from "./config.js";
import { collectUrlRefs, markdownResources } from "./dialect.js";
import { isProjectFile, projectFiles, rebaseFileLinks, rewriteFileLinks } from "./files.js";
import { PROJECT_FONTS_DIR } from "./fonts.js";
import { readFormatCollection } from "./format-collections.js";
import { formatFiles } from "./format-files.js";
import {
    existsSync,
    fileURLToPath,
    pathToFileURL,
    posix,
    readdirSync,
    readFileSync,
    realpathSync,
    relative as relativePath,
    statSync,
} from "./host.js";
import {
    assertNotIgnored,
    ignoredFiles,
    ignoreRules,
    withIgnoredFilesCache,
} from "./ignored-files.js";
import { siteContentLanguages, translationFile } from "./locales.js";
import { hasContentsSource, manifestFile, readManifest, sourceOrigin } from "./manifest.js";
import { readProjectSkills } from "./skills.js";
import { recordSubformat } from "./subformats.js";
import { readTextfile, textfilePath } from "./textfile.js";
import { siteThemes, themeVariants } from "./theme-variants.js";
import { type ZipEntry, zip } from "./zip.js";

/** A single use, recorded before export deduplicates the referenced file. */
export interface FileUse {
    owner: string;
    file: string;
    kind: "embed" | "link" | "asset" | "variant";
    url?: string;
    label?: string;
    line?: number;
    column?: number;
}

/** Collect source dependencies without executing configuration, plugins or remote requests. */
export const exportEntries: typeof collectEntries = (...args) =>
    withIgnoredFilesCache(() => collectEntries(...args));

const collectEntries = (
    root: string,
    file = manifestFile(root),
    manifest = readManifest(root, file),
    sources?: {
        files: readonly string[];
        markdown?: ReadonlyMap<string, string>;
        relocated?: ReadonlyMap<string, string>;
    },
    record?: (use: FileUse) => void,
): ZipEntry[] => {
    if (manifest.errors.length) throw new Error(manifest.errors.join("\n"));
    const themes = siteThemes(root, manifest);
    const entries = new Map<string, ZipEntry>();
    const origins = new Map<string, string>();
    const skillFiles = new Map<string, Buffer>();
    for (const source of sources ? [] : [file, ...(manifest.includedManifests ?? [])])
        for (const skill of readProjectSkills(root, source))
            for (const [name, data] of skill.files)
                skillFiles.set(posix.join(posix.dirname(skill.file), name), data);
    const add = (file: string, origin?: string): void => {
        file = file.replace(/^(\.\/)+/, "");
        if (entries.has(file)) return;
        if (sources && (file === manifestFile(root) || manifest.includedManifests?.includes(file)))
            return;
        const skillData = skillFiles.get(file);
        if (skillData) {
            entries.set(file, { name: file, data: skillData });
            return;
        }
        const settingsFile = [PROJECT_FONTS_DIR, CODE_LANGUAGES_DIR, ".dooc/editor-tools"].some(
            (dir) => file.startsWith(`${dir}/`) && localFile(file.slice(dir.length + 1)),
        );
        // References are already URL-decoded; # and ? are literal filename characters here.
        if (!localFile(file.replace(/[?#]/g, "_")) && (!settingsFile || sources))
            throw new Error(`Invalid export dependency: ${file}`);
        const path = textfilePath(root, file);
        assertNotIgnored(root, file);
        if (!statSync(path).isFile()) throw new Error(`Expected a regular source file: ${file}`);
        const markdown = sources?.markdown?.get(file);
        entries.set(file, {
            name: file,
            data: markdown === undefined ? readFileSync(path) : Buffer.from(markdown),
        });
        if (origin) origins.set(file, origin);
        for (const variant of Object.values(themeVariants(root, file, themes, manifest))) {
            add(variant, origin);
            if (variant !== file) record?.({ owner: file, file: variant, kind: "variant" });
        }
    };
    const optional = (file: string, origin?: string) => {
        if (existsSync(textfilePath(root, file)) && !ignoredFiles(root, [file]).has(file))
            add(file, origin);
    };
    if (sources) {
        for (const source of sources.files) add(source, sourceOrigin(manifest, source));
    } else {
        add(file);
        if (manifest.gitignore) {
            const rules = ignoreRules(root, manifest.gitignore);
            if ("error" in rules) throw new Error(rules.error);
            entries.set(manifest.gitignore, { name: manifest.gitignore, data: rules.data });
        }
        for (const file of manifest.includedManifests ?? []) add(file);
        for (const file of manifest.includedAssets ?? []) add(file);
        for (const source of formatViewerFiles(manifest)) {
            if (!isProjectFile(root, source))
                throw new Error(`Viewer file is unavailable: ${source}`);
            add(source);
        }
        if (manifest.licence) add(manifest.licence);
        const collection = formatFiles(root, manifest);
        if (collection.errors.length)
            throw new Error(
                collection.errors.map(({ file, message }) => `${file}: ${message}`).join(" / "),
            );
        for (const file of collection.files) add(file, sourceOrigin(manifest, file));
        optional(CONFIG_FILE);
        for (const node of flattenTree(manifest.tree)) {
            const { id, origin } = node;
            const file = isContentPage(node) ? docFile(id, manifest.files) : undefined;
            if (file) add(file, origin);
            if (node.url && pageUrlKind(node.url) === "file") add(node.url, origin);
            if (manifest.files?.icons?.[id]) add(docIconFile(id, manifest.files));
            else optional(docIconFile(id, manifest.files));
            if (!file) continue;
            for (const language of siteContentLanguages(root, manifest)) {
                const translated = translationFile(file, language, origin);
                optional(translated, origin);
                if (translated !== file && entries.has(translated))
                    record?.({ owner: file, file: translated, kind: "variant" });
            }
        }
        for (const file of new Set([manifest.icon, ...Object.values(manifest.themeIcons ?? {})]))
            if (file) add(file);
        const files = projectFiles(root);
        if (flattenTree(manifest.tree).some((node) => node.library || node.format))
            for (const file of files)
                if (file.extension === "md" || file.extension === "termth")
                    add(file.path, sourceOrigin(manifest, file.path));
        for (const format of manifest.subformats ?? []) {
            add(format.schema);
            if (format.icon) add(format.icon);
            for (const file of files)
                if (recordSubformat(root, manifest, file.path)?.ext === format.ext) add(file.path);
        }
        for (const dir of [PROJECT_FONTS_DIR, CODE_LANGUAGES_DIR, ".dooc/editor-tools"]) {
            const path = textfilePath(root, dir);
            if (!existsSync(path)) continue;
            for (const file of readdirSync(path, { recursive: true, withFileTypes: true }))
                if (file.isFile())
                    optional(posix.join(dir, posix.relative(path, file.parentPath), file.name));
        }
    }
    const relative = (source: string, file: string) => {
        if (!source || source.startsWith("#") || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(source)) return;
        if (source.startsWith("/"))
            throw new Error(`Export dependencies must be relative: ${source}`);
        const path = decodeURIComponent(source.split(/[?#]/)[0] ?? "");
        if (!path) return;
        const dependency = posix.normalize(posix.join(posix.dirname(file), path));
        add(dependency);
        record?.({ owner: file, file: dependency, kind: "asset", url: source });
        return dependency;
    };
    const schemas = new Set(
        manifest.subformats?.map((format) => format.schema).filter((schema) => entries.has(schema)),
    );
    for (const file of schemas) {
        const document = JSON.parse(entries.get(file)?.data.toString("utf8") ?? "");
        const baseUri = pathToFileURL(textfilePath(root, file)).href;
        const resources = new Set([baseUri]);
        visitSchema(document, baseUri, (_schema, base) =>
            resources.add(base.split("#")[0] ?? base),
        );
        visitSchema(document, baseUri, (schema, base) => {
            if (typeof schema.$ref !== "string") return;
            const uri = new URL(schema.$ref, base);
            if (uri.protocol !== "file:") return;
            uri.hash = "";
            if (resources.has(uri.href)) return;
            const dependency = relativePath(realpathSync(root), fileURLToPath(uri)).replaceAll(
                "\\",
                "/",
            );
            add(dependency);
            record?.({ owner: file, file: dependency, kind: "asset" });
            schemas.add(dependency);
        });
    }
    // Map iteration visits dependencies appended while walking the graph, once per path.
    for (const entry of entries.values()) {
        if (skillFiles.has(entry.name) || entry.name === manifest.gitignore) continue;
        const ext = fileExtension(entry.name);
        if (["md", "markdown", "callouth"].includes(ext)) {
            const origin = origins.get(entry.name);
            const raw = rebaseFileLinks(entry.data.toString("utf8"), origin);
            if (sources && (origin || sources.relocated?.size))
                entry.data = Buffer.from(
                    sources.relocated?.size ? rewriteFileLinks(raw, sources.relocated) : raw,
                );
            // Recording needs source labels and positions from the full syntax tree.
            const tree = record ? parseMdast(raw) : undefined;
            const urls = dependencyUrls(tree ?? markdownResources(raw));
            const refs = collectUrlRefs(urls);
            for (const file of refs.figures) if (!isRemoteTextfile(file)) add(file, origin);
            for (const file of [...refs.terms, ...refs.textfiles])
                if (!isRemoteTextfile(file)) {
                    const viewer = resolvePreviewer(file);
                    if (viewer && viewer !== "dooc-model-viewer" && !isBinaryAsset(file))
                        readTextfile(root, file);
                    add(file, origin);
                }
            const reference = (
                url: string,
                kind: "embed" | "link",
                at?: { line: number; column: number },
                label?: string,
            ) => {
                if (/^(?:[a-z][\w+.-]*:|[/#])/i.test(url)) return;
                const ref = parseFileReference(url, true);
                const file = ref.file.replace(/^(\.\/)+/, "");
                const selector = formatReference(file);
                const used = (file: string) =>
                    record?.({
                        owner: entry.name,
                        file,
                        kind,
                        url,
                        label,
                        line: at?.line,
                        column: at?.column,
                    });
                if (selector === undefined) {
                    add(file, sources ? (sourceOrigin(manifest, file) ?? origin) : origin);
                    used(file);
                } else
                    for (const record of readFormatCollection(
                        root,
                        selector,
                        parseFormatQuery(ref.query ?? ""),
                    ).records) {
                        add(record.file, origin);
                        used(record.file);
                    }
            };
            const image = (url: string, at?: { line: number; column: number }, label?: string) => {
                const library = libraryReference(url);
                if (!library) reference(url, "embed", at, label);
                else if (sources?.markdown?.has(library.file))
                    add(library.file, sourceOrigin(manifest, library.file));
                else if (!hasContentsSource(manifest, file, library.file))
                    throw new Error(missingLibrarySource(library.view, library.file));
            };
            if (tree) {
                visit(tree, "image", (node) =>
                    image(node.url, node.position?.start, node.alt ?? undefined),
                );
                for (const link of contentLinks(tree))
                    reference(link.url, "link", link.position?.start, inlineToText(link.children));
            } else {
                for (const url of urls.images) image(url);
                for (const url of urls.links) reference(url, "link");
            }
        } else if (["html", "htm", "svg", "css"].includes(ext))
            assetReferences(entry.data.toString("utf8"), ext, (url, embedded) => {
                if (embedded) relative(url, entry.name);
                return url;
            });
    }
    for (const [name, data] of skillFiles) entries.set(name, { name, data });
    return [...entries.values()];
};

export const exportBundle = (root: string): Buffer => zip(exportEntries(root));
