import { compute, EngineError, engineEnabled } from "./compute.js";

export interface SourceEdit {
    from: number;
    to: number;
    text: string;
}

/** Resolve destinations and policy before calling this pure operation. */
export function applySourceEdits(source: string, changes: SourceEdit[]) {
    if (!changes.length) return source;
    // Large embedded assets can exceed the wire budget after JSON escaping.
    // An editor may also temporarily contain an unpaired UTF-16 surrogate.
    if (
        engineEnabled("edits") &&
        changes.length <= 100_000 &&
        changes.reduce((size, edit) => size + edit.text.length, source.length) <= 1 << 20 &&
        !/[\uD800-\uDFFF]/u.test(source) &&
        changes.every(({ text }) => !/[\uD800-\uDFFF]/u.test(text))
    ) {
        const result = compute<string[]>("edits", { source, changes }, undefined, (items) => {
            if (items.length !== 1 || typeof items[0] !== "string")
                throw new EngineError("response", "Invalid replacement result");
        });
        if (result) return result[0] as string;
    }
    for (const change of changes.sort((a, b) => b.from - a.from))
        source = source.slice(0, change.from) + change.text + source.slice(change.to);
    return source;
}
