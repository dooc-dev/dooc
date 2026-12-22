// The Node and Bun side of the Rust boundary. This module never enters
// a browser bundle, where the worker supplies its own binding.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import {
    type Adapter,
    type Binding,
    configureEngine,
    EngineError,
    protocolVersion,
    type Target,
} from "../core/compute.js";
import { wasmBinding } from "../core/wasm.js";

import { embeddedEngine } from "./embedded-engine.js";

const dist = () =>
    new URL(import.meta.url.endsWith(".js") ? "../../" : "../../../../dist/", import.meta.url);
const bytesFor = (name: string): Buffer<ArrayBuffer> =>
    (embeddedEngine?.(name) ?? readFileSync(new URL(name, dist()))) as Buffer<ArrayBuffer>;
const json = (name: string) => JSON.parse(bytesFor(name).toString("utf8"));

function engineManifest() {
    const manifest = json("engine/rust/manifest.json");
    if (
        manifest.version !== json("../package.json").version ||
        manifest.protocol !== protocolVersion
    )
        throw new EngineError("version", "Incompatible engine manifest");
    const stamp = json("build-profile.json");
    if (manifest.revision !== stamp.revision || manifest.profile !== stamp.profile)
        throw new EngineError("version", "Mismatched compiler and engine builds");
    return manifest;
}

function checked(name: string, digest: string) {
    const bytes = bytesFor(`engine/rust/${name}`);
    if (createHash("sha256").update(bytes).digest("hex") !== digest)
        throw new EngineError("integrity", `Invalid ${name} artifact`);
    return bytes;
}

// Encode the same checked module once when assembling the offline worker.
// No secondary file, network request or URL resolution is needed at runtime.
export function workerEngine() {
    const { wasm, profile, toolchain, licenses } = engineManifest();
    const bytes = deflateRawSync(checked("engine.wasm", wasm.digest), { level: 9 }).toString(
        "base64",
    );
    const notices = checked("LICENSES.txt", licenses).toString("utf8").replaceAll("*/", "* /");
    const artifact = JSON.stringify({ bytes, digest: wasm.digest, profile, toolchain });
    return `/*!\n${notices}\n*/\nconst DOOC_WORKER_ENGINE=${artifact};\n`;
}

// Resolve the target at first use, never from a document or a client path.
function loadEngine(selection: string): Adapter {
    const manifest = engineManifest();
    const platform = `${process.platform}-${process.arch}`;
    const native =
        !process.versions.bun &&
        manifest.native?.platform === platform &&
        Number(process.versions.napi ?? 0) >= manifest.native.napi;
    const target: Target =
        selection === "auto"
            ? native
                ? "native"
                : "wasm"
            : selection === "native"
              ? "native"
              : "wasm";
    const artifact = manifest[target];
    if (!artifact || (target === "native" && !native))
        throw new EngineError("target", `No compatible ${target} engine for ${platform}`);
    const bytes = checked(target === "native" ? "engine.node" : "engine.wasm", artifact.digest);
    const binding: Binding =
        target === "native"
            ? createRequire(import.meta.url)(
                  fileURLToPath(new URL("engine/rust/engine.node", dist())),
              )
            : wasmBinding(new WebAssembly.Instance(new WebAssembly.Module(bytes)));
    return {
        ...binding,
        target,
        digest: artifact.digest,
        profile: manifest.profile,
        toolchain: manifest.toolchain,
    };
}

const selection = process.env.DOOC_ENGINE ?? "auto";
configureEngine(selection, () => loadEngine(selection));
