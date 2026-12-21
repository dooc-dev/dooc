// SoT for URL / id resolution logic (browser-safe, no node dependencies). Consumers resolve docs
// through here and never build paths themselves — a consumer is a display-only wrapper, and this
// package owns routing.
//
// Page URLs follow the manifest hierarchy, independently of source folders.
// Body links reference source files, and heading fragments stay separate.

import { compute, EngineError, engineEnabled, validateIndices } from "./compute.js";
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

const buildRoutes = <D extends DocRef>(docs: readonly D[], bulk: boolean) => {
    const byId = new Map<string, D>();
    const children = new Map<string | undefined, D[]>();
    for (const doc of docs) {
        byId.set(doc.id, doc);
        const siblings = children.get(doc.parent) ?? [];
        siblings.push(doc);
        children.set(doc.parent, siblings);
    }

    // Single-link helpers do not need to materialize the entire route index.
    const planned =
        bulk && docs.length && engineEnabled("routes")
            ? compute<Route[]>(
                  "routes",
                  docs.map((doc) => ({
                      id: doc.id,
                      parent: doc.parent,
                      segment: doc.root ? undefined : routeSegment(doc),
                  })),
                  undefined,
                  (routes) => {
                      for (const route of routes) {
                          if (
                              typeof route?.path !== "string" ||
                              typeof route.ambiguous !== "boolean"
                          )
                              throw new EngineError("response", "Invalid route");
                          validateIndices(route.parents, docs.length);
                      }
                  },
              )
            : undefined;
    const paths = planned && new Map(docs.map((doc, i) => [doc.id, planned[i] as Route]));

    /** Ancestors (ordered top level → parent, excluding self). For breadcrumbs. */
    const ancestors = (id: string): D[] => {
        const route = paths?.get(id);
        if (route) return route.parents.map((index) => docs[index] as D);
        const out: D[] = [];
        const seen = new Set<string>([id]);
        for (let p = byId.get(id)?.parent; p != null && !seen.has(p); p = byId.get(p)?.parent) {
            seen.add(p);
            const d = byId.get(p);
            if (!d) {
                break;
            }
            out.unshift(d);
        }
        return out;
    };

    /** File stems and declared views form the URL segments; legacy IDs keep their authored names. */
    const path = (id: string): string => {
        const route = paths?.get(id);
        if (route) return route.path;
        const doc: DocRef = byId.get(id) ?? { id };
        return `/${[...ancestors(id), doc]
            .filter((item) => !item.root)
            .map(routeSegment)
            .join("/")}`;
    };

    /** Only unambiguous hierarchy paths resolve, including local redirect targets. */
    let byPath: Map<string, string | undefined> | undefined;
    const resolve = (value: string): string | undefined => {
        if (!byPath) {
            byPath = new Map();
            for (const { id } of docs) {
                const route = path(id);
                byPath.set(
                    route,
                    (paths?.get(id)?.ambiguous ?? byPath.has(route)) ? undefined : id,
                );
            }
        }
        return byPath.get(value);
    };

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

/** Share lookups while rendering or validating one snapshot of the manifest. */
export const documentRoutes = <D extends DocRef>(docs: readonly D[]) => buildRoutes(docs, true);

export const ancestorsOf = <D extends DocRef>(docs: readonly D[], id: string): D[] =>
    buildRoutes(docs, false).ancestors(id);

export const docPath = (docs: readonly DocRef[], id: string): string =>
    buildRoutes(docs, false).path(id);

export const docHref = (docs: readonly DocRef[], id: string, inline = false): string =>
    buildRoutes(docs, false).href(id, inline);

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
