import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { widgetOptions } from "./widgets.mjs";

const viewers = fileURLToPath(
    new URL("../../packages/frontend/src/file-viewers/", import.meta.url),
);
function modelOptions() {
    const three = dirname(fileURLToPath(import.meta.resolve("three")));
    const license = [
        "Three.js, meshoptimizer (Copyright 2016-2026 Arseny Kapoulkine) and fflate (Copyright 2020 Arjun Barrett) under MIT",
        "Chevrotain (Copyright SAP SE), ktx-parse and zstddec (Copyright Don McCurdy) under MIT",
        readFileSync(resolve(three, "../LICENSE"), "utf8"),
        readFileSync(resolve(viewers, "model/dm-sans-LICENSE.txt"), "utf8"),
        "Draco (Google) and Basis Universal (Binomial) under Apache 2.0. Bundled without changes.",
        readFileSync(resolve(viewers, "model/Apache-2.0.txt"), "utf8"),
    ].join("\n");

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
        banner: { js: `/*!\n${license}\n*/` },
        loader: { ".woff2": "binary" },
        plugins: [offline],
    };
}

// The development server, CLI and SDK must serve the same self-contained module.
export async function compileViewer(name) {
    const compiled = await build({
        entryPoints: [resolve(viewers, `${name}.ts`)],
        bundle: true,
        platform: "browser",
        format: "esm",
        target: "es2022",
        minify: true,
        write: false,
        ...widgetOptions(`file-viewers/${name}.ts`),
        ...(name === "dooc-model-viewer" ? modelOptions() : {}),
    });
    return compiled.outputFiles[0].text;
}
