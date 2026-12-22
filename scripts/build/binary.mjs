import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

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
const assets = [
    "engine/rust/engine.wasm",
    "engine/rust/manifest.json",
    "engine/rust/LICENSES.txt",
    "build-profile.json",
    "fonts/udev-gothic-regular.woff2",
    "fonts/LICENSE.txt",
    "flow.global.js",
    ...readdirSync("dist/viewers")
        .filter((name) => /\.(js|json|zip)$/.test(name))
        .map((name) => `viewers/${name}`),
    "graph.br",
    "scalar.br",
    "ui.br",
    "client.global.js",
    "mcp-client.js",
    "workspace-worker.global.js",
];
const files = [
    ...assets.map((name) => resolve("dist", name.startsWith("fonts/") ? `server/${name}` : name)),
    ...dictFiles.map((name) => join(dictionary, name)),
];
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
import { readerAssets } from ${JSON.stringify(resolve("packages/server/src/packed-assets.ts"))};
${files.map((file, i) => `import asset${i} from ${JSON.stringify(file)} with { type: "file" };`).join("\n")}
const assets = { ${assets.map((name, i) => `${JSON.stringify(name)}: asset${i}`).join(",")} };
export const dictionaryFiles = [${dictFiles.map((_, i) => `asset${i + assets.length}`).join(",")}];
export const prebuilt = true;
export const standalone = true;
export const packageVersion = ${JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version)};
export const { readReaderAsset, readGraphAssets } = readerAssets((name) => readFileSync(assets[name]));
export const readInstaller = () => readFileSync(asset${installerIndex});
`,
                }));
            },
        },
    ],
});
if (!result.success) throw new AggregateError(result.logs, "Binary build failed");
console.log(`Built ${outfile} (${target})`);
