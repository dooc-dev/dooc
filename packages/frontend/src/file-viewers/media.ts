import { escapeHtml } from "../../../engine/src/core/escape-html.js";
import { fileExtension } from "../../../engine/src/core/files.js";
import { FileViewer } from "./viewer.js";
export class MediaViewer extends FileViewer {
    private url?: string;
    urlFor(type: string): string {
        this.url = URL.createObjectURL(this.file.slice(0, this.file.size, type));
        return this.url;
    }
    renderFile(): string | Promise<string> {
        const ext = fileExtension(this.file.name);
        const mime = this.file.type || `image/${ext === "jpg" ? "jpeg" : ext}`;
        return `<img loading="lazy" src="${this.urlFor(mime)}" alt="${escapeHtml(this.file.name)}">`;
    }
    disconnectedCallback(): void {
        if (this.url) {
            URL.revokeObjectURL(this.url);
            this.url = undefined;
            this.replaceChildren();
        }
    }
    connectedMoveCallback(): void {}
}
