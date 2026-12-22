import type { RootContent } from "mdast";
import { visit } from "unist-util-visit";
import type { DocumentEdit } from "../../engine/src/compiler/document-diff-edits.js";
import { escapeHtml as esc } from "../../engine/src/core/escape-html.js";

interface Mark {
    start: number;
    end: number;
    deleted?: string;
}

const words = new Intl.Segmenter(undefined, { granularity: "word" });

// A replacement can share isolated letters with the previous word. Interleaving its
// deleted letters with the new spelling would make the full view read as a third word.
const compactRewrites = (value: string, row: Mark[]) => {
    if (row.length < 2 || !row.some((mark) => mark.deleted)) return row;
    const segments = words.segment(value);
    const rewritten = new Set<number>();
    for (const mark of row) {
        if (!mark.deleted || /\s/.test(mark.deleted)) continue;
        const word = segments.containing(mark.start);
        if (word?.isWordLike && word.index < mark.start) rewritten.add(word.index);
    }
    if (!rewritten.size) return row;
    const result: Mark[] = [];
    for (const mark of row) {
        const previous = result.at(-1);
        const word = segments.containing(mark.start);
        if (
            previous &&
            word &&
            rewritten.has(word.index) &&
            previous.end > word.index &&
            !/\s/.test(mark.deleted ?? previous.deleted ?? "") &&
            (previous.start !== previous.end || mark.start !== mark.end)
        ) {
            previous.end = mark.end;
            previous.deleted = undefined;
        } else result.push(mark);
    }
    return result;
};

const editedText = (value: string) => (value ? `<span class="edit">${esc(value)}</span>` : "");

/** Project source edits onto text runs. A new or removed page has no paired ranges. */
export const inlineChanges = (
    sourceLines: string[],
    edits: readonly DocumentEdit[] | undefined,
    before: boolean,
    only: boolean,
) => {
    const marks = new Map<number, Mark[]>();
    const removed = new Map<number, { line: number; text: string }[]>();
    if (!edits) return { removed, source: editedText, inline: () => editedText };
    for (const edit of edits) {
        const range = before ? edit.from : edit.to;
        const other = before ? edit.to : edit.from;
        const { line, column, text } = range;
        if (!text && (only || before)) continue;
        if (!text && other.column === 1 && (other.text.endsWith("\n") || !sourceLines[line - 1])) {
            const lines = other.text
                .replace(/\n$/, "")
                .split("\n")
                .map((text, index) => ({ line: other.line + index, text }));
            removed.set(line, [...(removed.get(line) ?? []), ...lines]);
            continue;
        }
        for (const [i, part] of text.split("\n").entries()) {
            if (text && !part) continue;
            const start = i === 0 ? column - 1 : 0;
            const row = marks.get(line + i) ?? [];
            const deleted = !text ? other.text : undefined;
            row.push({ start, end: start + part.length, deleted });
            marks.set(line + i, row);
        }
    }

    if (!only && !before)
        for (const [line, row] of marks)
            marks.set(line, compactRewrites(sourceLines[line - 1] ?? "", row));

    // Only split text nodes. Positions are local to the unescaped source line.
    const highlight = (value: string, line: number, offset: number) => {
        const row = marks.get(line);
        if (!row) return esc(value);
        let at = 0;
        let html = "";
        for (const mark of row) {
            const start = Math.max(0, mark.start - offset);
            const end = Math.min(value.length, mark.end - offset);
            if (start > end) continue;
            if (start === end && mark.start !== mark.end) continue;
            html += esc(value.slice(at, start));
            if (mark.deleted) html += `<del class="edit">${esc(mark.deleted)}</del>`;
            else html += editedText(value.slice(start, end));
            at = end;
        }
        return html + esc(value.slice(at));
    };
    const source = (value: string, line: number) => {
        const raw = sourceLines[line - 1] ?? "";
        // A fenced code block can omit indentation and quote prefixes.
        return raw.endsWith(value) ? highlight(value, line, raw.length - value.length) : esc(value);
    };
    const inline = (node: RootContent) => {
        if (!marks.size || !["heading", "paragraph", "table"].includes(node.type)) return;
        const leaves: RootContent[] = [];
        visit(node, (leaf) => {
            if (leaf.type === "text" || leaf.type === "inlineCode" || leaf.type === "html")
                leaves.push(leaf);
        });
        let index = 0;
        return (value: string) => {
            const leaf = leaves[index++];
            if (!leaf?.position || !("value" in leaf) || leaf.value !== value) return esc(value);
            const { start, end } = leaf.position;
            let offset = start.column - 1;
            if (leaf.type === "inlineCode") {
                const raw = sourceLines[start.line - 1]?.slice(offset, end.column - 1) ?? "";
                const inner = raw.indexOf(value, raw.match(/^`+/)?.[0].length ?? 0);
                if (inner < 0) return esc(value);
                offset += inner;
            }
            return value
                .split("\n")
                .map((part, i) => {
                    const line = start.line + i;
                    const raw = sourceLines[line - 1] ?? "";
                    const column = i === 0 ? offset : raw.length - part.length;
                    return raw.startsWith(part, column) ? highlight(part, line, column) : esc(part);
                })
                .join("\n");
        };
    };
    return { removed, source, inline };
};
