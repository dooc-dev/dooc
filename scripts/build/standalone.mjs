import { build } from "esbuild";

// These script tags also run offline. Budget the minified bytes of each complete
// script, including the diagram engines in flow and CodeMirror in the two editors.
const groups = {
    flow: {
        flow: ["schema-graph-global.tsx", 4352],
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
const { metafile } = await build({
    entryPoints: Object.entries(entries).map(([name, [file]]) => ({
        in: `packages/frontend/src/${file}`,
        out: `${name}.global`,
    })),
    outdir: "dist",
    bundle: true,
    format: "iife",
    target: "es2022",
    minify: true,
    metafile: true,
});

for (const [name, [, limit]] of Object.entries(entries)) {
    const file = `dist/${name}.global.js`;
    const { bytes } = metafile.outputs[file];
    const size = `${file}  ${(bytes / 1024).toFixed(1)} / ${limit} KiB`;
    if (bytes > limit * 1024) throw new Error(`Standalone size budget exceeded: ${size}`);
    console.log(size);
}
