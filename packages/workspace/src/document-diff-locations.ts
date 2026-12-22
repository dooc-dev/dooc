import type { DiffSnapshot } from "../../engine/src/compiler/document-diff.js";
import type { FileUse } from "../../engine/src/compiler/export.js";
import { matchesFormat } from "../../engine/src/core/format-collections.js";
import { fileFormat } from "../../engine/src/core/formats.js";
import type { ReviewPage } from "./document-diff-tree.js";

export interface ReviewLocation {
    page: ReviewPage;
    use?: FileUse;
}

/** Trace a dependency to its Reader placements, preserving separate uses on the same page. */
export const reviewLocations = (snapshot: DiffSnapshot, pages: ReviewPage[]) => {
    const incoming = new Map<string, FileUse[]>();
    for (const use of snapshot.uses ?? []) {
        const list = incoming.get(use.file) ?? [];
        list.push(use);
        incoming.set(use.file, list);
    }
    return (file: string | null): ReviewLocation[] => {
        if (!file) return [];
        const owners = new Map<string, FileUse[]>();
        // A document link is a location itself, but does not embed the target's dependencies.
        const pending = new Set([file]);
        for (const dependency of pending) {
            for (const use of incoming.get(dependency) ?? []) {
                if (use.kind === "link" && dependency !== file) continue;
                const list = owners.get(use.owner) ?? [];
                list.push(use);
                owners.set(use.owner, list);
                pending.add(use.owner);
            }
        }
        const locations: ReviewLocation[] = [];
        for (const page of pages) {
            const uses = page.file && owners.get(page.file);
            if (uses)
                for (const use of uses.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)))
                    locations.push({ page, use });
            if (
                (page.icon && pending.has(page.icon)) ||
                (page.field === "format" && matchesFormat(fileFormat(file), page.reference)) ||
                (page.field === "subformat" && fileFormat(file) === page.reference)
            )
                locations.push({ page });
        }
        return locations;
    };
};
