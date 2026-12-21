import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../../", import.meta.url);
export const browserBuild = {
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "iife",
    minifyWhitespace: true,
    minifySyntax: true,
    // Page event handlers are serialized with toString(), so their local names must survive.
    minifyIdentifiers: false,
    inject: [fileURLToPath(new URL("packages/workspace/src/browser-globals.ts", root))],
    alias: {
        "node:buffer": "buffer",
        "node:events": "events",
        "node:path": "path-browserify",
        "node:stream": "readable-stream",
        "node:url": fileURLToPath(new URL("packages/workspace/src/browser-url.ts", root)),
    },
    plugins: [
        {
            name: "browser-host",
            setup(context) {
                context.onResolve({ filter: /^decode-named-character-reference$/ }, (args) => ({
                    path: createRequire(args.importer).resolve(args.path),
                }));
                context.onResolve({ filter: /(?:^|\/)host\.js$/ }, (args) => {
                    if (args.importer.includes("/packages/"))
                        return {
                            path: fileURLToPath(
                                new URL("packages/workspace/src/browser-host.ts", root),
                            ),
                        };
                });
            },
        },
    ],
};

// Inline the optional module in the worker so offline files and moved split
// directories need no fetch, MIME mapping or change to the content policy.
function workerEngine() {
    if (!["wasm", "combined"].includes(process.env.DOOC_BUILD_PROFILE)) return null;
    const folder = new URL("dist/engine/rust/", root);
    const manifest = JSON.parse(readFileSync(new URL("manifest.json", folder), "utf8"));
    return {
        bytes: readFileSync(new URL("engine.wasm", folder)).toString("base64"),
        profile: manifest.profile,
        toolchain: manifest.toolchain,
        digest: manifest.wasm.digest,
    };
}
export const buildBrowserWorkspace = (options = {}) => {
    const engine = workerEngine();
    const notices = engine
        ? readFileSync(new URL("dist/engine/rust/LICENSES.txt", root), "utf8").replaceAll(
              "*/",
              "* /",
          )
        : "";
    return build({
        ...browserBuild,
        entryPoints: [fileURLToPath(new URL("packages/frontend/src/workspace-worker.ts", root))],
        outfile: fileURLToPath(new URL("dist/workspace-worker.global.js", root)),
        ...(engine ? { banner: { js: `/*!\n${notices}\n*/` } } : {}),
        ...options,
        define: { ...options.define, DOOC_WORKER_ENGINE: JSON.stringify(engine) },
    });
};

export const buildClientEntry = (options = {}) =>
    build({
        entryPoints: [fileURLToPath(new URL("packages/frontend/src/client-entry.ts", root))],
        outfile: fileURLToPath(new URL("dist/client.global.js", root)),
        bundle: true,
        platform: "browser",
        target: "es2022",
        format: "iife",
        minify: true,
        ...options,
    });

export const buildMcpClient = (options = {}) =>
    build({
        entryPoints: [fileURLToPath(new URL("packages/frontend/src/mcp-client.ts", root))],
        outfile: fileURLToPath(new URL("dist/mcp-client.js", root)),
        bundle: true,
        platform: "browser",
        target: "es2022",
        format: "esm",
        minify: true,
        ...options,
    });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
    await Promise.all([buildBrowserWorkspace(), buildClientEntry(), buildMcpClient()]);
