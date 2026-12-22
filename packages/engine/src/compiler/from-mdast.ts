import type { MarkdownPage } from "../core/markdown.js";
import type { PreviewSettings } from "../core/previewers.js";
import { figureName } from "./figures.js";
import { markdownBlocks } from "./markdown-blocks.js";

export const toBlocks = (
    root: MarkdownPage,
    raw: string,
    settings?: PreviewSettings,
    file?: string,
    viewerSources = false,
) => markdownBlocks(root, raw, settings, file, figureName, viewerSources);
