import { type ChangeObject, diffArrays, type StructuredPatchHunk } from "diff";

/** Half-open UTF-16 source offsets. Line and column numbers start at one. */
export interface EditRange {
    start: number;
    end: number;
    line: number;
    column: number;
    text: string;
}

export interface DocumentEdit {
    kind: "insert" | "delete" | "replace";
    from: EditRange;
    to: EditRange;
    coarse?: true;
}

// Read the exact source, including CRLF and the presence or absence of a final newline.
const lineReader = (source: string) => {
    let line = 1;
    let offset = 0;
    const seek = (target: number) => {
        while (line < target && offset < source.length) {
            const end = source.indexOf("\n", offset);
            offset = end < 0 ? source.length : end + 1;
            line++;
        }
        return offset;
    };
    return (first: number, last: number): EditRange => {
        const start = seek(first);
        const end = seek(last);
        return { start, end, line: first, column: 1, text: source.slice(start, end) };
    };
};

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const tokens = (text: string) => Array.from(graphemes.segment(text), (item) => item.segment);

// With two equally good alignments, prefer "blue " over "lue b" in "blue bike" → "bike".
// Move only matching whole graphemes between the adjacent unchanged runs.
const alignWords = (parts: ChangeObject<string[]>[]) => {
    for (const [i, part] of parts.entries()) {
        if (!part.added && !part.removed) continue;
        const left = parts[i - 1];
        const right = parts[i + 1];
        if (!left || left.added || left.removed || !right || right.added || right.removed) continue;
        const boundary = part.value.findLastIndex((token) => /^[ \t]$/.test(token));
        if (boundary < 0 || boundary === part.value.length - 1) continue;
        const shared = part.value.slice(boundary + 1);
        const first = left.value.length - shared.length;
        if (first < 0 || (first && !/\s/.test(left.value[first - 1] ?? ""))) continue;
        if (!shared.every((token, index) => left.value[first + index] === token)) continue;
        left.value.length = first;
        right.value.unshift(...shared);
        part.value = [...shared, ...part.value.slice(0, boundary + 1)];
    }
};

const rangeReader = (range: EditRange) => {
    let { start, line, column } = range;
    return (length: number): EditRange => {
        const offset = start - range.start;
        const text = range.text.slice(offset, offset + length);
        const result = { start, end: start + length, line, column, text };
        start += length;
        column += length;
        for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
            line++;
            column = length - i;
        }
        return result;
    };
};

const refine = (from: EditRange, to: EditRange, edits: DocumentEdit[]) => {
    if (!from.text || !to.text) {
        edits.push({ kind: from.text ? "delete" : "insert", from, to });
        return;
    }
    // Bound the additional work for minified files and large rewrites. The full
    // replacement still describes every changed byte if refinement is too costly.
    const parts =
        from.text.length + to.text.length <= 32768
            ? diffArrays(tokens(from.text), tokens(to.text), { maxEditLength: 512 })
            : undefined;
    if (!parts) {
        edits.push({ kind: "replace", from, to, coarse: true });
        return;
    }
    alignWords(parts);
    const before = rangeReader(from);
    const after = rangeReader(to);
    let removed = 0;
    let added = 0;
    const emit = () => {
        if (!removed && !added) return;
        edits.push({
            kind: !removed ? "insert" : !added ? "delete" : "replace",
            from: before(removed),
            to: after(added),
        });
        removed = added = 0;
    };
    for (const part of parts) {
        const length = part.value.join("").length;
        if (part.removed) removed += length;
        else if (part.added) added += length;
        else {
            emit();
            before(length);
            after(length);
        }
    }
    emit();
};

/** Refine only neighboring deletions and insertions. Unchanged lines remain alignment anchors. */
export const documentEdits = (left: string, right: string, hunks: StructuredPatchHunk[]) => {
    const oldRange = lineReader(left);
    const newRange = lineReader(right);
    const edits: DocumentEdit[] = [];
    for (const hunk of hunks) {
        let oldLine = hunk.oldStart;
        let newLine = hunk.newStart;
        let oldFirst = oldLine;
        let newFirst = newLine;
        const flush = () => {
            if (oldFirst === oldLine && newFirst === newLine) return;
            const from = oldRange(oldFirst, oldLine);
            const to = newRange(newFirst, newLine);
            refine(from, to, edits);
        };
        for (const entry of hunk.lines) {
            if (entry.startsWith("-")) oldLine++;
            else if (entry.startsWith("+")) newLine++;
            else if (entry.startsWith(" ")) {
                flush();
                oldFirst = ++oldLine;
                newFirst = ++newLine;
            }
        }
        flush();
    }
    return edits;
};
