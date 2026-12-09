import { parseContentSource } from "../../../engine/src/compiler/code-blocks.js";
import { fileExtension } from "../../../engine/src/core/files.js";
import { blocksHtml } from "../../../engine/src/core/html.js";
import { FileViewer } from "./viewer.js";

export const contentViewer = (language: string, header = false) =>
    class extends FileViewer {
        async renderFile() {
            const source = await this.file.text();
            const lang =
                language === "table"
                    ? fileExtension(this.file.name) === "tsv"
                        ? "tsv"
                        : "csv"
                    : language;
            const parsed = parseContentSource(lang, source, this.file.name);
            if (!parsed || parsed.errors.length)
                throw new Error(
                    parsed?.errors.map((e) => e.message).join("\n") || "Unsupported file",
                );
            for (const block of parsed.blocks)
                if (header && block.type === "table") block.tableMode = "header";
            return blocksHtml(parsed.blocks);
        }
    };
