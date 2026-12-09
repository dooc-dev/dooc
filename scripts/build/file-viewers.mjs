import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PREVIEWERS } from "../../packages/engine/src/core/previewers.ts";
import { packFileViewer } from "../../packages/server/src/file-viewer-package.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const sdkBuild = process.argv.includes("--sdk");
const { version } = JSON.parse(
    await readFile(resolve(root, sdkBuild ? "plugins/package.json" : "package.json"), "utf8"),
);
const out = resolve(root, sdkBuild ? "plugins/dist/viewers" : "dist/viewers");
await mkdir(out, { recursive: true });
const catalog = [];
for (const { id: name } of PREVIEWERS) {
    const compiled = await build({
        entryPoints: [resolve(root, `packages/frontend/src/file-viewers/${name}.ts`)],
        bundle: true,
        platform: "browser",
        format: "esm",
        target: "es2022",
        minify: true,
        write: false,
    });
    const js = Buffer.from(compiled.outputFiles[0].contents);
    await writeFile(resolve(out, `${name}.js`), js);
    const { bytes, release } = packFileViewer(name, version, js);
    await writeFile(resolve(out, `${name}.zip`), bytes);
    catalog.push(release);
}
await writeFile(resolve(out, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);
