import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedGitEnv } from "../dev-workspace.ts";
import { fixtures } from "../performance/fixtures.mjs";

const temp = mkdtempSync(join(tmpdir(), "dooc-engine-"));
const hosts = process.argv.slice(2);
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
        assert.ok(["typescript", "native", "wasm"].includes(host));
        const file = join(temp, `${host}.json`);
        execFileSync(process.execPath, ["scripts/test/engine-output.mjs", temp, file], {
            env: {
                ...isolatedGitEnv(),
                DOOC_USER_DIR: join(temp, "user"),
                DOOC_ENGINE: host,
                DOOC_ENGINE_OPERATIONS: undefined,
            },
            stdio: "inherit",
        });
        return JSON.parse(readFileSync(file, "utf8"));
    }
    const reference = run("typescript");
    console.log(`Captured ${Object.keys(reference).length} TypeScript results`);
    for (const host of hosts.length ? hosts : ["native", "wasm"]) {
        const actual = run(host);
        assert.deepEqual(Object.keys(actual), Object.keys(reference));
        for (const [key, value] of Object.entries(reference)) {
            try {
                assert.deepEqual(actual[key], value);
            } catch (error) {
                console.error(`${host} differs on ${key}`);
                throw error;
            }
        }
        console.log(`${host} matches TypeScript`);
    }
} finally {
    rmSync(temp, { recursive: true, force: true });
}
