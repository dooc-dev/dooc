import { renderDxf } from "../../../engine/src/core/dxf.js";
import { parseSvg } from "../../../engine/src/core/figure-markup.js";
import { frame } from "./figure.js";
import { FileViewer } from "./viewer.js";
export default class DxfViewer extends FileViewer {
    async renderFile() {
        const svg = renderDxf(await this.file.text(), (render) => render());
        return frame(this.file, parseSvg(this.file.name, svg, []));
    }
}
