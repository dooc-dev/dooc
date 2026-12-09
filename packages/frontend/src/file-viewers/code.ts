import { fileExtension } from "../../../engine/src/core/files.js";
import { blocksHtml } from "../../../engine/src/core/html.js";
import { FileViewer } from "./viewer.js";
export default class CodeViewer extends FileViewer {
    async renderFile() {
        return blocksHtml([
            {
                type: "code",
                filename: this.file.name,
                lang: fileExtension(this.file.name),
                lines: (await this.file.text()).split(/\r?\n/),
            },
        ]);
    }
}
