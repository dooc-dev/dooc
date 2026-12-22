// Shared by browser-safe semantic parsers and the compiler's filesystem host.
// Never retain document values beyond the current synchronous read.
let scope: Map<string, unknown> | undefined;

export function withReadScope<T>(read: () => T): T {
    if (scope) return read();
    scope = new Map();
    try {
        return read();
    } finally {
        scope = undefined;
    }
}

export function withinRead<T>(key: string, read: () => T): T {
    if (!scope) return read();
    if (!scope.has(key)) scope.set(key, read());
    return scope.get(key) as T;
}

/** Prime distinct short sources for the same read. On automatic fallback,
 * leave unfilled entries for their usual single-source reader. */
export function prepareSources<T>(
    sources: readonly string[],
    key: (source: string) => string,
    eligible: (source: string) => boolean,
    decode: (batch: string[]) => T[] | undefined,
) {
    if (!scope || sources.length < 2) return;
    const cache = scope;
    const batch: string[] = [];
    let units = 0;
    const flush = () => {
        if (!batch.length) return;
        const rows = decode(batch);
        if (rows) for (const [i, source] of batch.entries()) cache.set(key(source), rows[i]);
        units = batch.length = 0;
    };
    const limit = 32 << 10;
    for (const source of new Set(sources)) {
        if (source.length > limit || cache.has(key(source)) || !eligible(source)) continue;
        if (batch.length === 128 || units + source.length > limit) flush();
        batch.push(source);
        units += source.length;
    }
    flush();
}
