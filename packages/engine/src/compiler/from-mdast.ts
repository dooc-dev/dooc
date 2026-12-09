import type { Root } from "mdast";
import type { PreviewSettings } from "../core/previewers.js";
import { figureName } from "./figures.js";
import { markdownBlocks } from "./markdown-blocks.js";

export const toBlocks = (
    root: Root,
    raw: string,
    settings?: PreviewSettings,
    file?: string,
    viewerSources = false,
) => markdownBlocks(root, raw, settings, file, figureName, viewerSources);
