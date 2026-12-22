import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parse } from "yaml";
import {
    loadSubformat,
    validateSubformatRecord,
} from "../../packages/engine/src/compiler/subformats.js";
import { completeRelease, nextRelease, startRelease } from "./record.js";

const facts = {
    version: "9.8.7",
    date: "2026-12-17",
    repository: "dooc-dev/dooc",
    commit: "a".repeat(40),
    packageName: "@dooc-dev/dooc",
    integrity: "sha512-AAAA",
    pullRequests: [
        "https://github.com/dooc-dev/dooc/pull/3",
        "https://github.com/dooc-dev/dooc/pull/3",
        "https://github.com/dooc-dev/dooc/pull/4",
    ],
};

const sums = ["linux-x64", "darwin-arm64", "darwin-x64", "linux-arm64"]
    .map((platform, index) => `${String(index + 1).repeat(64)}  dooc-${platform}.tar.gz\n`)
    .join("");

it("completes the unreleased record with the facts of the published version", () => {
    const pending = startRelease(
        { version: "9.8.6", status: "Unreleased", summary: "Faster previews.", changes: ["One."] },
        facts,
    );
    expect(pending.status).toBe("Publishing");
    expect(pending).not.toHaveProperty("artifacts");
    const record = completeRelease(pending, facts.version, facts.commit, sums);
    expect(record).toEqual({
        version: "9.8.7",
        status: "Released",
        date: "2026-12-17",
        tag: "dooc-v9.8.7",
        release: "https://github.com/dooc-dev/dooc/releases/tag/dooc-v9.8.7",
        commit: "a".repeat(40),
        summary: "Faster previews.",
        changes: ["One."],
        npm: {
            package: "@dooc-dev/dooc",
            version: "9.8.7",
            url: "https://www.npmjs.com/package/@dooc-dev/dooc/v/9.8.7",
            integrity: "sha512-AAAA",
        },
        artifacts: [
            { file: "dooc-linux-x64.tar.gz", sha256: "1".repeat(64) },
            { file: "dooc-darwin-arm64.tar.gz", sha256: "2".repeat(64) },
            { file: "dooc-darwin-x64.tar.gz", sha256: "3".repeat(64) },
            { file: "dooc-linux-arm64.tar.gz", sha256: "4".repeat(64) },
        ],
        pull_requests: [
            "https://github.com/dooc-dev/dooc/pull/3",
            "https://github.com/dooc-dev/dooc/pull/4",
        ],
    });
});

it("releases without a prepared record and starts the next one", () => {
    const record = startRelease({}, { ...facts, pullRequests: [] });
    expect(record.summary).toBe("Release 9.8.7.");
    expect(record).not.toHaveProperty("changes");
    expect(record).not.toHaveProperty("pull_requests");
    expect(nextRelease("9.8.7")).toEqual({
        version: "9.8.8",
        status: "Unreleased",
        summary: "Changes since 9.8.7.",
    });
});

it("refuses broken checksums, mismatched runs and double completion", () => {
    const pending = startRelease({}, facts);
    const finish = (record = pending, input = sums) =>
        completeRelease(record, facts.version, facts.commit, input);
    expect(() => finish(pending, "abc  dooc.tar.gz")).toThrow("Invalid checksum line");
    expect(() => finish(pending, sums.split("\n").slice(1).join("\n"))).toThrow("all four");
    expect(() => finish(pending, sums.replace("linux-arm64", "linux-x64"))).toThrow("Invalid");
    expect(() => startRelease({}, { ...facts, commit: "HEAD" })).toThrow("source commit");
    for (const record of [finish(), { ...pending, tag: "other" }, { ...pending, commit: "wrong" }])
        expect(() => finish(record)).toThrow("No matching release");
});

it("keeps the tracked records and generated records valid for the release schema", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const format = loadSubformat(root, {
        ext: "release",
        format: "yaml",
        schema: "dooc-docs/contents/json/release.schema.json",
    });
    const pending = startRelease({}, facts);
    validateSubformatRecord(format, pending);
    validateSubformatRecord(format, completeRelease(pending, facts.version, facts.commit, sums));
    validateSubformatRecord(format, nextRelease("9.8.7"));
    const folder = join(root, "dooc-docs/contents/release");
    const tracked = readdirSync(folder).filter((file) => file.endsWith(".release"));
    expect(tracked.length).toBeGreaterThan(0);
    for (const file of tracked) {
        const record = parse(readFileSync(join(folder, file), "utf8"));
        validateSubformatRecord(format, record);
        expect(`${record.version}.release`).toBe(file);
    }
});
