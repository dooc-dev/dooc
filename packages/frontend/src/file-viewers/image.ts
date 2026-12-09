import { isDrawioSvg, normalizeDrawioSvg } from "../../../engine/src/compiler/drawio.js";
import { parseSvg } from "../../../engine/src/core/figure-markup.js";
import { frame } from "./figure.js";
import { MediaViewer } from "./media.js";
export default class ImageViewer extends MediaViewer {
    override async renderFile(): Promise<string> {
        if (!this.file.name.toLowerCase().endsWith(".svg")) return super.renderFile();
        let raw = await this.file.text();
        if (isDrawioSvg(raw)) raw = normalizeDrawioSvg(this.file.name, raw).markup;
        return frame(this.file, parseSvg(this.file.name, raw, []));
    }
}
