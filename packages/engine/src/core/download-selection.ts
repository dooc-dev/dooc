import { stringify } from "yaml";
import type { ProjectFont } from "../compiler/fonts.js";
import { pageUrlKind } from "./content-metadata.js";
import type { Subformat } from "./subformats.js";

export interface DownloadPage {
    id: string;
    parent?: string;
    title: string;
    path: string;
    source?: string;
    icon?: string;
    destination?: string;
    url?: string;
    library?: string;
    format?: string;
    subformat?: string;
}

export interface DownloadPart {
    html: string;
    files: string[];
    references: string[];
    links?: string[];
    skills?: string[];
}

export interface DownloadContent {
    pages: DownloadPage[];
    parts: Record<string, DownloadPart>;
    files: Record<string, string>;
    subformats: Subformat[];
    language: string;
    accentColor?: string;
    themes?: readonly string[];
    contentsTitle: string;
    referencesTitle: string;
    fonts: readonly ProjectFont[];
    shell: string;
    readerShell?: string;
    openApi?: string;
}

/** Preserve manifest order and promote checked descendants past unchecked ancestors. */
export function downloadSelection(content: DownloadContent, selected: ReadonlySet<string>) {
    const byId = new Map(content.pages.map((page) => [page.id, page]));
    if (!selected.size || [...selected].some((id) => !byId.has(id)))
        throw new Error("Select at least one available page");
    const pages = content.pages.filter((page) => selected.has(page.id));
    const children = new Map<string | undefined, DownloadPage[]>();
    for (const page of pages) {
        let parent = page.parent;
        while (parent && !selected.has(parent)) parent = byId.get(parent)?.parent;
        const siblings = children.get(parent) ?? [];
        siblings.push(page);
        children.set(parent, siblings);
    }
    const included = new Set(selected);
    const files = new Set<string>();
    for (const id of included) {
        const part = content.parts[id];
        if (!part) throw new Error("Page unavailable for download");
        for (const ref of part.references) included.add(ref);
        for (const file of part.files) files.add(file);
    }
    const roots = children.get(undefined) ?? [];
    const root = roots.length === 1 ? roots[0] : undefined;
    const references = content.pages.filter(
        (page) => included.has(page.id) && !selected.has(page.id),
    );
    const basename =
        (
            root?.source
                ?.split("/")
                .pop()
                ?.replace(/\.(md|markdown)$/i, "") ??
            root?.title ??
            content.contentsTitle
        )
            .replace(/[/\\:*?"<>|\p{Cc}]/gu, "-")
            .trim() || "document";
    return { children, roots, root, pages, references, files, basename };
}

export type DownloadSelection = ReturnType<typeof downloadSelection>;

export function downloadManifest(content: DownloadContent, selection: DownloadSelection): string {
    interface Page {
        title: string;
        icon?: string;
        url?: string;
        subformat?: string;
        library?: string;
        format?: string;
        children?: { document: Page }[];
    }
    const originals = new Map<Page, DownloadPage>();
    const document = (page: DownloadPage): Page => {
        const children = selection.children.get(page.id);
        const node: Page = {
            title: page.title,
            ...(page.icon ? { icon: page.icon } : {}),
            ...(page.subformat
                ? { subformat: page.subformat }
                : page.library
                  ? { library: page.library }
                  : page.format
                    ? { format: page.format }
                    : { url: page.source ?? page.url ?? "" }),
            ...(children
                ? { children: children.map((child) => ({ document: document(child) })) }
                : {}),
        };
        originals.set(node, page);
        return node;
    };
    const root: Page = selection.root
        ? document(selection.root)
        : {
              url: "",
              title: content.contentsTitle,
              children: selection.roots.map((page) => ({ document: document(page) })),
          };
    if (selection.references.length) {
        root.children ??= [];
        root.children.push({
            document: {
                url: "",
                title: content.referencesTitle,
                children: selection.references.map((page) => ({ document: document(page) })),
            },
        });
    }
    // Promoting pages can bring identically named files into the same directory.
    const segment = (node: Page): string => {
        const kind = node.url && pageUrlKind(node.url);
        const file = node.url?.split("/").at(-1) ?? "";
        if (kind === "content") return file.slice(0, -3);
        if (kind === "file") return file;
        return node.library ?? node.format ?? node.subformat ?? node.title;
    };
    const routes = new Map<string, string>();
    const index = (node: Page, path: string): void => {
        const original = originals.get(node);
        if (original) routes.set(original.path, path || "/");
        const used = new Set<string>();
        const siblings = new Set(node.children?.map((child) => segment(child.document)));
        for (const child of node.children ?? []) {
            let name = segment(child.document);
            if (
                used.has(name) ||
                (!path && (name.startsWith("_") || name === "api" || name === "assets"))
            ) {
                const folder = originals.get(child.document)?.source?.split("/").at(-2) ?? "Pages";
                const base = folder.replace(/^_+/, "") || "Pages";
                name = base;
                for (
                    let n = 2;
                    siblings.has(name) || used.has(name) || name === "api" || name === "assets";
                    ++n
                )
                    name = `${base} ${n}`;
                child.document = { title: name, url: "", children: [{ document: child.document }] };
            }
            used.add(name);
            index(child.document, `${path}/${encodeURIComponent(name)}`);
        }
    };
    index(root, "");
    for (const [node, page] of originals) {
        if (!page.destination) continue;
        if (/^https?:\/\//i.test(page.destination)) node.url = page.destination;
        else {
            const url = new URL(page.destination, "https://dooc.invalid");
            const path = routes.get(url.pathname);
            if (path) node.url = path + url.search + url.hash;
        }
    }
    const subformats = content.subformats
        .filter((config) => selection.files.has(config.schema))
        .map((config) => ({
            ...config,
            ...(config.files
                ? { files: config.files.filter((file) => selection.files.has(file)) }
                : {}),
        }));
    const skills = [
        ...new Set(
            [...selection.pages, ...selection.references].flatMap(
                (page) => content.parts[page.id]?.skills ?? [],
            ),
        ),
    ];
    return stringify(
        {
            system: {
                default_lang: content.language,
                ...(skills.length ? { skills } : {}),
                ...(content.accentColor ? { accent_color: content.accentColor } : {}),
                ...(content.themes ? { themes: content.themes } : {}),
            },
            document: { ...root, sidebar: { title: { [content.language]: root.title } } },
            ...(subformats.length ? { json_subformats: subformats } : {}),
        },
        { lineWidth: 0 },
    );
}
