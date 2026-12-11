import { exportEntries } from "../../engine/src/compiler/export.js";
import { readFormatCollection } from "../../engine/src/compiler/format-collections.js";
import { existsSync, posix } from "../../engine/src/compiler/host.js";
import { ignoredFiles } from "../../engine/src/compiler/ignored-files.js";
import { manifestFile, readManifest } from "../../engine/src/compiler/manifest.js";
import { resourceIndex } from "../../engine/src/compiler/resource-index.js";
import { readProjectSkills } from "../../engine/src/compiler/skills.js";
import { recordSubformat } from "../../engine/src/compiler/subformats.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import { isContentPage, pageUrlKind } from "../../engine/src/core/content-metadata.js";
import type { DownloadContent, DownloadPage } from "../../engine/src/core/download-selection.js";
import { docIconFile, fileDocumentId } from "../../engine/src/core/files.js";
import { libraryReference, libraryUrl } from "../../engine/src/core/library-reference.js";
import { contentLinks, parseMdast } from "../../engine/src/core/markdown.js";
import { docHref, docPath } from "../../engine/src/core/routing.js";
import { docDisplayName } from "../../engine/src/core/taxonomy.js";
import { isRemoteTextfile } from "../../engine/src/core/textfile.js";
import type { Entry, Site } from "./document-application.js";
import { translate } from "./i18n.js";

export const downloadTree = (site: Site): DownloadPage[] =>
    site.entries.map((entry) => ({
        id: entry.id,
        parent: entry.parent,
        path: docPath(site.entries, entry.id),
        title: docDisplayName(entry.frontmatter, entry.id),
        source: isContentPage(entry) ? (entry.sourceFile ?? `content/${entry.file}`) : undefined,
        url: entry.url,
        destination:
            entry.url === "redirect:first" || entry.url?.startsWith("/")
                ? docHref(site.entries, entry.id)
                : undefined,
        subformat: entry.subformat?.ext,
        library: entry.library,
        format: entry.format,
    }));

/** Resolve only checked pages and the local dependencies reached from their saved sources. */
export function documentDownloadContent(
    root: string,
    site: Site,
    pages: DownloadPage[],
    ids: readonly string[],
    render: (entry: Entry, files: ReadonlyMap<string, Buffer>) => string,
    shell: string,
    linkedPage: (file: string, raw: string) => Entry,
): DownloadContent {
    const manifest = readManifest(root);
    const owner = manifestFile(root);
    const language = site.contentLanguage ?? site.defaultLang;
    const result: DownloadContent = {
        pages: [...pages],
        parts: Object.create(null),
        files: Object.create(null),
        subformats: manifest.subformats ?? [],
        language,
        themes: site.themes,
        accentColor: site.accentColor,
        shell,
        contentsTitle: translate(language, "Table of contents"),
        referencesTitle: translate(language, "References"),
        fonts: site.fonts ?? [],
    };
    const byId = new Map(site.entries.map((entry) => [entry.id, entry]));
    const byPage = new Map(result.pages.map((page) => [page.id, page]));
    const relocated = new Map<string, string>();
    if (owner !== "dooc.yaml") relocated.set(owner, "dooc.yaml");
    for (const entry of site.entries) {
        if (entry.included && entry.origin)
            relocated.set(
                entry.origin,
                isContentPage(entry) && entry.sourceFile ? entry.sourceFile : "dooc.yaml",
            );
    }
    for (const page of result.pages) {
        const ref = page.url && libraryReference(page.url);
        if (ref && relocated.has(ref.file))
            page.url = libraryUrl({ ...ref, file: relocated.get(ref.file) as string });
    }
    for (const page of pages)
        if (page.source) relocated.set(decodeURIComponent(page.path), page.source);
    const byFile = new Map(
        pages.flatMap((page) => (page.source ? [[page.source, page.id] as const] : [])),
    );
    const byPath = new Map(pages.map((page) => [page.path, page.id]));
    const raw = new Map(
        site.entries.flatMap((entry) =>
            isContentPage(entry) && entry.sourceFile
                ? [[entry.sourceFile, entry.raw] as const]
                : [],
        ),
    );
    const needed = new Set(ids);
    if (!needed.size || [...needed].some((id) => !byId.has(id)))
        throw new Error("Select at least one available page");
    for (const id of needed) {
        const entry = byId.get(id) as Entry;
        const page = byPage.get(id) as DownloadPage;
        const sources = new Set(
            (entry.referencedFiles ?? []).filter((file) => !isRemoteTextfile(file)),
        );
        if (page.source) sources.add(page.source);
        const icon = (entry.root && manifest.icon) || docIconFile(entry.id, manifest.files);
        if (existsSync(textfilePath(root, icon)) && !ignoredFiles(root, [icon]).has(icon)) {
            page.icon = icon;
            sources.add(icon);
        }
        if (entry.url && pageUrlKind(entry.url) === "file") sources.add(entry.url);
        const ref = entry.url && libraryReference(entry.url);
        if (ref && byFile.has(ref.file)) sources.add(ref.file);
        if (entry.format)
            for (const record of readFormatCollection(root, entry.format).records)
                sources.add(record.file);
        if (entry.subformat) {
            sources.add(entry.subformat.schema);
            for (const record of entry.subformat.records) sources.add(record.file);
        }
        if (entry.library === "urls" || entry.library === "url-previews") {
            const index = resourceIndex(root, site.filePaths ?? [...byFile.keys()]);
            for (const url of entry.library === "urls" ? index.urls : index.urlPreviews)
                for (const source of url.sources) sources.add(source.file);
        }
        if (result.subformats.length)
            for (const file of sources) {
                const config = recordSubformat(root, manifest, file);
                if (config) sources.add(config.schema);
            }
        for (const config of result.subformats)
            if (sources.has(config.schema) && config.icon) sources.add(config.icon);
        const files = exportEntries(root, owner, manifest, {
            files: [...sources],
            markdown: raw,
            relocated,
        });
        const skills =
            entry.library === "skills" ? readProjectSkills(root, entry.origin ?? owner) : [];
        for (const skill of skills)
            for (const [name, data] of skill.files)
                files.push({ name: posix.join(posix.dirname(skill.file), name), data });
        const references = new Set<string>();
        for (const { name, data } of files) {
            result.files[name] ??= data.toString("base64");
            if (
                /\.md$/i.test(name) &&
                !name.includes("/SKILL.md") &&
                !name.split("/").some((part) => part.startsWith(".")) &&
                !byFile.has(name)
            ) {
                const linked = linkedPage(name, data.toString("utf8"));
                let key = fileDocumentId(name);
                while (byId.has(key)) key += "-reference";
                linked.id = key;
                const support = {
                    id: key,
                    title: linked.frontmatter?.title || name,
                    source: name,
                    path: `/_files/file/${encodeURIComponent(name)}`,
                };
                byId.set(key, linked);
                byPage.set(key, support);
                byFile.set(name, key);
                result.pages.push(support);
            }
            const target = byFile.get(name);
            if (target && target !== id) references.add(target);
        }
        if (entry.raw.includes("](/"))
            for (const link of contentLinks(parseMdast(entry.raw))) {
                if (!/^\/(?!\/)/.test(link.url)) continue;
                const target = byPath.get(new URL(link.url, "https://dooc.invalid").pathname);
                if (target && target !== id) references.add(target);
            }
        const targetPath = page.url && docHref(site.entries, id).split(/[?#]/)[0];
        const target = targetPath && byPath.get(targetPath);
        if (target && target !== id) references.add(target);
        for (const ref of references) needed.add(ref);
        result.parts[id] = {
            html: render(entry, new Map(files.map(({ name, data }) => [name, data]))),
            links: entry.documentRefs,
            skills: skills.length ? skills.map((skill) => skill.file) : undefined,
            files: files.map(({ name }) => name),
            references: [...references],
        };
    }
    return result;
}
