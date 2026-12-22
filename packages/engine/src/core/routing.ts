// SoT for URL / id resolution logic (browser-safe, no node dependencies). Consumers resolve docs
// through here and never build paths themselves — a consumer is a display-only wrapper, and this
// package owns routing.
//
// Page URLs follow the manifest hierarchy, independently of source folders.
// Body links reference source files, and heading fragments stay separate.

import { compute, EngineError, loadedEngine, validateIndices } from "./compute.js";
import { isDocId, pageUrlKind } from "./content-metadata.js";
import type { CompiledDoc } from "./content-types.js";
import { fileDocumentId, localFile } from "./files.js";
import { parseFileReference } from "./textfile.js";

/** The minimal doc reference routing needs (a shape CompiledDoc satisfies). */
export type DocRef = Pick<
    CompiledDoc,
    "id" | "parent" | "library" | "format" | "url" | "root" | "name" | "origin"
> & {
    file?: string;
    sourceFile?: string;
    subformat?: string | { ext: string };
};

export const subformatSchemaPath = (ext: string): string =>
    `/_files/schema/${encodeURIComponent(ext)}`;

/** Parse `<docId>` (leading/trailing `/` are ignored). undefined if the shape differs. */
export const parseRoutePath = (path: string): string | undefined => {
    const seg = path.split("/").filter((s) => s !== "");
    const [id] = seg;
    return id != null && seg.length === 1 && isDocId(id) ? id : undefined;
};

/** Authored links navigate to references; they cannot execute code or launch other protocols. */
export const isReferenceUrl = (url: string): boolean => {
    try {
        return ["http:", "https:", "mailto:"].includes(
            new URL(url, "https://dooc.invalid/").protocol,
        );
    } catch {
        return false;
    }
};

/** Document links use paths relative to the docs root and optional heading fragments. */
export const parseDocLink = (url: string): { file: string; fragment: string } | undefined => {
    if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(url)) return undefined;
    const path = url.split(/[?#]/)[0] ?? "";
    let decoded: string;
    try {
        decoded = decodeURIComponent(path);
    } catch {
        throw new Error("Invalid file link encoding");
    }
    if (!decoded.toLowerCase().endsWith(".md")) return undefined;
    const ref = parseFileReference(url);
    const file = ref.file.replace(/^(\.\/)+/, "");
    if (!localFile(file)) throw new Error("Document links require a file inside the docs root");
    return { file, fragment: ref.range?.slice(1) ?? "" };
};

/** Docs directly under parent (keeps input order = manifest order). parent omitted = top level. */
export const childrenOf = <D extends DocRef>(docs: readonly D[], parent?: string): D[] =>
    docs.filter((d) => d.parent === parent);

/** DOM anchor id for a heading — namespaced by doc id. */
export const headingAnchor = (docId: string, slug: string): string => `${docId}__${slug}`;

function routeSegment(item: DocRef): string {
    const file = item.sourceFile ?? item.file;
    const name =
        item.name ??
        item.library ??
        item.format ??
        (typeof item.subformat === "string" ? item.subformat : item.subformat?.ext) ??
        (file && fileDocumentId(file) === item.id
            ? file.slice(file.lastIndexOf("/") + 1, -3)
            : item.id);
    return encodeURIComponent(name);
}

interface Route {
    path: string;
    parents: number[];
    ambiguous: boolean;
}

interface Page {
    id: string;
    parent?: string;
    segment?: string;
}

// Renderers may ask for individual paths repeatedly. Cache only the Rust
// plan, never the caller's maps, redirect decisions or document objects.
const plans = new WeakMap<
    readonly DocRef[],
    {
        engine: ReturnType<typeof loadedEngine>;
        pages: Page[];
        routes: Route[];
    }
>();

function planRoutes(docs: readonly DocRef[]) {
    if (!docs.length) return [];
    const pages = docs.map((doc) => ({
        id: doc.id,
        parent: doc.parent,
        segment: doc.root ? undefined : routeSegment(doc),
    }));
    const cached = plans.get(docs);
    if (
        cached &&
        cached.engine === loadedEngine() &&
        cached.pages.length === pages.length &&
        cached.pages.every(({ id, parent, segment }, i) => {
            const page = pages[i] as Page;
            return page.id === id && page.parent === parent && page.segment === segment;
        })
    )
        return cached.routes;
    const routes = compute<Route[]>("routes", pages, undefined, (items) => {
        for (const route of items) {
            if (typeof route?.path !== "string" || typeof route.ambiguous !== "boolean")
                throw new EngineError("response", "Invalid route");
            validateIndices(route.parents, docs.length);
        }
    });
    plans.set(docs, { engine: loadedEngine(), pages, routes });
    return routes;
}

/** Build one immutable route index per manifest snapshot. */
export const documentRoutes = <D extends DocRef>(docs: readonly D[]) => {
    const byId = new Map<string, D>();
    const children = new Map<string | undefined, D[]>();
    for (const doc of docs) {
        byId.set(doc.id, doc);
        const siblings = children.get(doc.parent) ?? [];
        siblings.push(doc);
        children.set(doc.parent, siblings);
    }

    const planned = planRoutes(docs);
    const paths = new Map(docs.map((doc, i) => [doc.id, planned[i] as Route]));
    const byPath = new Map<string, string>();
    for (const [id, route] of paths) if (!route.ambiguous) byPath.set(route.path, id);

    const ancestors = (id: string): D[] =>
        paths.get(id)?.parents.map((index) => docs[index] as D) ?? [];
    const path = (id: string): string => paths.get(id)?.path ?? `/${routeSegment({ id })}`;
    const resolve = (value: string): string | undefined => byPath.get(value);

    /** Navigation targets share routing in the server, editor and standalone reader. */
    const resolveHref = (id: string, inline = false): string => {
        const seen = new Set<string>();
        const parameters = new URLSearchParams();
        let fragment = "";
        const destination = (path: string): string =>
            `${path}${parameters.size ? `?${parameters}` : ""}${fragment}`;
        let target = id;
        for (;;) {
            if (seen.has(target)) throw new Error(`Circular document redirect: ${path(target)}`);
            seen.add(target);
            const doc = byId.get(target);
            if (doc?.url === "redirect:first") {
                const child = children.get(target)?.[0];
                if (!child) throw new Error(`redirect:first requires a child: ${path(target)}`);
                target = child.id;
                continue;
            }
            if (doc?.url && pageUrlKind(doc.url) === "link") {
                if (doc.url.startsWith("/")) {
                    const url = new URL(doc.url, "https://dooc.invalid");
                    for (const [key, value] of url.searchParams)
                        if (!parameters.has(key)) parameters.set(key, value);
                    fragment ||= url.hash;
                    const next = resolve(url.pathname);
                    if (next) {
                        target = next;
                        continue;
                    }
                    return destination(url.pathname);
                }
                return inline ? destination(path(target)) : doc.url;
            }
            return destination(path(target));
        }
    };

    const href = (id: string, inline = false): string => {
        try {
            return resolveHref(id, inline);
        } catch {
            return path(id);
        }
    };

    return { byId, children, ancestors, path, resolve, href, resolveHref };
};

export const ancestorsOf = <D extends DocRef>(docs: readonly D[], id: string): D[] =>
    documentRoutes(docs).ancestors(id);

export const docPath = (docs: readonly DocRef[], id: string): string =>
    documentRoutes(docs).path(id);

export const docHref = (docs: readonly DocRef[], id: string, inline = false): string =>
    documentRoutes(docs).href(id, inline);

export const resolveDocPath = (docs: readonly DocRef[], path: string): string | undefined =>
    documentRoutes(docs).resolve(path);

/** Reject ambiguous page URLs and roots used by the application's own routes. */
export const documentPathErrors = (docs: readonly DocRef[]): string[] => {
    const routes = documentRoutes(docs);
    const paths = new Set<string>();
    const errors: string[] = [];
    for (const doc of docs) {
        const path = routes.path(doc.id);
        if (/^\/(?:_|(?:api|assets)(?:\/|$))/.test(path))
            errors.push(`Reserved page path: ${path}. Rename the page or place it under a parent.`);
        if (paths.has(path)) errors.push(`Duplicate page path: ${path}`);
        paths.add(path);
        try {
            routes.resolveHref(doc.id);
        } catch (error) {
            errors.push(error instanceof Error ? error.message : String(error));
        }
    }
    return errors;
};
