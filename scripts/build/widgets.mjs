import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { digest, widgetFolder } from "./rust.mjs";

const folder =
    process.env.DOOC_WIDGET_FOLDER ??
    fileURLToPath(new URL(`../../${widgetFolder}`, import.meta.url));
const rust = new URL("../../dist/engine/rust/", import.meta.url);

function subset(file) {
    if (
        file === "schema-graph-global.tsx" ||
        file === "published-graphs.ts" ||
        file === "workspace-graphs.ts"
    )
        return "flow";
    if (file === "published-subformats.ts" || file === "controls.js") return "controls";
    if (/^file-viewers\/(termth|table)\.ts$/.test(file)) return "data";
    if (/^file-viewers\/(markdown|schemath|graphth)\.ts$/.test(file)) return "preview";
}

export function widgetOptions(entry) {
    if (["ui-client.ts", "manifest-client.ts", "edit-client.ts"].includes(entry))
        return { define: { DOOC_WIDGET: "globalThis.__doocControls" } };
    const profile = subset(entry);
    if (!profile) return { define: { DOOC_WIDGET: "null" } };
    const file = join(folder, `${profile}.wasm`);
    const { toolchain } = JSON.parse(readFileSync(new URL("manifest.json", rust), "utf8"));
    const widget = {
        bytes: deflateRawSync(readFileSync(file), { level: 9 }).toString("base64"),
        digest: digest(file),
        toolchain,
        profile,
    };
    const notices = readFileSync(new URL("LICENSES.txt", rust), "utf8").replaceAll("*/", "* /");
    return {
        banner: { js: `/*!\n${notices}\n*/` },
        define: { DOOC_WIDGET: JSON.stringify(widget) },
    };
}

export function controlsScript() {
    const { banner, define } = widgetOptions("controls.js");
    return `${banner.js}\nglobalThis.__doocControls=${define.DOOC_WIDGET};\n`;
}
