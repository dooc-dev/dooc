import type { FigureEntry } from "../../../engine/src/core/content-types.js";
import { figureFrameHtml } from "../../../engine/src/core/figure-frame.js";
export const frame = (file: File, figure: Pick<FigureEntry, "kind" | "markup" | "title">) =>
    figureFrameHtml({ name: file.name, file: file.name, ...figure });
