import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import "../../dist/engine/compiler/host.js";
import { binaryAssets } from "../../dist/server/packed-assets.js";
import { packedViewers } from "../../dist/server/viewer-archive.js";
import { packScript } from "./pack-script.mjs";

const [target = `bun-${process.platform}-${process.arch}`] = process.argv.slice(2);
const outfile = "build/bin/dooc";
const require = createRequire(import.meta.url);
const preset = createRequire(require.resolve("textlint-rule-preset-ja-technical-writing"));
const rule = createRequire(preset.resolve("textlint-rule-no-doubled-joshi"));
const dictionary = join(
    dirname(createRequire(rule.resolve("kuromojin")).resolve("kuromoji")),
    "../dict",
);
const dictFiles = readdirSync(dictionary).filter((name) => name.endsWith(".dat.gz"));
const viewers = new Map(
    readdirSync("dist/viewers")
        .filter((name) => /\.(js|json|zip)$/.test(name))
        .map((name) => [`viewers/${name}`, readFileSync(join("dist/viewers", name))]),
);
const members = packedViewers(viewers);
const assets = [
    "engine/rust/engine.wasm",
    "engine/rust/manifest.json",
    "engine/rust/LICENSES.txt",
    "build-profile.json",
    "skills.json",
    "fonts/udev-gothic-regular.woff2",
    "fonts/LICENSE.txt",
    "flow.global.js",
    ...[...viewers.keys()].filter(
        (name) => !name.endsWith(".js") || !members.has(`${name.slice(0, -3)}.zip`),
    ),
    "graph.br",
    "scalar.br",
    "ui.br",
    "client.global.js",
    "mcp-client.js",
    "workspace-worker.global.js",
];
const embedded = new Map();
for (const name of assets) {
    let path = resolve("dist", name.startsWith("fonts/") ? `server/${name}` : name);
    if (name.endsWith(".js")) {
        const bytes = packScript(readFileSync(path));
        path = resolve("build/binary-assets", `${name}.br`);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
    }
    embedded.set(name, path);
}
const check = binaryAssets((name) => readFileSync(embedded.get(name)), members);
for (const name of new Set([...assets, ...viewers.keys()])) {
    if (name.endsWith(".js"))
        assert.ok(check.readReaderAsset(name).equals(readFileSync(join("dist", name))), name);
}
const files = [...embedded.values(), ...dictFiles.map((name) => join(dictionary, name))];
const installerIndex = files.length;
files.push(resolve("dist/install.sh"));
mkdirSync("build", { recursive: true });
mkdirSync(dirname(outfile), { recursive: true });
writeFileSync(
    "build/entry.mjs",
    `
import { dirname } from "node:path";
import { dictionaryFiles } from ${JSON.stringify(resolve("packages/server/src/assets.ts"))};
process.env.KUROMOJIN_DIC_PATH = dirname(dictionaryFiles[0]);
await import(${JSON.stringify(resolve("packages/server/src/cli.ts"))});
`,
);
const result = await Bun.build({
    entrypoints: ["build/entry.mjs"],
    compile: { target, outfile, autoloadDotenv: false, autoloadBunfig: false },
    naming: { asset: "[name].[ext]" },
    external: ["esbuild"],
    plugins: [
        {
            name: "embedded-reader-assets",
            setup(build) {
                build.onLoad({ filter: /\/compiler\/embedded-engine\.ts$/ }, () => ({
                    loader: "js",
                    contents: `
import { readReaderAsset, packageVersion } from ${JSON.stringify(resolve("packages/server/src/assets.ts"))};
export const embeddedEngine = (name) => name === "../package.json"
    ? Buffer.from(JSON.stringify({version: packageVersion}))
    : readReaderAsset(name);
`,
                }));
                build.onLoad({ filter: /\/server\/src\/assets\.ts$/ }, () => ({
                    loader: "js",
                    contents: `
import { readFileSync } from "node:fs";
import { binaryAssets } from ${JSON.stringify(resolve("packages/server/src/packed-assets.ts"))};
${files.map((file, i) => `import asset${i} from ${JSON.stringify(file)} with { type: "file" };`).join("\n")}
const assets = { ${assets.map((name, i) => `${JSON.stringify(name)}: asset${i}`).join(",")} };
export const dictionaryFiles = [${dictFiles.map((_, i) => `asset${i + assets.length}`).join(",")}];
export const prebuilt = true;
export const standalone = true;
export const packageVersion = ${JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version)};
export const { readReaderAsset, readGraphAssets } = binaryAssets((name) => readFileSync(assets[name]), new Map(${JSON.stringify([...members])}));
export const readInstaller = () => readFileSync(asset${installerIndex});
`,
                }));
            },
        },
    ],
});
if (!result.success) throw new AggregateError(result.logs, "Binary build failed");
console.log(`Built ${outfile} (${target})`);
