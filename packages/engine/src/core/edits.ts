import { compute, EngineError } from "./compute.js";

export interface SourceEdit {
    from: number;
    to: number;
    text: string;
}

/** Resolve destinations and policy before calling this pure operation. */
export function applySourceEdits(source: string, changes: SourceEdit[]) {
    if (!changes.length) return source;
    const result = compute<string[]>("edits", { source, changes }, undefined, (items) => {
        if (items.length !== 1 || typeof items[0] !== "string")
            throw new EngineError("response", "Invalid replacement result");
    });
    return result[0] as string;
}
