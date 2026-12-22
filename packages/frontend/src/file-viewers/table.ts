import { dataTable } from "../../../engine/src/compiler/code-blocks.js";
import { fileExtension } from "../../../engine/src/core/files.js";
import { dataTableHtml, resourcePreviewHtml } from "../../../engine/src/core/html.js";
import { FileViewer } from "./viewer.js";

export default class TableViewer extends FileViewer {
    header = false;
    async renderFile() {
        const { name } = this.file;
        const table = dataTable(
            await this.file.text(),
            fileExtension(name) === "tsv" ? "tsv" : "csv",
            name,
        );
        const html = dataTableHtml(this.header ? { ...table, tableMode: "header" } : table, name);
        return resourcePreviewHtml(html, { interactive: true });
    }
}

export class Header extends TableViewer {
    override header = true;
}
