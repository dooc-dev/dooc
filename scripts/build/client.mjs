import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { iso6393 } from "iso-639-3";

const root = new URL("../../", import.meta.url);
export const browserBuild = {
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "iife",
    // Serialized page callbacks are self-contained. Test both single-file and
    // split apps with the exact minified worker included in the package.
    minify: true,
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
                // Keep all language choices, without shipping the unused ISO fields.
                context.onLoad({ filter: /[\\/]core[\\/]language-list\.ts$/ }, () => ({
                    contents: `export const languages = ${JSON.stringify(iso6393.map(({ iso6393, name }) => [iso6393, name]))};`,
                }));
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

// The server adds the checked module and fixed capabilities at assembly time.
export const buildBrowserWorkspace = (options = {}) =>
    build({
        ...browserBuild,
        define: { DOOC_WIDGET: "null" },
        entryPoints: [fileURLToPath(new URL("packages/frontend/src/workspace-worker.ts", root))],
        outfile: fileURLToPath(new URL("dist/workspace-worker.global.js", root)),
        ...options,
    });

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
