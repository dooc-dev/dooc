// Measure cold processes separately from the in-process benchmark classes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, devNull, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { bundleWorkspace } from "../../dist/server/serve.js";
import { isolatedGitEnv } from "../dev-workspace.ts";
import { fixtures } from "./fixtures.mjs";
import { summarize } from "./report.ts";

const { values } = parseArgs({ options: { samples: { type: "string" } } });
const samples = Number(values.samples ?? 5);
assert.ok(Number.isSafeInteger(samples) && samples > 0, "Expected a positive sample count");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const stamp = read("dist/build-profile.json");
execFileSync(process.execPath, ["scripts/build/profile.mjs", stamp.profile, "--verify"], {
    stdio: "inherit",
});
const manifest = read("dist/engine/rust/manifest.json");
const hosts = ["native", "wasm"].filter((target) => manifest[target]);
const sizes = {};
for (const path of [
    "workspace-worker.global.js",
    ...(manifest.native ? ["engine/rust/engine.node"] : []),
    ...(manifest.wasm ? ["engine/rust/engine.wasm"] : []),
]) {
    const bytes = readFileSync(join("dist", path));
    sizes[path] = { bytes: bytes.length, gzip: gzipSync(bytes).length };
}
const worker = await bundleWorkspace();
sizes["assets/workspace-worker.js"] = { bytes: worker.length, gzip: gzipSync(worker).length };
const temp = mkdtempSync(join(tmpdir(), "dooc-cold-"));
try {
    const inputs = fixtures(temp);
    const measured_at = new Date().toISOString();
    const trials = Object.fromEntries(hosts.map((host) => [host, []]));
    const probe = new URL("./cold-probe.mjs", import.meta.url).href;
    const cli = resolve("dist/server/cli.js");
    let reference;
    for (let sample = 0; sample < samples; ++sample) {
        // Rotate order to spread file-cache and temperature effects across engines.
        for (let i = 0; i < hosts.length; ++i) {
            const host = hosts[(sample + i) % hosts.length];
            const file = join(temp, `${sample}-${host}.json`);
            const env = {
                ...isolatedGitEnv(),
                GIT_CONFIG_GLOBAL: devNull,
                GIT_CONFIG_NOSYSTEM: "1",
                DOOC_USER_DIR: join(temp, "user"),
                DOOC_ENGINE: host,
                DOOC_PROBE_REPORT: file,
            };
            const start = performance.now();
            const output = execFileSync(process.execPath, ["--import", probe, cli, "check"], {
                cwd: join(temp, "handbook"),
                env,
                encoding: "utf8",
                timeout: 120000,
            });
            const elapsed = performance.now() - start;
            const report = JSON.parse(output);
            assert.equal(report.exitCode, 0);
            reference ??= report;
            assert.deepEqual(report, reference);
            const result = read(file);
            assert.equal(result.target, host);
            assert.equal(result.digest, manifest[host]?.digest);
            assert.ok(result.calls > 0);
            assert.deepEqual(result.operations, trials[host][0]?.operations ?? result.operations);
            trials[host].push({ elapsed_ms: elapsed, ...result });
        }
    }
    const summary = {};
    for (const [host, rows] of Object.entries(trials)) {
        const median = (key) =>
            summarize(
                rows.map((row) => row[key]),
                host,
            ).median_ms;
        summary[host] = {
            cold_ms: median("elapsed_ms"),
            initialization_ms: median("initialization_ms"),
            peak_rss_bytes: Math.max(...rows.map((r) => r.peak_rss_bytes)),
            wasm_memory_bytes: Math.max(...rows.map((r) => r.wasm_memory_bytes)),
        };
    }
    const output = join("build/performance", measured_at.replaceAll(":", "-"));
    mkdirSync(output, { recursive: true });
    const report = {
        measured_at,
        samples,
        inputs,
        stamp,
        toolchain: manifest.toolchain,
        platform: `${process.platform}-${process.arch}`,
        node: process.version,
        cpu: cpus()[0]?.model,
        sizes,
        summary,
        trials,
    };
    writeFileSync(join(output, "resources.json"), `${JSON.stringify(report, null, 2)}\n`, {
        flag: "wx",
    });
    console.table(summary);
    console.table(sizes);
    console.log(`Saved ${output}/resources.json`);
} finally {
    rmSync(temp, { recursive: true, force: true });
}
