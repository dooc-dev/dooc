import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { bindingInputs } from "./profile-inputs.mjs";

export const widgetFolder = "rust/target/wasm32-unknown-unknown/wasm/examples";
export const widgetDigests = () =>
    Object.fromEntries(
        ["flow", "controls", "preview", "data"].map((name) => [
            name,
            digest(join(widgetFolder, `${name}.wasm`)),
        ]),
    );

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

// Cargo caches separate target triples. Only the selected release products enter dist.
export function buildRust(folder, profile, revision) {
    const version = JSON.parse(readFileSync("package.json", "utf8")).version;
    const manifest = {
        protocol: 1,
        version,
        revision,
        inputs: bindingInputs(),
        profile,
        toolchain: rust("rustc", "--version").trim(),
    };
    mkdirSync(folder, { recursive: true });
    function stage(source, file) {
        const target = join(folder, file);
        copyFileSync(resolve("rust/target", source), target);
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
            ...stage(`release/${library}`, "engine.node"),
        };
    }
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
    manifest.widgets = widgetDigests();
    manifest.wasm = stage("wasm32-unknown-unknown/wasm/dooc_wasm.wasm", "engine.wasm");
    writeFileSync(join(folder, "LICENSES.txt"), licenses());
    manifest.licenses = digest(join(folder, "LICENSES.txt"));
    writeFileSync(join(folder, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    return manifest;
}
