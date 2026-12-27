import { cpSync, readFileSync, writeFileSync } from "node:fs";
import "../../dist/engine/compiler/host.js";
import { readProjectSkills } from "../../dist/engine/compiler/skills.js";
import { bundleScalar } from "../../dist/server/scalar.js";
import { widgetOptions } from "./widgets.mjs";

cpSync("scripts/release/install.sh", "dist/install.sh");
// dooc mcp offers the handbook's skills. Read them from the checkout, where Git ignore rules apply.
writeFileSync(
    "dist/skills.json",
    JSON.stringify(
        readProjectSkills(process.env.DOOC_SOURCE_ROOT ?? process.cwd()).map((skill) => ({
            ...skill,
            files: [...skill.files].map(([name, data]) => [name, data.toString("base64")]),
        })),
    ),
);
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
