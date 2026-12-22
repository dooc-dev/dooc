// Compress immutable private scripts together, preserving the public SDK files.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { readerAssets } from "../../dist/server/packed-assets.js";

const { readReaderAsset } = readerAssets((name) => readFileSync(join("dist", name)));
const write = (name, data) =>
    writeFileSync(
        join("dist", name),
        brotliCompressSync(data, {
            params: {
                [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
                [constants.BROTLI_PARAM_QUALITY]: 9,
                [constants.BROTLI_PARAM_LGWIN]: 24,
            },
        }),
    );
function group(archive, names, prefix = "") {
    const read = (name) => readFileSync(join("dist", prefix, name));
    const files = names.map(read);
    const entries = names.map((name, i) => [name, files[i].length]);
    const index = Buffer.from(`${JSON.stringify(entries)}\n`);
    write(archive, Buffer.concat([index, ...files]));
    for (const [i, name] of names.entries()) {
        assert.ok(files[i].equals(readReaderAsset(prefix + name)), name);
        unlinkSync(join("dist", prefix, name));
    }
}

group("ui.br", [
    "edit.global.js",
    "manifest.global.js",
    "ui.global.js",
    "controls.global.js",
    "plugins.global.js",
    "graphs.global.js",
    "diagrams.global.js",
    "subformats.global.js",
    "download.global.js",
    "code.global.js",
    "code-worker.global.js",
]);
group(
    "graph.br",
    readdirSync("dist/graph")
        .filter((name) => name.endsWith(".js"))
        .sort(),
    "graph/",
);
const scalar = readFileSync("dist/scalar.js");
write("scalar.br", scalar);
assert.ok(scalar.equals(readReaderAsset("scalar.js")));
unlinkSync("dist/scalar.js");
