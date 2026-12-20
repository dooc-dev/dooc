import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { readManifest } from "../../packages/engine/src/compiler/manifest.js";
import {
    loadSubformat,
    parseSubformatRecord,
    subformatDirectory,
    validateSubformatRecord,
} from "../../packages/engine/src/compiler/subformats.js";
import { type Benchmark, type ClassRecord, measure, retire, selectClasses } from "./classes.js";
import { type Report, summarize, summary } from "./report.js";

const report: Report = {
    measured_at: "2026-12-21T00:00:00.000Z",
    run: {
        suite: 1,
        samples: 3,
        commit: "a".repeat(40),
        dirty: false,
        inputs: "b".repeat(64),
        platform: "linux-x64",
        cpu: "Test CPU",
        node: "v22.22.0",
        git: "git version 2.43.0",
        chromium: "149.0.0",
    },
    peak_rss_mib: 200,
    cases: { compile: summarize([11, 10, 12], "TypeScript") },
};

it("reports the numeric median and maximum while keeping trial order", () => {
    expect(summarize([100, 20, 4, 2], "TypeScript", 4096)).toEqual({
        engine: "TypeScript",
        median_ms: 12,
        max_ms: 100,
        bytes: 4096,
        samples_ms: [100, 20, 4, 2],
    });
    expect(summarize([4, 22, 6], "Wasm").median_ms).toBe(6);
    expect(summarize([0], "Rust Native").max_ms).toBe(0);
    for (const times of [[], [Number.NaN], [1, -2], [Number.POSITIVE_INFINITY]])
        expect(() => summarize(times, "TypeScript")).toThrow();
});

it("compares matching operations across revisions and avoids misleading changes", () => {
    const previous = {
        ...report,
        run: { ...report.run, commit: "c".repeat(40), dirty: true },
        cases: { compile: summarize([9, 11, 10], "TypeScript") },
    };
    expect(summary(report)).toContain("No baseline");
    expect(summary(report, previous)).toContain("+10.0%");
    expect(summary({ ...report, run: { ...report.run, chromium: "not run" } }, previous)).toContain(
        "+10.0%",
    );
    expect(summary(previous, report)).toContain("-9.1%");
    expect(summary(report, { ...previous, cases: {} })).not.toContain("%");
    expect(
        summary(report, { ...previous, cases: { compile: summarize([0], "TypeScript") } }),
    ).not.toContain("%");
    for (const key of [
        "cpu",
        "inputs",
        "node",
        "chromium",
        "samples",
        "suite",
        "git",
        "platform",
    ]) {
        const other = { ...previous, run: { ...previous.run, [key]: "different" } };
        const markdown = summary(report, other);
        expect(markdown).toContain(`${key} changed`);
        expect(markdown).not.toContain("%");
    }
});

it("compares different engines only for an explicit baseline and matching inputs", () => {
    const previous = {
        ...report,
        cases: {
            compile: summarize([8, 10, 12], "TypeScript", 1024),
            index: summarize([4, 5, 6], "Rust Native"),
        },
    };
    const current = {
        ...report,
        cases: {
            compile: summarize([7, 8, 9], "Wasm", 2048),
            index: summarize([5, 6, 7], "Rust Native"),
        },
    };
    const automatic = summary(current, previous);
    expect(automatic).toContain("engine changed");
    expect(automatic).toContain("| compile | Wasm | 8 | 9 | — | — | — | 2048 | — |");
    expect(automatic).toContain("| index | Rust Native | 6 | 7 | Rust Native | 5 | +20.0%");
    const comparison = summary(current, previous, true);
    expect(comparison).toContain(
        "| compile | Wasm | 8 | 9 | TypeScript | 10 | -20.0% | 2048 | 1024 |",
    );
    const changed = { ...previous, run: { ...previous.run, inputs: "d".repeat(64) } };
    expect(summary(current, changed, true)).not.toContain("%");
});

function example(id: string, feature = "reader"): ClassRecord {
    return {
        file: `dooc-docs/contents/performance/${id}.performance`,
        source: `name: Open
feature: ${feature}
status: Active
priority: High # blocks editing
area: Reader
opportunity: Check startup.
`,
        data: { feature, status: "Active" },
    };
}
const speedFolder = "dooc-docs/contents/speed";

it("appends a distinct speed for each observation and keeps authored notes", () => {
    const record = example("reader-open");
    const first = measure(record, speedFolder, report, summarize([1, 2, 3], "TypeScript", 4096));
    const previous = parseSubformatRecord(first.source, "yaml") as unknown as Benchmark;
    expect(previous).toMatchObject({
        engine: "TypeScript",
        bytes: 4096,
        median_ms: 2,
        latest_speed: first.file,
    });
    const next = { ...record, source: first.source, data: previous };
    const second = measure(
        next,
        speedFolder,
        { ...report, measured_at: "2026-12-22T00:00:00.000Z", label: "After" },
        summarize([2, 5, 7], "Wasm"),
    );
    expect(first.file).not.toBe(second.file);
    expect(second.source).toContain("priority: High # blocks editing");
    expect(second.source).not.toContain("bytes:");
    expect(parseSubformatRecord(second.source, "yaml")).toMatchObject({
        engine: "Wasm",
        latest_speed: second.file,
    });
    expect(parseSubformatRecord(second.speed, "yaml")).toMatchObject({
        class: record.file,
        engine: "Wasm",
        label: "After",
        median_ms: 5,
        max_ms: 7,
        run: report.run,
    });
    expect(parseSubformatRecord(first.speed, "yaml")).toMatchObject({
        engine: "TypeScript",
        bytes: 4096,
        median_ms: 2,
    });
    expect(() => measure(next, speedFolder, report, summarize([1], "Wasm"))).toThrow(/newer/);
    expect(() =>
        measure({ ...record, source: "broken: [" }, speedFolder, report, summarize([1], "Wasm")),
    ).toThrow();
});

it("retires a feature without changing unrelated classes or removing old observations", () => {
    const classes = new Map([
        ["open", example("open")],
        ["navigate", example("navigate")],
        ["compile", example("compile", "compiler")],
    ]);
    const open = classes.get("open");
    if (!open) throw new Error("Missing open class");
    const before = measure(open, speedFolder, report, summarize([11], "Rust Native"));
    open.source = before.source;
    const changes = retire(classes, { feature: "reader" }, "Reader removed", report.measured_at);
    expect(changes.size).toBe(2);
    expect(changes.get(open.file)).toContain(before.file);
    expect(changes.get(open.file)).toContain("engine: Rust Native");
    expect(changes.has(example("compile").file)).toBe(false);
    for (const item of classes.values()) {
        const source = changes.get(item.file);
        if (!source) continue;
        const data = parseSubformatRecord(source, "yaml");
        expect(data).toMatchObject({
            status: "Retired",
            retirement_reason: "Reader removed",
            retired_at: report.measured_at,
        });
        item.data = data as unknown as Benchmark;
        item.source = source;
    }
    expect(selectClasses(classes)).toEqual({
        selected: new Set(["compile"]),
        retired: ["open", "navigate"],
    });
    expect(() => selectClasses(classes, ["open"])).toThrow(/Retired/);
    expect(() => selectClasses(classes, ["other"])).toThrow(/Unknown/);
    expect(() => measure(open, speedFolder, report, summarize([4], "Rust Native"))).toThrow(
        /Retired/,
    );
    expect(() => retire(classes, { feature: "reader" }, "Old", report.measured_at)).toThrow();
    expect(() => retire(classes, { id: "compile" }, "  ", report.measured_at)).toThrow(/reason/);
    expect(retire(classes, { id: "compile" }, "Removed", report.measured_at).size).toBe(1);
    expect(selectClasses(classes, ["compile", "compile"]).selected).toEqual(new Set(["compile"]));
});

it("compares output bytes independently of a zero timing baseline", () => {
    const previous = { ...report, cases: { zip: summarize([0], "TypeScript", 4096) } };
    const current = { ...report, cases: { zip: summarize([2], "TypeScript", 3072) } };
    expect(summary(current, previous)).toContain(
        "| zip | TypeScript | 2 | 2 | TypeScript | 0 | — | 3072 | -1024 |",
    );
});

it("validates every class, its history and retirement using the registered schemas", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const manifest = readManifest(root);
    function collection(ext: string) {
        const config = manifest.subformats?.find((type) => type.ext === ext);
        if (!config) throw new Error(`Missing ${ext} registration`);
        const format = loadSubformat(root, config);
        const folder = subformatDirectory(manifest, ext);
        if (!folder) throw new Error(`Missing ${ext} folder`);
        const validate = (source: string) => {
            const data = parseSubformatRecord(source, config.format);
            validateSubformatRecord(format, data);
            return data;
        };
        const records = new Map(
            readdirSync(join(root, folder))
                .filter((file) => file.endsWith(`.${ext}`))
                .map((name) => {
                    const file = `${folder}/${name}`;
                    const source = readFileSync(join(root, file), "utf8");
                    return [file, { file, source, data: validate(source) }] as const;
                }),
        );
        return { folder, format, validate, template: validate(format.template), records };
    }
    const benchmarks = collection("performance");
    const speeds = collection("speed");
    const latest = new Map<string, string>();
    for (const { file, data } of speeds.records.values()) {
        const id = String(data.class);
        expect(id).toBe(`${benchmarks.folder}/${data.class_id}.performance`);
        expect(benchmarks.records.has(id), file).toBe(true);
        const prior = latest.get(id);
        if (
            !prior ||
            String(speeds.records.get(prior)?.data.measured_at) < String(data.measured_at)
        )
            latest.set(id, file);
    }
    for (const record of benchmarks.records.values()) {
        expect(record.data.latest_speed, record.file).toBe(latest.get(record.file));
        const last = speeds.records.get(String(record.data.latest_speed));
        for (const key of ["engine", "median_ms", "max_ms", "measured_at", "bytes"])
            expect(record.data[key]).toEqual(last?.data[key]);
    }
    const sample = example("new");
    for (const engine of ["TypeScript", "Rust Native", "Wasm"] as const) {
        const next = measure(sample, speeds.folder, report, summarize([3, 4, 6], engine));
        expect(benchmarks.validate(next.source).engine).toBe(engine);
        expect(speeds.validate(next.speed).engine).toBe(engine);
        expect(() => benchmarks.validate(next.source.replace(`engine: ${engine}\n`, ""))).toThrow();
    }
    const retired = retire(
        new Map([["new", sample]]),
        { id: "new" },
        "Removed",
        report.measured_at,
    );
    benchmarks.validate(retired.get(sample.file) ?? "");
    for (const invalid of [
        { priority: "Unknown" },
        { engine: "TypeScript" },
        { status: "Retired" },
        { retired_at: report.measured_at },
        { median_ms: 1 },
    ]) {
        expect(() =>
            validateSubformatRecord(benchmarks.format, { ...benchmarks.template, ...invalid }),
        ).toThrow();
    }
    for (const invalid of [
        { class: "other.md" },
        { engine: "Unrecognized" },
        { engine: undefined },
        { max_ms: -1 },
        { measured_at: "yesterday" },
        { bytes: -1 },
        { run: { ...report.run, samples: 0 } },
    ]) {
        expect(() =>
            validateSubformatRecord(speeds.format, { ...speeds.template, ...invalid }),
        ).toThrow();
    }
});
