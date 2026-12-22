import { parseTermSource } from "../../../engine/src/compiler/terms.js";
import { termsHtml } from "../../../engine/src/core/html.js";
import { contentViewer } from "./content.js";

export default contentViewer(
    (source, name) => parseTermSource(name, source),
    ({ entries }) => entries.map((entry) => termsHtml([entry])).join("\n"),
);
