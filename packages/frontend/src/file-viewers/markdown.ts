import { markdownBlocks } from "../../../engine/src/compiler/markdown-blocks.js";
import { fileViewHtml } from "../../../engine/src/core/file-view.js";
import { blocksHtml, emptyCtx } from "../../../engine/src/core/html.js";
import { parseMdast } from "../../../engine/src/core/markdown.js";
import { FileViewer } from "./viewer.js";
export default class MarkdownViewer extends FileViewer {
    async renderFile() {
        const raw = await this.file.text();
        const { blocks } = markdownBlocks(
            parseMdast(raw),
            raw,
            undefined,
            this.file.name,
            undefined,
            true,
        );
        return blocksHtml(blocks, {
            ...emptyCtx,
            fileView: (ref) =>
                fileViewHtml(ref).replace("<dooc-file-view", "<dooc-file-view data-relative"),
        });
    }
}
