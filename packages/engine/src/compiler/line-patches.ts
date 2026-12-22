import { type StructuredPatchHunk, structuredPatch } from "diff";
import { compute, EngineError, engineEnabled } from "../core/compute.js";

// Limit the quadratic worst case of the shortest edit search. Files outside
// these bounds keep the existing timed algorithm, including its diagnostic.
const maxLines = 1024;
const maxUnits = 1 << 20;

function lineCount(text: string) {
    let count = 0;
    for (let offset = 0; offset < text.length && count <= maxLines; ) {
        count++;
        const lf = text.indexOf("\n", offset);
        if (lf < 0) break;
        offset = lf + 1;
    }
    return count;
}

interface Request {
    from: string | null;
    to: string | null;
    left: string;
    right: string;
    complete: (hunks: StructuredPatchHunk[]) => void;
}

function portable(request: Request) {
    const { from, to, left, right } = request;
    const patch = structuredPatch(
        from ?? "/dev/null",
        to ?? "/dev/null",
        left,
        right,
        undefined,
        undefined,
        { context: 3, timeout: 3000 },
    );
    if (!patch) throw new Error(`Text comparison timed out: ${from ?? to}`);
    request.complete(patch.hunks);
}

/** Hold at most one bounded batch. Results belong to this comparison only. */
export function linePatches() {
    const pending: Request[] = [];
    let lines = 0;
    let units = 0;
    function flush() {
        if (!pending.length) return;
        const results = compute<StructuredPatchHunk[][]>(
            "patches",
            pending.map(({ left, right }) => [left, right]),
            undefined,
            (rows) => {
                if (!rows.every(Array.isArray))
                    throw new EngineError("response", "Invalid patch batch");
            },
        );
        for (const [index, item] of pending.entries()) {
            const result = results?.[index];
            if (result) item.complete(result);
            else portable(item);
        }
        pending.length = 0;
        units = lines = 0;
    }

    function add(
        from: string | null,
        to: string | null,
        left: string,
        right: string,
        complete: Request["complete"],
    ) {
        const request: Request = { from, to, left, right, complete };
        const length = left.length + right.length;
        const count =
            engineEnabled("patches") && length <= maxUnits
                ? lineCount(left) + lineCount(right)
                : maxLines + 1;
        if (count > maxLines) {
            flush();
            portable(request);
        } else {
            if (units + length > maxUnits || lines + count > 4 * maxLines || pending.length >= 128)
                flush();
            pending.push(request);
            lines += count;
            units += length;
        }
    }
    return { add, flush };
}
