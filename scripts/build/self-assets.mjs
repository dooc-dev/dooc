import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { bundleScalar } from "../../dist/server/scalar.js";
import { widgetOptions } from "./widgets.mjs";

cpSync("scripts/release/install.sh", "dist/install.sh");
writeFileSync(
    "dist/scalar.js",
    bundleScalar(new URL("../../packages/server/src/scalar-LICENSE.txt", import.meta.url)),
);

// The public React Flow entry is also available as unbundled ESM.
const widget = "dist/engine/core/widget.js";
const flow = widgetOptions("schema-graph-global.tsx");
writeFileSync(
    widget,
    `${flow.banner.js}\nconst DOOC_WIDGET=${flow.define.DOOC_WIDGET};\n${readFileSync(widget, "utf8")}`,
);
