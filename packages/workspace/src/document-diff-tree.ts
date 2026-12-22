import { diffArrays } from "diff";
import type { DiffSnapshot } from "../../engine/src/compiler/document-diff.js";
import { flattenTree, isContentPage, pageUrlKind } from "../../engine/src/core/content-metadata.js";
import { docFile, docIconFile } from "../../engine/src/core/files.js";

export interface ReviewPage {
    title: string;
    sidebarTitle?: string;
    reference: string;
    field: string;
    file?: string;
    icon?: string;
    hash?: string;
    iconHash?: string;
    parent?: ReviewPage;
    children: ReviewPage[];
}

export interface ReviewRow {
    page: ReviewPage;
    old?: ReviewPage;
    current?: ReviewPage;
    status: "unchanged" | "added" | "modified" | "deleted" | "moved-from" | "moved-to";
    previousLocation: boolean;
    relocated: boolean;
    children: ReviewRow[];
}

const pagesOf = ({ manifest, files }: DiffSnapshot) => {
    const root: ReviewPage = {
        title: manifest.title ?? "Contents",
        reference: "",
        field: "url",
        children: [],
    };
    const nodes = new Map<string, ReviewPage>();
    for (const node of flattenTree(manifest.tree)) {
        const file = isContentPage(node)
            ? docFile(node.id, manifest.files)
            : node.url && pageUrlKind(node.url) === "file"
              ? node.url
              : undefined;
        const reference =
            node.resolved?.origin ??
            file ??
            node.library ??
            node.format ??
            node.subformat ??
            node.url ??
            "";
        const title =
            node.title ?? file?.split("/").pop()?.replace(/\.md$/i, "") ?? node.name ?? root.title;
        const defaultIcon = docIconFile(node.id, manifest.files);
        const icon =
            (node.root ? manifest.icon : manifest.files?.icons?.[node.id]) ??
            (files.has(defaultIcon) ? defaultIcon : undefined);
        const field = node.library
            ? "library"
            : node.format
              ? "format"
              : node.subformat
                ? "subformat"
                : "url";
        const page: ReviewPage = node.root ? root : { title, reference, field, children: [] };
        Object.assign(page, {
            title,
            reference,
            field,
            file,
            icon,
            hash: file && files.get(file)?.hash,
            iconHash: icon && files.get(icon)?.hash,
        });
        if (node.root) page.sidebarTitle = manifest.title ?? title;
        else {
            page.parent = (node.parent && nodes.get(node.parent)) || root;
            page.parent.children.push(page);
        }
        nodes.set(node.id, page);
    }
    return { root, pages: [...nodes.values()].filter((page) => page !== root) };
};

// A repeated target can identify a page within its branch, but cannot by itself prove a move.
const uniqueBy = (pages: ReviewPage[], key: (page: ReviewPage) => string) => {
    const result = new Map<string, ReviewPage | null>();
    for (const page of pages) {
        const value = key(page);
        if (value) result.set(value, result.has(value) ? null : page);
    }
    return result;
};

export const compareSidebar = (before: DiffSnapshot, after: DiffSnapshot): ReviewRow => {
    const left = pagesOf(before);
    const right = pagesOf(after);
    const next = new Map<ReviewPage, ReviewPage>([[left.root, right.root]]);
    const prior = new Map<ReviewPage, ReviewPage>([[right.root, left.root]]);
    const match = (a: ReviewPage, b: ReviewPage) => {
        next.set(a, b);
        prior.set(b, a);
    };
    const matchBy = (a: ReviewPage[], b: ReviewPage[], key: (page: ReviewPage) => string) => {
        const targets = uniqueBy(b, key);
        for (const [value, old] of uniqueBy(a, key)) {
            const current = targets.get(value);
            if (old && current && !next.has(old) && !prior.has(current)) match(old, current);
        }
    };
    const reference = (page: ReviewPage) =>
        page.reference === "redirect:first" || !page.reference
            ? ""
            : `${page.field}:${page.reference}`;
    matchBy(left.pages, right.pages, reference);
    // Map iteration also visits folder pairs identified while walking their parents.
    for (const [a, b] of next) {
        const old = a.children.filter((page) => !next.has(page));
        const current = b.children.filter((page) => !prior.has(page));
        matchBy(old, current, reference);
        matchBy(old, current, (page) => page.title);
        for (const folder of old.filter((page) => !page.reference && !next.has(page))) {
            const parents = new Set(
                folder.children.map((child) => next.get(child)?.parent).filter(Boolean),
            );
            const candidate = [...parents][0];
            if (
                parents.size === 1 &&
                candidate?.parent === b &&
                !candidate.reference &&
                !prior.has(candidate) &&
                candidate.children.every(
                    (child) => !prior.has(child) || prior.get(child)?.parent === folder,
                )
            )
                match(folder, candidate);
        }
    }
    const stable = new Set<ReviewPage>([right.root]);
    for (const [a, b] of next) {
        const old = a.children.flatMap((child) => {
            const paired = next.get(child);
            return paired?.parent === b ? [paired] : [];
        });
        const current = b.children.filter((child) => prior.get(child)?.parent === a);
        for (const part of diffArrays(old, current))
            if (!part.added && !part.removed) for (const child of part.value) stable.add(child);
    }
    const row = (page: ReviewPage, previous = false): ReviewRow => {
        const old = previous ? page : prior.get(page);
        const current = previous ? next.get(page) : page;
        const previousLocation = previous && !!current;
        const edited =
            old &&
            current &&
            (old.title !== current.title ||
                old.sidebarTitle !== current.sidebarTitle ||
                old.field !== current.field ||
                old.reference !== current.reference ||
                old.file !== current.file ||
                old.hash !== current.hash ||
                old.icon !== current.icon ||
                old.iconHash !== current.iconHash);
        const status = !old
            ? "added"
            : !current
              ? "deleted"
              : previousLocation
                ? edited
                    ? "deleted"
                    : "moved-from"
                : edited
                  ? "modified"
                  : stable.has(current)
                    ? "unchanged"
                    : "moved-to";
        const children: ReviewRow[] = [];
        if (!previousLocation) {
            // Insert departures at their old sibling anchors while keeping the current sidebar order.
            const departures = new Map<ReviewPage | undefined, ReviewRow[]>();
            let anchor: ReviewPage | undefined;
            for (const child of [...(old?.children ?? [])].reverse()) {
                const paired = next.get(child);
                if (current && paired?.parent === current && stable.has(paired)) {
                    anchor = paired;
                } else {
                    const group = departures.get(anchor) ?? [];
                    group.push(row(child, true));
                    departures.set(anchor, group);
                }
            }
            for (const child of current?.children ?? []) {
                children.push(...(departures.get(child) ?? []).reverse(), row(child));
            }
            children.push(...(departures.get(undefined) ?? []).reverse());
        }
        return {
            old,
            current,
            previousLocation,
            page,
            relocated: !!old && !!current && !stable.has(current),
            status,
            children,
        };
    };
    return row(right.root);
};
