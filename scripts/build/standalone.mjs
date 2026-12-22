import { writeFileSync } from "node:fs";
import { build } from "esbuild";
import { controlsScript, widgetOptions } from "./widgets.mjs";

// These script tags also run offline. Budget the minified bytes of each complete
// script, including the diagram engines in flow and CodeMirror in the two editors.
const groups = {
    flow: {
        flow: ["schema-graph-global.tsx", 4352],
        graphs: ["published-graphs.ts", 560],
        diagrams: ["workspace-graphs.ts", 560],
    },
    edit: {
        edit: ["edit-client.ts", 2048],
        manifest: ["manifest-client.ts", 1664],
        download: ["document-download-client.ts", 288],
        ui: ["ui-client.ts", 576],
        code: ["code-highlight.ts", 320],
        "code-worker": ["code-worker.ts", 208],
        plugins: ["published-plugins.ts", 384],
        subformats: ["published-subformats.ts", 480],
    },
};
const entries = groups[process.argv[2]];
if (!entries) throw new Error("Expected a standalone bundle group: flow or edit");
await Promise.all(
    Object.entries(entries).map(async ([name, [entry, limit]]) => {
        const file = `dist/${name}.global.js`;
        const options = {
            entryPoints: [`packages/frontend/src/${entry}`],
            bundle: true,
            target: "es2022",
            minify: true,
            ...widgetOptions(entry),
        };
        const { metafile } = await build({
            ...options,
            format: "iife",
            outfile: file,
            metafile: true,
        });
        const { bytes } = metafile.outputs[file];
        const size = `${file}  ${(bytes / 1024).toFixed(1)} / ${limit} KiB`;
        if (bytes > limit * 1024) throw new Error(`Standalone size budget exceeded: ${size}`);
        console.log(size);
        if (name === "flow")
            await build({ ...options, format: "esm", splitting: true, outdir: "dist/graph" });
    }),
);
if (entries === groups.edit) {
    const script = controlsScript();
    if (Buffer.byteLength(script) > 144 * 1024) throw new Error("Controls exceed 144 KiB");
    writeFileSync("dist/controls.global.js", script);
}
