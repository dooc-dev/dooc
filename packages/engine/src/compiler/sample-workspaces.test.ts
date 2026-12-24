import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { handbookSources } from "../../../server/src/handbook-sources.js";
import { checkSite } from "./check.js";
import { compileSite } from "./compile.js";
import { exportEntries } from "./export.js";
import { readManifest } from "./manifest.js";
import { loadSubformat, parseSubformatRecord, validateSubformatRecord } from "./subformats.js";

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it.each([
    [".", ["feature", "release", "performance", "speed", "migration", "limit"]],
    ["sample/dooc-sample-saas", ["container", "slo", "incident"]],
    ["sample/dooc-sample-project", ["project", "milestone", "issue", "note"]],
] as const)("keeps %s usable as an independent source export", checkSourceExport, 20_000);

function checkSourceExport(source: string, expectedTypes: readonly string[]) {
    const temp = mkdtempSync(join(tmpdir(), "dooc-workspace-"));
    roots.push(temp);
    const root = join(temp, "source");
    const repository = resolve(import.meta.dirname, "../../../..");
    const paths = source === "." ? handbookSources : [source];
    const files = execFileSync("git", ["ls-files", "-z", "--", ...paths], {
        cwd: repository,
        encoding: "utf8",
    })
        .split("\0")
        .filter(Boolean);
    for (const file of files) {
        const destination = join(root, source === "." ? file : file.slice(source.length + 1));
        mkdirSync(dirname(destination), { recursive: true });
        copyFileSync(join(repository, file), destination);
    }
    const manifest = readManifest(root);
    expect(manifest.format).toBe("document");
    expect(manifest.tree).toHaveLength(1);
    expect(manifest.tree[0]?.root).toBe(true);
    const site = compileSite(root);
    expect(site.errors).toEqual([]);
    const types = site.subformats?.map((type) => type.ext);
    if (source === ".") expect(types).toEqual(expectedTypes);
    else {
        expect(types).toEqual(expect.arrayContaining([...expectedTypes]));
        expect(types).not.toContain("feature");
    }

    const checkPaths = (directory: string, value: unknown): void => {
        if (typeof value === "string" && /^(?:dooc-docs\/)?contents\//.test(value))
            expect(existsSync(join(directory, value)), value).toBe(true);
        else if (value && typeof value === "object")
            for (const child of Object.values(value)) checkPaths(directory, child);
    };
    for (const config of site.subformats ?? []) {
        const format = loadSubformat(root, config);
        const template = parseSubformatRecord(format.template, config.format);
        expect(() => validateSubformatRecord(format, template)).not.toThrow();
    }
    const exported = join(temp, "exported");
    for (const entry of exportEntries(root)) {
        const path = join(exported, entry.name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, entry.data);
    }
    rmSync(root, { recursive: true });
    const reopened = compileSite(exported);
    expect(reopened.errors).toEqual([]);
    expect(reopened.docs.map((doc) => doc.id)).toEqual(site.docs.map((doc) => doc.id));
    const records = reopened.docs.flatMap((doc) => doc.subformat?.records ?? []);
    expect(records.length).toBeGreaterThan(0);
    if (source === ".") {
        const classes = records.filter((record) => record.file.endsWith(".performance"));
        const speeds = records.filter((record) => record.file.endsWith(".speed"));
        const tasks = records.filter((record) => record.file.endsWith(".migration"));
        expect(tasks.some(({ data }) => data.id === "MIG-001")).toBe(true);
        expect(speeds.length).toBeGreaterThan(0);
        for (const speed of speeds)
            expect(classes.some((item) => item.file === speed.data.class)).toBe(true);
        for (const item of classes) {
            if (!item.data.latest_speed) continue;
            const latest = speeds.find((speed) => speed.file === item.data.latest_speed);
            expect(latest?.data.class).toBe(item.file);
            expect(latest?.data.median_ms).toBe(item.data.median_ms);
        }
    }
    for (const record of records) checkPaths(exported, record.data);
    const report = checkSite(exported, { only: ["render"] });
    expect(report.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
}
