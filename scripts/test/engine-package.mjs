// Test the actual tarball outside the checkout with only production dependencies.
// The lock and patches are installer inputs and are removed before running dooc.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
    copyFileSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temp = mkdtempSync(join(tmpdir(), "dooc-installed-"));
const root = join(temp, "node_modules/@dooc-dev/dooc");
const manifest = join(root, "dist/engine/rust/manifest.json");
const cli = join(root, "dist/server/cli.js");
const code = `
import {checkSite} from "@dooc-dev/dooc/check";
import {loadedEngine,observeEngine} from "./node_modules/@dooc-dev/dooc/dist/engine/core/compute.js";
const calls = new Set();
observeEngine(event => calls.add(event.target));
const report = checkSite(".", {only:["render"]});
console.log(JSON.stringify({report,calls:[...calls],target:loadedEngine()?.target}));
`;
const options = (engine) => ({
    cwd: temp,
    encoding: "utf8",
    timeout: 30000,
    env: {
        ...process.env,
        PATH: "",
        DOOC_USER_DIR: join(temp, "user"),
        DOOC_ENGINE: engine,
    },
});
const api = (engine) =>
    JSON.parse(
        execFileSync(process.execPath, ["--input-type=module", "-e", code], options(engine)),
    );
const check = (engine) =>
    JSON.parse(execFileSync(process.execPath, [cli, "check", "--only", "render"], options(engine)));
const rejected = (engine, reason) => {
    const res = spawnSync(process.execPath, [cli, "check", "--only", "render"], options(engine));
    assert.ifError(res.error);
    assert.ok(res.status === 1 || res.status === 2, res.stdout);
    assert.match(res.stdout + res.stderr, reason);
};

try {
    const [packed] = JSON.parse(
        execFileSync(
            "npm",
            [
                "pack",
                "--ignore-scripts",
                "--json",
                "--pack-destination",
                temp,
                "--cache",
                join(temp, "cache"),
            ],
            { encoding: "utf8" },
        ),
    );
    mkdirSync(root, { recursive: true });
    execFileSync("tar", ["-xzf", join(temp, packed.filename), "--strip-components=1", "-C", root]);
    copyFileSync("pnpm-lock.yaml", join(root, "pnpm-lock.yaml"));
    cpSync("patches", join(root, "patches"), { recursive: true });
    execFileSync(
        "pnpm",
        ["--dir", root, "install", "--offline", "--prod", "--ignore-scripts", "--frozen-lockfile"],
        { timeout: 120000 },
    );
    rmSync(join(root, "patches"), { recursive: true });
    rmSync(join(root, "pnpm-lock.yaml"));
    writeFileSync(join(temp, "dooc.yaml"), "document: {url: guide.md}\n");
    writeFileSync(join(temp, "guide.md"), "# Example 🚀\n\nA **portable** handbook.\n");

    const reference = api(undefined);
    assert.equal(reference.report.exitCode, 0);
    const stamp = JSON.parse(readFileSync(join(root, "dist/build-profile.json"), "utf8"));
    const targets = stamp.profile === "combined" ? ["native", "wasm"] : ["wasm"];
    assert.deepEqual(reference.calls, [targets[0]]);
    assert.equal(reference.target, targets[0]);
    assert.deepEqual(check(undefined), reference.report);
    assert.ok(existsSync(manifest));
    for (const name of ["unknown", "typescript"]) rejected(name, /dooc engine \(selection\)/);
    for (const target of ["native", "wasm"]) {
        const binary = join(
            root,
            "dist/engine/rust",
            target === "native" ? "engine.node" : "engine.wasm",
        );
        assert.equal(existsSync(binary), targets.includes(target));
        if (!targets.includes(target)) {
            rejected(target, /dooc engine \((unavailable|target)\)/);
            continue;
        }
        const result = api(target);
        assert.deepEqual(result, { report: reference.report, calls: [target], target });
        assert.deepEqual(check(target), reference.report);
        const bytes = readFileSync(binary);
        writeFileSync(binary, bytes.subarray(0, 16));
        rejected(target, /dooc engine \(integrity\)/);
        assert.equal(
            execFileSync(process.execPath, [cli, "--version"], options(target)).trim(),
            packed.version,
        );
        if (target === targets[0]) rejected("auto", /dooc engine \(integrity\)/);
        writeFileSync(binary, bytes);
    }
    {
        assert.equal(api("auto").target, targets[0]);
        const original = JSON.parse(readFileSync(manifest, "utf8"));
        for (const change of [
            { protocol: 0 },
            { version: "different" },
            { revision: "different" },
        ]) {
            writeFileSync(manifest, JSON.stringify({ ...original, ...change }));
            rejected(targets[0], /dooc engine \(version\)/);
        }
        if (original.native) {
            const incompatible = { ...original.native, napi: Number(process.versions.napi) + 1 };
            writeFileSync(manifest, JSON.stringify({ ...original, native: incompatible }));
            rejected("native", /dooc engine \(target\)/);
            original.native.platform = "another-os";
            writeFileSync(manifest, JSON.stringify(original));
            rejected("native", /dooc engine \(target\)/);
            assert.equal(api("auto").target, "wasm");
        }
        rmSync(manifest);
    }
    rejected("auto", /dooc engine \(unavailable\)/);
    rejected(undefined, /dooc engine \(unavailable\)/);
    console.log(`Installed ${stamp.profile} package, verified API, CLI and recovery without Cargo`);
} finally {
    rmSync(temp, { recursive: true, force: true });
}
