import { escapeHtml } from "../../../engine/src/core/escape-html.js";
import { MediaViewer } from "./media.js";
export default class PdfViewer extends MediaViewer {
    override renderFile() {
        const url = this.urlFor("application/pdf");
        const link = `<a href="${url}" download="${escapeHtml(this.file.name)}">Download PDF</a>`;
        return `<object type="application/pdf" data="${url}" aria-label="PDF preview" style="width:100%;height:640px;max-height:80vh">${link}</object>${link}`;
    }
}
