import { compute, EngineError, validateIndices } from "./compute.js";

export interface SourceEdit {
    from: number;
    to: number;
    text: string;
}

function boundary(source: string, at: number) {
    if (
        (source.charCodeAt(at) & 0xfc00) === 0xdc00 &&
        (source.charCodeAt(at - 1) & 0xfc00) === 0xd800
    )
        throw new EngineError("position", "Edit splits a surrogate pair");
    return at;
}

/** Resolve destinations and policy before calling this pure operation. */
export function applySourceEdits(source: string, changes: SourceEdit[]) {
    if (!changes.length) return source;
    const ranges = changes.map(({ from, to }) => [boundary(source, from), boundary(source, to)]);
    const order = compute<number[]>(
        "edits",
        { length: source.length, changes: ranges },
        undefined,
        (items) => {
            if (items.length !== changes.length)
                throw new EngineError("response", "Incomplete edit order");
            validateIndices(items, changes.length);
        },
    );
    const result: string[] = [];
    let cursor = 0;
    for (const index of order) {
        const { from, to, text } = changes[index] as SourceEdit;
        result.push(source.slice(cursor, from), text);
        cursor = to;
    }
    result.push(source.slice(cursor));
    return result.join("");
}
