import { engineEnabled, selectRows } from "../core/compute.js";
import { createFileCache } from "./file-cache.js";

type Identity = [file: string, origin: string | null];

/** A compiler owns its parse cache. A changed outline can reuse an unchanged
 * source and translation only when the source's manifest base still matches.
 * File reads and all checks against other documents run on every revision.
 */
export function createPageCache<T>() {
    type Entry = { origin: string | null; cache: ReturnType<typeof createFileCache<T>> };
    let entries = new Map<string, Entry>();
    let policy = "";
    let outline = "";

    return (pages: Identity[], settings: string) => {
        const signature = JSON.stringify(pages);
        if (settings !== policy || !pages.length || !entries.size) {
            entries = new Map();
        } else if (signature !== outline) {
            const prior = [...entries];
            const keep = engineEnabled("retainSources")
                ? selectRows("retainSources", prior, {
                      previous: prior.map(([file, entry]) => [file, entry.origin]),
                      current: pages,
                  })
                : undefined;
            if (keep) entries = new Map(keep);
            else {
                const active = new Map(pages);
                entries = new Map(
                    prior.filter(([file, entry]) => active.get(file) === entry.origin),
                );
            }
        }
        policy = settings;
        outline = signature;

        // Lazy links from an older compile must not put a retired source into
        // the cache for a newer outline.
        const revision = entries;
        return (file: string, origin: string | null) => {
            let entry = revision.get(file);
            if (!entry || entry.origin !== origin) {
                entry = { origin, cache: createFileCache<T>() };
                revision.set(file, entry);
            }
            return entry.cache;
        };
    };
}
