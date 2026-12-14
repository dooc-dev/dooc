import { isSeq, parseDocument } from "yaml";
import {
    type DocNode,
    findNode,
    flattenTree,
    isContentPage,
    pageUrlKind,
    serializeManifest,
} from "../core/content-metadata.js";
import { docFile, docIconFile } from "../core/files.js";
import { docPath, documentPathErrors } from "../core/routing.js";
import { managedFile, projectFiles, rebaseFileLinks, rewriteFileLinks } from "./files.js";
import {
    createHash,
    dirname,
    existsSync,
    join,
    lstatSync,
    randomUUID,
    readFileSync,
    realpathSync,
    renameSync,
    unlinkSync,
} from "./host.js";
import { ownsDocIcon } from "./icons.js";
import { assertNotIgnored } from "./ignored-files.js";
import { translationFile, translationFiles, translationLanguages } from "./locales.js";
import { manifestFile, readManifest, sourceOrigin } from "./manifest.js";
import type { OpError } from "./ops.js";
import { isRemoteSourceFile } from "./remote-manifests.js";
import { readTextfile, textfilePath, writeTextfile } from "./textfile.js";

type Scope = { ids: string[]; files: string[]; paths: string[] };
type RemovalPage = Scope & { id: string; parent?: string; title: string };
export type RemovalPreview = {
    revision: string;
    structure: string;
    hasChildren: boolean;
    entry: Scope;
    branch: Scope;
    pages: RemovalPage[];
};
export type RemovalOptions = {
    children?: "promote" | "remove";
    selected?: string[];
    files: "keep" | "delete" | string[];
    revision?: string;
    confirmation?: string;
    force?: boolean;
};
type CountedPaths = { count: number; paths: string[] };
export type RemovalSummary = {
    files: CountedPaths & { uncommittedChanges: CountedPaths };
    references: { count: number; entries: { id: string; title: string; path: string }[] };
    referencedBy: CountedPaths;
};
export type RemovalReview = { revision: string; confirmation: string; summary: RemovalSummary };
export type RemovalResult = {
    parent?: string;
    path: string;
    editorPath?: string;
    removed: Scope;
    moved: Record<string, string>;
    danglingRefs: number;
    summary?: RemovalSummary;
};

const error = (message: string, status: OpError["status"] = 409): OpError => ({
    error: message,
    status,
});

function inspect(root: string, id: string) {
    const file = manifestFile(root);
    const raw = existsSync(join(root, file)) ? readTextfile(root, file) : "";
    const manifest = readManifest(root);
    if (manifest.errors.length) return error(manifest.errors.join(" / "));
    const entries = flattenTree(manifest.tree);
    const node = findNode(manifest.tree, id);
    if (!node)
        return entries.some((entry) => entry.id === id)
            ? error("Edit the included document's own manifest to change its structure")
            : error("Sidebar entry not found", 404);
    if (node.root) return error("The root document cannot be removed");
    const langs = translationLanguages(root);
    const localSource = (entry: DocNode | (typeof entries)[number]) =>
        isContentPage(entry)
            ? docFile(entry.id, manifest.files)
            : entry.url && pageUrlKind(entry.url) === "file"
              ? entry.url
              : undefined;
    const assets = [
        manifest.icon,
        manifest.licence,
        manifest.gitignore,
        ...Object.values(manifest.themeIcons ?? {}),
        ...Object.values(manifest.files?.icons ?? {}),
        ...(manifest.includedAssets ?? []),
        ...(manifest.skills ?? []),
        ...(manifest.subformats ?? []).flatMap((format) => [
            format.icon,
            format.schema,
            ...(format.files ?? []),
        ]),
        ...[manifest.formats, ...Object.values(manifest.includedFormats ?? {})].flatMap(
            (settings) => Object.values(settings ?? {}).flatMap((format) => format.files ?? []),
        ),
    ];
    const protectedSources = (ids: Set<string>) =>
        new Set([
            ...assets,
            ...entries.filter((entry) => !ids.has(entry.id) || entry.origin).map(localSource),
        ]);
    const scope = (nodes: DocNode[], protectedSourcesOfBranch?: Set<string | undefined>): Scope => {
        const removed = flattenTree(nodes);
        const ids = new Set(removed.map((entry) => entry.id));
        const protectedFiles = protectedSourcesOfBranch ?? protectedSources(ids);
        const files = new Set<string>();
        for (const entry of removed) {
            if (entry.origin || entry.resolved) continue;
            const source = localSource(entry);
            const paths: string[] = [];
            if (
                source &&
                managedFile(source) &&
                !isRemoteSourceFile(source) &&
                !protectedFiles.has(source)
            ) {
                paths.push(source);
                if (isContentPage(entry))
                    paths.push(...langs.map((lang) => translationFile(source, lang)));
            }
            if (ownsDocIcon(entry.id, manifest)) paths.push(docIconFile(entry.id, manifest.files));
            for (const path of paths)
                if (!protectedFiles.has(path) && existsSync(join(root, path))) files.add(path);
        }
        return {
            ids: [...ids],
            files: [...files],
            paths: removed.map((entry) => docPath(entries, entry.id)),
        };
    };
    const entry = scope([{ ...node, children: [] }]);
    const branch = node.children.length ? scope([node]) : entry;
    const protectedFiles = protectedSources(new Set(branch.ids));
    const pages: RemovalPage[] = [];
    const nodes = new Map<string, DocNode>();
    const visit = (item: DocNode, parent?: string) => {
        nodes.set(item.id, item);
        pages.push({
            id: item.id,
            parent,
            title:
                item.title ??
                item.resolved?.title ??
                item.name ??
                localSource(item)?.split("/").pop()?.replace(/\.md$/, "") ??
                item.id,
            ...scope([{ ...item, children: [] }], protectedFiles),
        });
        for (const child of item.children) visit(child, item.id);
    };
    visit(node);
    const structure = createHash("sha256").update(raw).update(JSON.stringify(branch)).digest("hex");
    const hash = createHash("sha256").update(structure);
    for (const source of branch.files) {
        const path = textfilePath(root, source);
        if (!lstatSync(path).isFile() || path !== join(realpathSync(root), source))
            return error(`Expected a regular project file: ${source}`);
        hash.update(createHash("sha256").update(readFileSync(path)).digest("hex"));
    }
    return {
        file,
        raw,
        manifest,
        entries,
        node,
        nodes,
        scope,
        preview: {
            entry,
            branch,
            pages,
            structure,
            revision: hash.digest("hex"),
            hasChildren: !!node.children.length,
        },
    };
}

export function previewSidebarRemoval(root: string, id: string): RemovalPreview | OpError {
    try {
        const plan = inspect(root, id);
        return "error" in plan ? plan : plan.preview;
    } catch (cause) {
        return error(String(cause));
    }
}

function planRemoval(root: string, id: string, options: RemovalOptions, forReview = false) {
    try {
        const plan = inspect(root, id);
        if ("error" in plan) return plan;
        const { manifest, node, preview } = plan;
        if (options.selected === undefined && !options.children && node.children.length)
            return error("Choose what to do with the children of this entry");
        const selected = new Set(
            options.selected ?? (options.children === "remove" ? plan.nodes.keys() : [id]),
        );
        if (!selected.size || [...selected].some((key) => !plan.nodes.has(key)))
            return error("Select pages from the reviewed sidebar tree.", 400);
        const removed = plan.scope(
            [...plan.nodes.values()]
                .filter((item) => selected.has(item.id))
                .map((item) => ({ ...item, children: [] })),
        );
        const files = Array.isArray(options.files)
            ? [...new Set(options.files)]
            : options.files === "delete"
              ? removed.files
              : [];
        const eligible = new Set(removed.files);
        if (files.some((path) => !eligible.has(path)))
            return error("Select files from the reviewed sidebar tree.", 400);
        if (
            options.revision !== undefined &&
            preview.revision !== options.revision &&
            !((forReview || !files.length) && preview.structure === options.revision)
        )
            return error("The sidebar or its files changed. Review the removal again.");
        const retain = (nodes: DocNode[]): DocNode[] =>
            nodes.flatMap((item) => {
                const children = retain(item.children);
                return selected.has(item.id) ? children : [{ ...item, children }];
            });
        const next = retain(manifest.tree);
        const remaining = flattenTree(next);
        const issues = documentPathErrors(remaining);
        if (issues.length) return error(issues.join("\n"));
        const changes = new Map(files.map((path) => [path, `removed/${path}`]));
        const referencedBy = !files.length
            ? []
            : [
                  ...new Set([
                      ...projectFiles(root).map((file) => file.path),
                      ...translationFiles(root),
                  ]),
              ]
                  .filter((path) => /\.(md|callouth)$/.test(path) && !changes.has(path))
                  .filter((path) => {
                      const text = rebaseFileLinks(
                          readFileSync(textfilePath(root, path), "utf8"),
                          sourceOrigin(manifest, path),
                      );
                      return rewriteFileLinks(text, changes) !== text;
                  })
                  .sort();
        return { ...plan, selected, removed: { ...removed, files }, next, remaining, referencedBy };
    } catch (cause) {
        return error(cause instanceof Error ? cause.message : String(cause));
    }
}

function reviewOf(
    plan: Exclude<ReturnType<typeof planRemoval>, OpError>,
    changedTrackedFiles: ReadonlySet<string>,
): RemovalReview {
    const files = new Set(plan.removed.files);
    const entries = plan.preview.pages
        .filter((page) => plan.selected.has(page.id) && !page.files.some((path) => files.has(path)))
        .map((page) => ({ id: page.id, title: page.title, path: page.paths[0] ?? "" }));
    const counted = (paths: string[]): CountedPaths => ({ count: paths.length, paths });
    const summary = {
        files: {
            ...counted([...files]),
            uncommittedChanges: counted([...files].filter((file) => changedTrackedFiles.has(file))),
        },
        references: { count: entries.length, entries },
        referencedBy: counted(plan.referencedBy),
    };
    const revision = files.size ? plan.preview.revision : plan.preview.structure;
    const confirmation = createHash("sha256")
        .update(JSON.stringify([revision, plan.removed.ids, summary]))
        .digest("hex");
    return { revision, confirmation, summary };
}

export function reviewSidebarRemoval(
    root: string,
    id: string,
    options: RemovalOptions,
    changedTrackedFiles: ReadonlySet<string>,
): RemovalReview | OpError {
    const plan = planRemoval(root, id, options, true);
    return "error" in plan ? plan : reviewOf(plan, changedTrackedFiles);
}

export function removeSidebarEntry(
    root: string,
    id: string,
    options: RemovalOptions,
    changedTrackedFiles?: ReadonlySet<string>,
): RemovalResult | OpError {
    try {
        const plan = planRemoval(root, id, options);
        if ("error" in plan) return plan;
        const { manifest, file, raw, entries, selected, removed, next, remaining, referencedBy } =
            plan;
        const { files } = removed;
        const review = changedTrackedFiles && reviewOf(plan, changedTrackedFiles);
        if (options.confirmation !== undefined && options.confirmation !== review?.confirmation)
            return error("The deletion summary changed. Review the deletion again.");
        if (referencedBy.length && !options.force && options.confirmation === undefined)
            return {
                ...error("Other documents reference these files"),
                referencedBy: referencedBy.map((path) => path.replace(/^content\//, "")),
            };
        const parent = entries.find((entry) => entry.id === id)?.parent;
        const editor =
            remaining.find((entry) => entry.id === parent && isContentPage(entry)) ??
            remaining.find(isContentPage);
        const fallback =
            remaining.find(
                (entry) =>
                    entry.id === parent &&
                    (!entry.url || ["content", "index", "file"].includes(pageUrlKind(entry.url))),
            ) ??
            editor ??
            remaining.find((entry) => !entry.url || pageUrlKind(entry.url) === "index");
        const moved = Object.fromEntries(
            remaining.flatMap((entry) => {
                const before = docPath(entries, entry.id);
                const after = docPath(remaining, entry.id);
                return before === after ? [] : [[before, after]];
            }),
        );
        let yaml: string;
        if (manifest.format) {
            const doc = parseDocument(raw);
            const keys: (string | number)[] =
                manifest.format === "document" ? ["document", "children"] : ["center_contents"];
            const update = (siblings: DocNode[], path: (string | number)[]) => {
                const list = doc.getIn(path, true);
                if (!isSeq(list) || list.items.length !== siblings.length)
                    throw new Error("Sidebar entries changed");
                for (const [i, item] of [...siblings.entries()].reverse()) {
                    const children = [
                        ...path,
                        i,
                        ...(manifest.format === "document" ? ["document"] : []),
                        "children",
                    ];
                    if (item.children.length) update(item.children, children);
                    if (selected.has(item.id)) {
                        const kept = doc.getIn(children, true);
                        list.items.splice(i, 1, ...(isSeq(kept) ? kept.items : []));
                    }
                }
            };
            update(manifest.tree[0]?.root ? manifest.tree[0].children : manifest.tree, keys);
            yaml = doc.toString({ lineWidth: 0 });
        } else {
            for (const key of removed.ids)
                if (manifest.files) {
                    delete manifest.files.documents[key];
                    if (manifest.files.icons) delete manifest.files.icons[key];
                }
            yaml = serializeManifest(next, manifest);
        }
        const staged: [string, string][] = [];
        try {
            for (const source of files) {
                const path = textfilePath(root, source);
                assertNotIgnored(root, source);
                if (path !== join(realpathSync(root), source) || !lstatSync(path).isFile())
                    throw new Error(`Expected a regular project file: ${source}`);
                const temp = join(dirname(path), `.remove-${randomUUID()}.tmp`);
                renameSync(path, temp);
                staged.push([path, temp]);
            }
            if (!writeTextfile(root, file, yaml, raw))
                throw new Error("The manifest changed. Review the removal again.");
        } catch (cause) {
            for (const [path, temp] of staged.reverse()) renameSync(temp, path);
            throw cause;
        }
        for (const [, temp] of staged) unlinkSync(temp);
        return {
            parent,
            path: fallback ? docPath(remaining, fallback.id) : "/_manifest",
            editorPath: editor && docPath(remaining, editor.id),
            removed,
            moved,
            danglingRefs: referencedBy.length,
            ...(review && { summary: review.summary }),
        };
    } catch (cause) {
        return error(cause instanceof Error ? cause.message : String(cause));
    }
}
