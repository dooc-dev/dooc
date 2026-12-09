import { fileExtension } from "../../../engine/src/core/files.js";
import { MediaViewer } from "./media.js";
export default class VideoViewer extends MediaViewer {
    override renderFile() {
        return `<video data-dooc-video controls playsinline preload="metadata" aria-label="Video preview" src="${this.urlFor(`video/${fileExtension(this.file.name)}`)}"></video>`;
    }
}
