import { clientPath } from "../../workspace/src/client-path.js";
import { mermaidMount } from "./mermaid-mount.js";
import { startGraphs } from "./schema-graph-start.js";

// This module URL always resolves to the packaged viewer. User-selected
// plugins and document mappings cannot supply the diagram implementation.
startGraphs(
    mermaidMount(async () => {
        const url = clientPath("/assets/viewers/mermaid.js");
        const viewer: typeof import("./file-viewers/mermaid.js") = await import(url);
        return viewer.mermaid;
    }),
);
