import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { bindingInputs } from "./profile-inputs.mjs";

const widgets = ["flow", "controls", "preview", "data"];
export const widgetFolder = "build/engine-widgets";
export const widgetDigests = () =>
    Object.fromEntries(widgets.map((name) => [name, digest(join(widgetFolder, `${name}.wasm`))]));

const sha = (data) => createHash("sha256").update(data).digest("hex");
export const digest = (file) => sha(readFileSync(file));
const rust = (command, ...args) =>
    execFileSync(command, args, { cwd: "rust", encoding: "utf8", maxBuffer: 8 << 20 });
const build = (...args) =>
    execFileSync("cargo", ["build", "--locked", "--target-dir", "target", ...args], {
        cwd: "rust",
        stdio: "inherit",
    });

function licenses() {
    const { packages } = JSON.parse(rust("cargo", "metadata", "--format-version", "1", "--locked"));
    const notices = new Map();
    for (const pkg of packages) {
        if (!pkg.source) continue;
        const root = dirname(pkg.manifest_path);
        const files = readdirSync(root);
        // Use the MIT option for dual-licensed crates and include additional Unicode notices.
        const mit = files.find((name) => /^license-mit(\.md)?$/i.test(name));
        const main = mit ?? files.find((name) => /^license$/i.test(name));
        const texts = main ? [readFileSync(join(root, main), "utf8")] : [];
        if (!main && /^napi(?:-|$)/.test(pkg.name))
            texts.push(readFileSync("rust/native/napi-rs-LICENSE.txt", "utf8"));
        if (!texts.length || !/\b(MIT|ISC)\b/.test(pkg.license))
            throw new Error(`Review license for ${pkg.name} ${pkg.version}`);
        if (pkg.license.includes("Unicode-3.0"))
            texts.push(readFileSync(join(root, "LICENSE-UNICODE"), "utf8"));
        const text = texts.join("\n").trim();
        if (!notices.has(text)) notices.set(text, []);
        notices.get(text).push(`${pkg.name} ${pkg.version} (${pkg.license})`);
    }
    return [...notices].map(([text, names]) => `${names.join("\n")}\n\n${text}\n`).join("\n");
}

const products = ["engine.wasm", "LICENSES.txt", ...widgets.map((name) => `${name}.wasm`)];

/** The folder shared by every checkout, or undefined when each build must compile. */
function cacheFolder(inputs, toolchain) {
    const setting = process.env.DOOC_RUST_CACHE;
    if (setting === "off") return undefined;
    const root =
        setting || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "dooc/rust");
    const host = `${process.platform}-${process.arch}`;
    return join(resolve(root), sha([inputs, toolchain, host].join("\0")));
}

function cached(folder) {
    try {
        const digests = JSON.parse(readFileSync(join(folder, "digests.json"), "utf8"));
        return products.every((name) => digests[name] === digest(join(folder, name)));
    } catch {
        // A missing or damaged entry only costs a compile.
        return false;
    }
}

function compileWasm(folder) {
    build(
        "-p",
        "dooc-wasm",
        "--lib",
        "--examples",
        "--profile",
        "wasm",
        "--target",
        "wasm32-unknown-unknown",
    );
    const output = "rust/target/wasm32-unknown-unknown/wasm";
    copyFileSync(join(output, "dooc_wasm.wasm"), join(folder, "engine.wasm"));
    for (const name of widgets)
        copyFileSync(join(output, "examples", `${name}.wasm`), join(folder, `${name}.wasm`));
    writeFileSync(join(folder, "LICENSES.txt"), licenses());
}

/** Wasm products for these inputs, compiled only when no checkout has built them before. */
function wasmProducts(inputs, toolchain, scratch) {
    const cache = cacheFolder(inputs, toolchain);
    if (cache && cached(cache)) {
        console.log(`Reusing the Rust output in ${cache}`);
        return cache;
    }
    mkdirSync(scratch, { recursive: true });
    compileWasm(scratch);
    if (cache) {
        try {
            // Parallel builds must never see a partial entry.
            mkdirSync(dirname(cache), { recursive: true });
            const entry = mkdtempSync(`${cache}-`);
            try {
                for (const name of products) copyFileSync(join(scratch, name), join(entry, name));
                const digests = products.map((name) => [name, digest(join(scratch, name))]);
                writeFileSync(
                    join(entry, "digests.json"),
                    JSON.stringify(Object.fromEntries(digests)),
                );
                if (!cached(cache)) {
                    rmSync(cache, { recursive: true, force: true });
                    renameSync(entry, cache);
                }
            } finally {
                rmSync(entry, { recursive: true, force: true });
            }
        } catch (error) {
            console.warn(`Could not store the Rust output: ${error.message}`);
        }
    }
    return scratch;
}

// Cargo caches separate target triples. Only the selected release products enter dist.
export function buildRust(folder, profile, revision) {
    const version = JSON.parse(readFileSync("package.json", "utf8")).version;
    const inputs = bindingInputs();
    const toolchain = rust("rustc", "--version").trim();
    const manifest = { protocol: 1, version, revision, inputs, profile, toolchain };
    mkdirSync(folder, { recursive: true });
    function stage(source, file) {
        const target = join(folder, file);
        copyFileSync(source, target);
        return { digest: digest(target) };
    }
    if (profile !== "wasm") {
        const library = {
            linux: "libdooc_native.so",
            darwin: "libdooc_native.dylib",
            win32: "dooc_native.dll",
        }[process.platform];
        if (!library) throw new Error(`Unsupported native platform ${process.platform}`);
        build("-p", "dooc-native", "--release");
        manifest.native = {
            platform: `${process.platform}-${process.arch}`,
            napi: 8,
            ...stage(`rust/target/release/${library}`, "engine.node"),
        };
    }
    const scratch = join(folder, "compiled");
    const source = wasmProducts(inputs, toolchain, scratch);
    mkdirSync(widgetFolder, { recursive: true });
    for (const name of widgets)
        copyFileSync(join(source, `${name}.wasm`), join(widgetFolder, `${name}.wasm`));
    manifest.widgets = widgetDigests();
    manifest.wasm = stage(join(source, "engine.wasm"), "engine.wasm");
    manifest.licenses = stage(join(source, "LICENSES.txt"), "LICENSES.txt").digest;
    rmSync(scratch, { recursive: true, force: true });
    writeFileSync(join(folder, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return manifest;
}
