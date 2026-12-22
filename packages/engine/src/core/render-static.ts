import type { Block, ListItem } from "./blocks.js";
import { compute, EngineError, engineEnabled } from "./compute.js";
import { type InlineSegment, validSegment } from "./inline.js";
import { rustMarkdownSupported } from "./markdown.js";

type Piece = string | InlineSegment | { section: string };

function validPiece(piece: Piece) {
    if (typeof piece === "string") return true;
    if (!piece || typeof piece !== "object") return false;
    if ("section" in piece) return typeof piece.section === "string" && !("kind" in piece);
    return piece.kind === "link" && validSegment(piece);
}

// Leave interactive and file-backed content in the host. A parent must be
// static all the way down, including blockquotes nested in list items.
export function renderStatic(blocks: Block[]) {
    if (!engineEnabled("render")) return;
    function item(value: ListItem): boolean {
        if (typeof value === "string") return rustMarkdownSupported(value);
        if ("blocks" in value) return value.blocks.every(eligible);
        return rustMarkdownSupported(value.text) && value.children.every(item);
    }
    function eligible(block: Block): boolean {
        if (block.sourceFile || block.inlineFile) return false;
        switch (block.type) {
            case "h":
            case "p":
                return rustMarkdownSupported(block.text);
            case "quote":
                return block.blocks.every(eligible);
            case "table":
                return (
                    !block.dataSource &&
                    block.headers.every(rustMarkdownSupported) &&
                    block.rows.every((row) => row.every(rustMarkdownSupported))
                );
            case "list":
                return block.items.every(item);
            case "callout":
                return block.body.every(eligible);
            default:
                return false;
        }
    }
    const batch = blocks.filter(eligible);
    if (!batch.length) return;
    const pieces = compute<Piece[][]>("render", batch, undefined, (result) => {
        if (!result.every((pieces) => Array.isArray(pieces) && pieces.every(validPiece)))
            throw new EngineError("response", "Invalid HTML pieces");
    });
    if (pieces) return new Map(batch.map((block, index) => [block, pieces[index]]));
}
