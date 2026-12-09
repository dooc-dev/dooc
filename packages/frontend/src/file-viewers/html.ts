import { parseHtml } from "../../../engine/src/core/figure-markup.js";
import { frame } from "./figure.js";
import { FileViewer } from "./viewer.js";
export default class HtmlViewer extends FileViewer {
    async renderFile() {
        return frame(this.file, parseHtml(this.file.name, await this.file.text(), []));
    }
}
