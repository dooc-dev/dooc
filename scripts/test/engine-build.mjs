// Rehearse a failed rebuild and stale cache restores without touching the live dist.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
    appendFileSync,
    cpSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rustSources, sources } from "../build/profile-inputs.mjs";

import { widgetDigests, widgetFolder } from "../build/rust.mjs";

const root = mkdtempSync(join(tmpdir(), "dooc-profile-"));
const { profile } = JSON.parse(readFileSync("dist/build-profile.json", "utf8"));
function run(args, failure, script = "profile") {
    const result = spawnSync(process.execPath, [`scripts/build/${script}.mjs`, ...args], {
        cwd: root,
        encoding: "utf8",
        timeout: 30000,
        env: { ...process.env, DOOC_ENGINE: "auto", PATH: "" },
    });
    assert.ifError(result.error);
    if (failure) {
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, failure);
    } else assert.equal(result.status, 0, result.stderr);
}
const ensure = (failure) => run([], failure, "ensure-engine");
const verify = (failure) => run([profile, "--verify"], failure);

try {
    const inputs = [...sources, ...rustSources];
    for (const input of [...inputs, "dist"]) cpSync(input, join(root, input), { recursive: true });
    for (const name of Object.keys(widgetDigests())) {
        const file = join(widgetFolder, `${name}.wasm`);
        cpSync(file, join(root, file));
    }
    verify();
    ensure();
    for (const target of ["native", "wasm", "combined"]) {
        const supported = target === profile || profile === "combined";
        run([target, "--supports"], supported ? undefined : /does not support/);
    }
    run([profile], /rustc ENOENT/);
    assert.deepEqual(readdirSync(join(root, "build")), []);
    verify();

    for (const [name, failure] of [
        ["packages/engine/src/core/compute.ts", /Stale build inputs/],
        ["dist/workspace-worker.global.js", /Stale workspace worker/],
        ["dist/engine/core/compute.js", /Stale package files/],
        ["rust/engine/src/lib.rs", /Stale build inputs/],
        ["dist/engine/rust/manifest.json", /Stale package files/],
    ]) {
        const file = join(root, name);
        const bytes = readFileSync(file);
        appendFileSync(file, "\n");
        verify(failure);
        // Source commands only rebuild the Rust inputs they actually use.
        ensure(name.startsWith("rust/") ? /rustc ENOENT/ : undefined);
        writeFileSync(file, bytes);
    }
    for (const name of [
        "dist/engine/rust/manifest.json",
        "dist/engine/rust/engine.wasm",
        join(widgetFolder, "data.wasm"),
    ]) {
        const file = join(root, name);
        const bytes = readFileSync(file);
        if (name.endsWith(".json")) {
            const manifest = JSON.parse(bytes);
            delete manifest.wasm;
            writeFileSync(file, JSON.stringify(manifest));
        } else rmSync(file);
        ensure(/rustc ENOENT/);
        writeFileSync(file, bytes);
    }
    verify();
    ensure();
    console.log("Verified", profile, "build recovery and rejection of stale inputs and outputs");
} finally {
    rmSync(root, { recursive: true, force: true });
}
