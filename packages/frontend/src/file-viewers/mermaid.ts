import mermaid from "mermaid";
import { FileViewer } from "./viewer.js";

mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });

// The standard workspace can reuse this trusted bundled module for fenced diagrams.
export { mermaid };
export default class MermaidViewer extends FileViewer {
    async renderFile() {
        const { svg } = await mermaid.render(
            `mermaid-${crypto.randomUUID()}`,
            await this.file.text(),
        );
        return svg;
    }
}
