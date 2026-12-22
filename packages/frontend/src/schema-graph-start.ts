import type { renderMermaid, watchMermaid } from "./mermaid-mount.js";
import { mountSchemaGraphs, watchSchemaGraphs } from "./schema-graph-mount.js";

export function startGraphs(mermaid?: {
    watch: typeof watchMermaid;
    render: typeof renderMermaid;
}) {
    const start = () => {
        const root = document.querySelector("main") ?? document;
        watchSchemaGraphs(root);
        mermaid?.watch(root);
    };
    if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();

    // Manual mounting is also available to consumers of the standalone script.
    Object.assign(window, {
        docsSchemaGraph: {
            mount: mountSchemaGraphs,
            watch: watchSchemaGraphs,
            renderMermaid: mermaid?.render,
        },
    });
}
