import { graphContent } from "../../../engine/src/compiler/code-blocks.js";
import { graphHtml } from "../../../engine/src/core/html.js";
import { contentViewer } from "./content.js";

export default contentViewer(
    (source) => graphContent(source),
    ({ blocks }) => blocks.map(graphHtml).join("\n"),
);
