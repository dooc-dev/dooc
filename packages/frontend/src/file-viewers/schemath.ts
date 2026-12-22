import { schemaContent } from "../../../engine/src/compiler/code-blocks.js";
import { resourcePreviewHtml, schemaGraphHtml } from "../../../engine/src/core/html.js";
import { contentViewer } from "./content.js";

export default contentViewer(
    (source) => schemaContent(source),
    ({ blocks }) =>
        blocks
            .map((block) => resourcePreviewHtml(schemaGraphHtml(block), { interactive: true }))
            .join("\n"),
);
