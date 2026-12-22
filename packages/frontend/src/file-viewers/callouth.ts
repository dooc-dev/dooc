import { parseCallout } from "../../../engine/src/compiler/callouts.js";
import { blocksHtml } from "../../../engine/src/core/html.js";
import { contentViewer } from "./content.js";

export default contentViewer(parseCallout, ({ body }) => blocksHtml([{ type: "callout", body }]));
