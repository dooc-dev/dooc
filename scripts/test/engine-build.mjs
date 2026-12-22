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

const root = mkdtempSync(join(tmpdir(), "dooc-profile-"));
const { profile } = JSON.parse(readFileSync("dist/build-profile.json", "utf8"));
function run(args, failure) {
    const result = spawnSync(process.execPath, ["scripts/build/profile.mjs", ...args], {
        cwd: root,
        encoding: "utf8",
        timeout: 30000,
        env: { ...process.env, PATH: "" },
    });
    assert.ifError(result.error);
    if (failure) {
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, failure);
    } else assert.equal(result.status, 0, result.stderr);
}
const verify = (failure) => run([profile, "--verify"], failure);

try {
    const inputs = profile === "typescript" ? sources : [...sources, ...rustSources];
    for (const input of [...inputs, "dist"]) cpSync(input, join(root, input), { recursive: true });
    verify();
    for (const target of ["typescript", "native", "wasm"]) {
        const supported = target === profile || (profile === "combined" && target !== "typescript");
        run([target, "--supports"], supported ? undefined : /does not support/);
    }
    run([profile], profile === "typescript" ? /pnpm ENOENT/ : /rustc ENOENT/);
    assert.deepEqual(readdirSync(join(root, "build")), []);
    verify();

    for (const [name, failure] of [
        ["packages/engine/src/core/compute.ts", /Stale build inputs/],
        ["dist/workspace-worker.global.js", /Stale workspace worker/],
        ["dist/engine/core/compute.js", /Stale package files/],
        ...(profile === "typescript"
            ? []
            : [
                  ["rust/engine/src/lib.rs", /Stale build inputs/],
                  ["dist/engine/rust/manifest.json", /Stale package files/],
              ]),
    ]) {
        const file = join(root, name);
        const bytes = readFileSync(file);
        appendFileSync(file, "\n");
        verify(failure);
        writeFileSync(file, bytes);
    }
    verify();
    console.log("Verified", profile, "build recovery and rejection of stale inputs and outputs");
} finally {
    rmSync(root, { recursive: true, force: true });
}
