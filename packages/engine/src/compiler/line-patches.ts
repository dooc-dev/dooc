import type { StructuredPatchHunk } from "diff";
import { compute, EngineError } from "../core/compute.js";

interface Request {
    file: string | null;
    lines: string[];
    pair: [number[], number[]];
    complete: (hunks: StructuredPatchHunk[]) => void;
}

interface Hunk extends Omit<StructuredPatchHunk, "lines"> {
    markers: string;
}

// Intern complete lines, including the original line terminators. Long lines
// and incomplete UTF-16 stay local, even for files larger than one Wasm frame.
function sourceLines(source: string, ids: Map<string, number>, lines: string[]) {
    const result: number[] = [];
    for (let start = 0; start < source.length; ) {
        const lf = source.indexOf("\n", start);
        const end = lf === -1 ? source.length : lf + 1;
        const text = source.slice(start, end);
        let id = ids.get(text);
        if (id === undefined) {
            id = lines.length;
            ids.set(text, id);
            lines.push(text);
        }
        result.push(id);
        start = end;
    }
    return result;
}

function materialize(
    { lines, pair: [old, next] }: Request,
    { markers, ...hunk }: Hunk,
): StructuredPatchHunk {
    let a = hunk.oldStart - 1;
    let b = hunk.newStart - 1;
    const result: string[] = [];
    for (const marker of markers) {
        const id = marker === "+" ? next[b] : old[a];
        if (id === undefined || (marker === " " && id !== next[b]) || !" +-".includes(marker))
            throw new EngineError("response", "Invalid patch marker");
        const line = lines[id] as string;
        if (line.endsWith("\n")) result.push(marker + line.slice(0, -1));
        else result.push(marker + line, "\\ No newline at end of file");
        if (marker !== "+") a++;
        if (marker !== "-") b++;
    }
    if (a + 1 !== hunk.oldStart + hunk.oldLines || b + 1 !== hunk.newStart + hunk.newLines)
        throw new EngineError("response", "Invalid patch extent");
    return { ...hunk, lines: result };
}

/** Hold at most one bounded batch. Results belong to this comparison only. */
export function linePatches() {
    const pending: Request[] = [];
    let count = 0;
    function flush() {
        if (!pending.length) return;
        const results = compute<(Hunk[] | null)[]>(
            "patches",
            pending.map(({ pair }) => pair),
        );
        for (const [index, request] of pending.entries()) {
            const hunks = results[index];
            if (hunks === null) throw new Error(`Text comparison timed out: ${request.file}`);
            if (!Array.isArray(hunks)) throw new EngineError("response", "Invalid patch batch");
            request.complete(hunks.map((hunk) => materialize(request, hunk)));
        }
        pending.length = count = 0;
    }
    function add(
        from: string | null,
        to: string | null,
        left: string,
        right: string,
        complete: Request["complete"],
    ) {
        const ids = new Map<string, number>();
        const lines: string[] = [];
        const before = sourceLines(left, ids, lines);
        const after = sourceLines(right, ids, lines);
        const size = before.length + after.length;
        if (size + count > 4096 || pending.length >= 128) flush();
        pending.push({ file: from ?? to, lines, pair: [before, after], complete });
        count += size;
        if (count >= 4096) flush();
    }
    return { add, flush };
}
