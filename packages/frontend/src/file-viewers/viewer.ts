import type { FileViewerElement } from "../../../../plugins/src/index.js";

/** Shipped components hydrate their static HTML on first paint and render independently on a fresh mount. */
export abstract class FileViewer extends HTMLElement implements FileViewerElement {
    file!: File;
    abstract renderFile(): Promise<string> | string;
    connectedCallback(): void {
        void Promise.resolve()
            .then(() => (this.isConnected && !this.hasChildNodes() ? this.renderFile() : undefined))
            .then((html) => {
                if (this.isConnected && html !== undefined) this.innerHTML = html;
            })
            .catch((error: unknown) => {
                if (!this.isConnected) return;
                const message = document.createElement("span");
                message.setAttribute("role", "status");
                message.textContent = error instanceof Error ? error.message : String(error);
                this.replaceChildren(message);
            });
    }
}
