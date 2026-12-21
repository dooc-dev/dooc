// The only door between the engine and the machine it runs on. Engine modules import the
// platform through this file and nothing else, so a browser build swaps in another host module
// (bundler substitution of this path) and the rest runs unchanged. Under Node this is a plain
// re-export, which keeps module mocks and stack traces exactly as they were.
// Keep the list minimal: every name here is one a browser host has to provide.
export { execFile, execFileSync, spawnSync } from "node:child_process";
export { createHash, randomUUID } from "node:crypto";
export {
    closeSync,
    existsSync,
    linkSync,
    lstatSync,
    mkdirSync,
    openSync,
    readdirSync,
    readFileSync,
    readlinkSync,
    readSync,
    realpathSync,
    renameSync,
    rmdirSync,
    rmSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
export { open, readFile, stat } from "node:fs/promises";
export {
    basename,
    dirname,
    extname,
    isAbsolute,
    join,
    posix,
    relative,
    resolve,
    sep,
} from "node:path";
export { fileURLToPath, pathToFileURL } from "node:url";
export { isDeepStrictEqual } from "node:util";
export { runInNewContext } from "node:vm";
export { crc32, deflateRawSync } from "node:zlib";
// Network access with its address checks is the host's business too.
export { fetchPublicFile } from "./public-file.js";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
    type Adapter,
    type Binding,
    configureEngine,
    EngineError,
    protocolVersion,
} from "../core/compute.js";
import { wasmBinding } from "../core/wasm.js";

// Load only when a selected operation first runs. A document cannot supply
// either the engine choice or an executable path.
function loadEngine(selection: string): Adapter {
    if (process.versions.bun) throw new EngineError("host", "The standalone CLI uses TypeScript");
    const base = new URL(
        import.meta.url.endsWith(".js") ? "../rust/" : "../../../../dist/engine/rust/",
        import.meta.url,
    );
    const manifest = JSON.parse(readFileSync(new URL("manifest.json", base), "utf8"));
    const platform = `${process.platform}-${process.arch}`;
    const target =
        selection === "auto"
            ? manifest.native?.platform === platform
                ? "native"
                : "wasm"
            : selection;
    if (target !== "native" && target !== "wasm")
        throw new EngineError("selection", "Invalid target");
    const artifact = manifest[target];
    if (!artifact || (target === "native" && artifact.platform !== platform))
        throw new EngineError("target", `No ${target} engine for ${platform}`);
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", base), "utf8"));
    if (manifest.version !== pkg.version || manifest.protocol !== protocolVersion)
        throw new EngineError("version", "Incompatible engine manifest");
    const stamp = JSON.parse(readFileSync(new URL("../../build-profile.json", base), "utf8"));
    if (manifest.revision !== stamp.revision || manifest.profile !== stamp.profile)
        throw new EngineError("version", "Mismatched compiler and engine builds");
    if (target === "native" && Number(process.versions.napi ?? 0) < artifact.napi)
        throw new EngineError("target", "Incompatible Node-API version");
    const file = new URL(target === "native" ? "engine.node" : "engine.wasm", base);
    const bytes = readFileSync(file);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== artifact.digest)
        throw new EngineError("integrity", `Invalid ${target} artifact`);
    const binding: Binding =
        target === "native"
            ? createRequire(import.meta.url)(fileURLToPath(file))
            : wasmBinding(new WebAssembly.Instance(new WebAssembly.Module(bytes)));
    return { ...binding, target, digest, profile: manifest.profile, toolchain: manifest.toolchain };
}

const selection = process.env.DOOC_ENGINE;
if (selection)
    configureEngine(
        selection,
        () => loadEngine(selection),
        process.env.DOOC_ENGINE_OPERATIONS?.split(","),
    );
