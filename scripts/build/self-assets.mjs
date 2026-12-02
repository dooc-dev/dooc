import { cpSync, writeFileSync } from "node:fs";
import { bundleScalar } from "../../dist/server/scalar.js";

cpSync("scripts/release/install.sh", "dist/install.sh");
writeFileSync(
    "dist/scalar.js",
    bundleScalar(new URL("../../packages/server/src/scalar-LICENSE.txt", import.meta.url)),
);
