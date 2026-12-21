// Assemble a complete package in a private directory. A failed build cannot
// leave an old native binding paired with a new worker or compiler.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { buildRust, digest } from "./rust.mjs";

const [requested = "typescript", flag] = process.argv.slice(2);
assert.ok(!flag || flag === "--verify" || flag === "--supports", "Invalid verification mode");
const profile =
    flag === "--supports"
        ? JSON.parse(readFileSync("dist/build-profile.json", "utf8")).profile
        : requested;
assert.ok(["typescript", "native", "wasm", "combined"].includes(profile), "Invalid build profile");
if (flag === "--supports")
    assert.ok(
        profile === requested || (profile === "combined" && ["native", "wasm"].includes(requested)),
        `Build ${profile} does not support ${requested}`,
    );
const sources = [
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "tsconfig.build.json",
    "scripts/build",
    "scripts/release/install.sh",
    "plugins/src",
    "plugins/package.json",
    ...["engine", "workspace", "frontend", "server"].flatMap((pkg) => [
        `packages/${pkg}/src`,
        `packages/${pkg}/package.json`,
    ]),
];
const rustSources = [
    "rust/Cargo.toml",
    "rust/Cargo.lock",
    "rust/rust-toolchain.toml",
    "rust/engine",
    "rust/native",
    "rust/wasm",
];
function hashFiles(inputs, root = ".", skip) {
    const hash = createHash("sha256");
    function add(file) {
        const bytes = readFileSync(file);
        hash.update(`${relative(root, file)}\0${bytes.length}\0`).update(bytes);
    }
    for (const input of inputs) {
        if (statSync(input).isFile()) add(input);
        else
            for (const name of readdirSync(input, { recursive: true, withFileTypes: true })
                .filter((d) => d.isFile())
                .map((d) => join(d.parentPath, d.name))
                .sort())
                if (name !== skip) add(name);
    }
    return hash.digest("hex");
}
const revision = () => hashFiles(profile === "typescript" ? sources : [...sources, ...rustSources]);
const rustFolder = "dist/engine/rust";
const worker = "dist/workspace-worker.global.js";
const input = revision();
const distribution = (root) =>
    hashFiles([join(root, "dist")], root, join(root, "dist/build-profile.json"));
function verify(root) {
    const stamp = JSON.parse(readFileSync(join(root, "dist/build-profile.json"), "utf8"));
    assert.equal(stamp.profile, profile, "Different build profile");
    assert.equal(stamp.revision, input, "Stale build inputs");
    assert.equal(stamp.worker, digest(join(root, worker)), "Stale workspace worker");
    assert.equal(stamp.distribution, distribution(root), "Stale package files");
    const folder = join(root, rustFolder);
    if (profile === "typescript")
        return assert.ok(!existsSync(folder), "Unexpected Rust artifacts");
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    assert.equal(manifest.protocol, 1);
    assert.equal(manifest.version, JSON.parse(readFileSync("package.json", "utf8")).version);
    assert.equal(manifest.licenses, digest(join(folder, "LICENSES.txt")));
    assert.equal(manifest.profile, profile);
    assert.equal(manifest.revision, input);
    assert.equal(existsSync(join(folder, "engine.node")), profile !== "wasm");
    assert.equal(existsSync(join(folder, "engine.wasm")), profile !== "native");
    assert.equal(!!manifest.native, profile !== "wasm");
    assert.equal(!!manifest.wasm, profile !== "native");
    if (profile !== "wasm") {
        assert.equal(manifest.native.platform, `${process.platform}-${process.arch}`);
        assert.equal(manifest.native.digest, digest(join(folder, "engine.node")));
    }
    if (profile !== "native")
        assert.equal(manifest.wasm.digest, digest(join(folder, "engine.wasm")));
}

function install(stage) {
    const previous = join(stage, "previous");
    const lock = "build/.dooc-dist-lock";
    mkdirSync(lock);
    try {
        if (existsSync("dist")) renameSync("dist", previous);
        try {
            renameSync(join(stage, "dist"), "dist");
        } catch (error) {
            if (existsSync(previous)) renameSync(previous, "dist");
            throw error;
        }
    } finally {
        rmSync(lock, { recursive: true });
    }
}

if (flag) {
    verify(".");
} else {
    mkdirSync("build", { recursive: true });
    const stage = mkdtempSync(`build/.dooc-build-${profile}-`);
    try {
        for (const source of sources) cpSync(source, join(stage, source), { recursive: true });
        if (profile !== "typescript") buildRust(join(stage, rustFolder), profile, input);
        const env = { ...process.env, DOOC_ENGINE: "typescript", DOOC_BUILD_PROFILE: profile };
        execFileSync("pnpm", ["run", "build:assets"], { cwd: stage, stdio: "inherit", env });
        assert.equal(revision(), input, "Build inputs changed while compiling");
        writeFileSync(
            join(stage, "dist/build-profile.json"),
            `${JSON.stringify({ profile, revision: input, worker: digest(join(stage, worker)), distribution: distribution(stage) })}\n`,
        );
        verify(stage);
        install(stage);
    } finally {
        rmSync(stage, { recursive: true, force: true });
    }
}
console.log(`Verified ${profile} build ${input.slice(0, 12)}`);
