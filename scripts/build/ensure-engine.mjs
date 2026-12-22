// Only source commands use this bootstrap. Installed CLIs already include Rust.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { bindingInputs } from "./profile-inputs.mjs";
import { digest, widgetDigests } from "./rust.mjs";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
let combined = process.env.DOOC_ENGINE === "native";
function ready() {
    try {
        const stamp = read("dist/build-profile.json");
        combined ||= stamp.profile === "combined";
        const root = "dist/engine/rust";
        const binding = read(`${root}/manifest.json`);
        return (
            binding?.version === read("package.json").version &&
            binding.inputs === bindingInputs() &&
            binding.revision === stamp.revision &&
            binding.profile === stamp.profile &&
            typeof binding.wasm?.digest === "string" &&
            binding.wasm.digest === digest(`${root}/engine.wasm`) &&
            binding.licenses === digest(`${root}/LICENSES.txt`) &&
            (!combined ||
                (binding.native?.platform === `${process.platform}-${process.arch}` &&
                    binding.native.digest === digest(`${root}/engine.node`))) &&
            isDeepStrictEqual(binding.widgets, widgetDigests())
        );
    } catch (error) {
        if (error.code === "ENOENT" || error instanceof SyntaxError) return false;
        throw error;
    }
}

if (!ready()) {
    // Keep stdout free for commands with machine-readable output.
    execFileSync(process.execPath, ["scripts/build/profile.mjs", combined ? "combined" : "wasm"], {
        stdio: ["ignore", 2, 2],
    });
}
