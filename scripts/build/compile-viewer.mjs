import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { viewerNotices } from "./viewer-notices.mjs";
import { widgetOptions } from "./widgets.mjs";

const viewers = fileURLToPath(
    new URL("../../packages/frontend/src/file-viewers/", import.meta.url),
);
function modelOptions() {
    // A dooc viewer runs as one blob module. Inline the worker dependencies at build time.
    const offline = {
        name: "inline-decoders",
        setup(context) {
            context.onLoad({ filter: /(?:DRACO|KTX2)Loader\.js$/ }, ({ path }) => {
                const contents = readFileSync(path, "utf8").replace(
                    /new URL\(\s*'([^']+)'\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g,
                    (_, asset) => {
                        const mime = asset.endsWith(".wasm")
                            ? "application/wasm"
                            : "text/javascript";
                        const bytes = readFileSync(resolve(dirname(path), asset));
                        return JSON.stringify(`data:${mime};base64,${bytes.toString("base64")}`);
                    },
                );
                return { contents, loader: "js" };
            });
        },
    };

    return {
        loader: { ".woff2": "binary" },
        plugins: [offline],
    };
}

// Use only animations supplied by the component. Disable page-wide discovery and
// requests, and use the player's canvas-only font path without hidden DOM probes.
const offlineLottie = {
    name: "offline-lottie",
    setup(context) {
        context.onLoad({ filter: /lottie_light_canvas\.js$/ }, ({ path }) => {
            let contents = readFileSync(path, "utf8");
            for (const [original, local] of [
                ["setInterval(checkReady, 100)", "0"],
                ["if (!document.body)", "if (true)"],
                ["if (window.Howl)", "if (false)"],
                [
                    "var xhr = new XMLHttpRequest();",
                    'throw new Error("External Lottie assets are disabled.");',
                ],
            ]) {
                if (!contents.includes(original))
                    throw new Error(`Review the offline Lottie adapter. Missing ${original}`);
                contents = contents.replace(original, local);
            }
            return { contents, loader: "js" };
        });
    },
};

// The development server, CLI and SDK must serve the same self-contained module.
export async function compileViewer(name, publishable = false) {
    const compiled = await build({
        entryPoints: [resolve(viewers, `${name}.ts`)],
        bundle: true,
        platform: "browser",
        // A publication registers the same default class at the end of its inline module.
        ...(publishable
            ? {
                  format: "iife",
                  globalName: "DoocViewer",
                  footer: { js: "export default DoocViewer.default;" },
              }
            : { format: "esm" }),
        target: "es2022",
        minify: true,
        write: false,
        ...widgetOptions(`file-viewers/${name}.ts`),
        ...(name === "dooc-model-viewer" ? modelOptions() : {}),
        ...(name === "lottie" ? { plugins: [offlineLottie] } : {}),
    });
    return viewerNotices(name) + compiled.outputFiles[0].text;
}
