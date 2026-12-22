import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { isolatedGitEnv } from "../dev-workspace.ts";
import { fixtures } from "../performance/fixtures.mjs";

const { values, positionals: hosts } = parseArgs({
    allowPositionals: true,
    options: { capture: { type: "boolean" }, reference: { type: "string" } },
});
assert.ok(!values.capture || !values.reference, "Choose --capture or --reference");
for (const host of hosts)
    assert.ok(["native", "wasm"].includes(host), `Unknown engine target: ${host}`);
const temp = mkdtempSync(join(tmpdir(), "dooc-engine-"));
try {
    const digest = fixtures(temp);
    console.log(`Inputs ${digest} on ${process.platform}-${process.arch} ${process.version}`);
    const edge = join(temp, "edge");
    mkdirSync(join(edge, "guide"), { recursive: true });
    const inputs = {
        "dooc.yaml": "document: {url: home.md, children: [{document: {url: guide/dooc.yaml}}]}\n",
        "home.md": [
            "---",
            "title: Invalid",
            "---",
            "# 東京🚀",
            "## Café",
            "## Café",
            "## Cafe-1",
            "",
            "> 1. **Hello** [world](guide/book.md#part)",
            ">    - child",
            "",
            "A\t[broken](missing.md#test) ![inline](bad.svg)",
            "",
            "![lost](missing.png)",
            "",
            "| α | β |",
            "| :- | -: |",
            "| \u0060x\u0060 | ~~no~~ |",
            "",
            "~~~csv",
            'a,"b,c"',
            '"d""e",f',
            "~~~",
            "",
            "~~~callouth Note",
            "See [a file](missing.md).",
            "~~~",
            "",
            "~~~csv",
            '1,"missing',
            "",
        ].join("\r\n"),
        "guide/dooc.yaml": "document: {url: book.md}\n",
        "guide/book.md":
            "# Part\n\n[link](next.md)\n\n日本語の文章です。日本語の文章を追加しました。\n\n- [x] draft\n\n[^1]\n\n[^1]: note\n",
    };
    for (const [path, source] of Object.entries(inputs)) writeFileSync(join(edge, path), source);
    function run(host) {
        const file = join(temp, `${host}.json`);
        execFileSync(process.execPath, ["scripts/test/engine-output.mjs", temp, file], {
            env: {
                ...isolatedGitEnv(),
                DOOC_USER_DIR: join(temp, "user"),
                DOOC_ENGINE: host,
            },
            stdio: "inherit",
        });
        // A recorded check includes its absolute workspace root. Only the
        // private test directory is process-specific.
        return JSON.parse(
            readFileSync(file, "utf8").replaceAll(JSON.stringify(temp).slice(1, -1), "<workspace>"),
        );
    }
    const environment = {
        platform: `${process.platform}-${process.arch}`,
        node: process.version,
        inputs: digest,
        fixtures: createHash("sha256")
            .update(JSON.stringify(inputs))
            .update(readFileSync("scripts/test/engine-cases.mjs"))
            .digest("hex"),
    };
    const portable = run("wasm");
    let reference = portable;
    if (values.reference) {
        const saved = JSON.parse(gunzipSync(readFileSync(values.reference)).toString("utf8"));
        assert.deepEqual(saved.environment, environment, "Different reference inputs or runtime");
        reference = saved.results;
        console.log(`Replaying engine reference from ${saved.revision}`);
    }
    console.log(`Captured ${Object.keys(portable).length} Wasm results`);
    if (values.capture) {
        const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
        const dirty = !!execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
        const folder = "build/engine";
        mkdirSync(folder, { recursive: true });
        const file = join(
            folder,
            `reference-${new Date().toISOString().replaceAll(":", "-")}.json.gz`,
        );
        writeFileSync(
            file,
            gzipSync(JSON.stringify({ environment, revision, dirty, results: portable })),
            { flag: "wx" },
        );
        console.log(`Saved ${file}`);
    }
    const { profile } = JSON.parse(readFileSync("dist/build-profile.json", "utf8"));
    const defaults = profile === "combined" ? ["native"] : [];
    const targets = new Set(["wasm", ...(hosts.length ? hosts : defaults)]);
    for (const host of targets) {
        if (host === "wasm" && portable === reference) continue;
        const actual = host === "wasm" ? portable : run(host);
        assert.deepEqual(Object.keys(actual), Object.keys(reference));
        for (const [key, value] of Object.entries(reference)) {
            try {
                assert.deepEqual(actual[key], value);
            } catch (error) {
                console.error(`${host} differs on ${key}`);
                throw error;
            }
        }
        console.log(`${host} matches the engine reference`);
    }
} finally {
    rmSync(temp, { recursive: true, force: true });
}
