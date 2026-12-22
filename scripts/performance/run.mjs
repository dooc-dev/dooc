import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { cpus, devNull, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { readManifest } from "../../dist/engine/compiler/manifest.js";
import {
    loadSubformat,
    parseSubformatRecord,
    subformatDirectory,
    validateSubformatRecord,
} from "../../dist/engine/compiler/subformats.js";
import { engineEnabled, loadedEngine, observeEngine } from "../../dist/engine/core/compute.js";
import { isolatedGitEnv } from "../dev-workspace.ts";
import { browserTrials } from "./browser.mjs";
import { measure, measuredFields, retire, selectClasses, speedData } from "./classes.ts";
import { observeTrial } from "./engine.ts";
import { fixtures } from "./fixtures.mjs";
import { summarize, summary } from "./report.ts";
import { nodeTrials } from "./workloads.mjs";

const { values } = parseArgs({
    options: {
        samples: { type: "string" },
        baseline: { type: "string" },
        compare: { type: "string" },
        record: { type: "boolean" },
        label: { type: "string" },
        class: { type: "string", multiple: true },
        "retire-feature": { type: "string" },
        "retire-class": { type: "string" },
        reason: { type: "string" },
    },
});
const samples = Number(values.samples ?? 5);
assert.ok(Number.isSafeInteger(samples) && samples > 0, "Use --samples with a positive integer");
const root = process.cwd();
const manifest = readManifest(root);

function collection(ext) {
    const config = manifest.subformats.find((item) => item.ext === ext);
    const format = loadSubformat(root, config);
    const folder = subformatDirectory(manifest, ext);
    function validate(source) {
        const data =
            typeof source === "string" ? parseSubformatRecord(source, config.format) : source;
        validateSubformatRecord(format, data);
        return data;
    }
    return { folder, validate };
}
const benchmarks = collection("performance");
const speeds = collection("speed");

function readReport(file) {
    const source = readFileSync(file, "utf8");
    if (file.endsWith(".speed")) {
        const speed = speeds.validate(source);
        assert.equal(
            speed.class_id,
            basename(speed.class, ".performance"),
            `Wrong class in ${file}`,
        );
        return {
            measured_at: speed.measured_at,
            run: speed.run,
            cases: { [speed.class_id]: speed },
        };
    }
    const report = JSON.parse(source);
    assert.ok(
        report?.run?.commit &&
            report.cases &&
            typeof report.cases === "object" &&
            !Array.isArray(report.cases),
        `Expected a performance report in ${file}`,
    );
    // Only the original TypeScript suite produced reports without engine information.
    const legacy =
        report.run.suite === 1 &&
        Object.values(report.cases).every((item) => item.engine === undefined);
    for (const [id, result] of Object.entries(report.cases)) {
        assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        if (legacy) result.engine = "TypeScript";
        speeds.validate(speedData(`${benchmarks.folder}/${id}.performance`, report, result));
    }
    return report;
}

const classes = new Map();
for (const file of readdirSync(benchmarks.folder)) {
    if (!file.endsWith(".performance")) continue;
    const id = file.slice(0, -".performance".length);
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    const path = `${benchmarks.folder}/${file}`;
    const source = readFileSync(path, "utf8");
    const data = benchmarks.validate(source);
    if (data.latest_speed) {
        const last = speeds.validate(readFileSync(data.latest_speed, "utf8"));
        assert.equal(last.class_id, id, `Wrong benchmark ID for ${data.latest_speed}`);
        assert.equal(last.class, path, `Wrong class for ${data.latest_speed}`);
        for (const field of measuredFields)
            assert.equal(data[field], last[field], `Inconsistent ${field} in ${path}`);
    }
    classes.set(id, { file: path, source, data });
}
const { selected, retired } = selectClasses(classes, values.class);
const selection = process.env.DOOC_ENGINE ?? "typescript";
const latest =
    selection === "typescript"
        ? "build/performance/latest.json"
        : `build/performance/latest-${selection}.json`;
const baseline = values.baseline ?? (existsSync(latest) ? latest : undefined);

function checkChanges(changes) {
    for (const { file, source } of classes.values()) {
        if (!changes.has(file)) continue;
        benchmarks.validate(changes.get(file));
        assert.equal(
            readFileSync(file, "utf8"),
            source,
            `Class edited during measurement: ${file}`,
        );
    }
}

function retireClasses() {
    const feature = values["retire-feature"];
    const id = values["retire-class"];
    assert.ok(
        (feature === undefined) !== (id === undefined) &&
            Object.keys(values).every((key) =>
                ["retire-feature", "retire-class", "reason"].includes(key),
            ),
        "Choose one retirement target with --reason and no measurement options",
    );
    const changes = retire(
        classes,
        feature === undefined ? { id } : { feature },
        values.reason ?? "",
        new Date().toISOString(),
    );
    checkChanges(changes);
    for (const [file, source] of changes) {
        writeFileSync(file, source);
        console.log(`Retired ${file}`);
    }
}

async function collect(temp) {
    process.env = {
        ...isolatedGitEnv(),
        GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: "1",
        DOOC_USER_DIR: join(temp, "user"),
    };
    const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
    const measured_at = new Date().toISOString();
    const run = {
        suite: 2,
        samples,
        commit: git("rev-parse", "HEAD"),
        dirty: Boolean(git("status", "--porcelain")),
        inputs: fixtures(temp),
        platform: `${process.platform}-${process.arch}`,
        cpu: cpus()[0]?.model ?? "unknown",
        node: process.version,
        git: git("--version"),
    };
    const times = new Map();
    async function time(id, operation) {
        if (!selected.has(id)) return operation();
        const observation = observeTrial(id, engineEnabled);
        observeEngine(observation.record);
        try {
            const start = performance.now();
            const value = await operation();
            const ms = performance.now() - start;
            const { engine, implementation, stats } = observation.result(loadedEngine());
            // The first compile fills caches. Its operation set can be larger
            // than a warm recompile, so keep it out of the measured cohort.
            if (!times.has(id)) {
                times.set(id, {
                    warmup: { engine, implementation, stats },
                    durations: [],
                    stats: [],
                });
                return value;
            }
            const trial = times.get(id);
            if (!trial.durations.length) Object.assign(trial, { engine, implementation });
            assert.equal(engine, trial.engine, `Engine changed between trials for ${id}`);
            assert.deepEqual(
                implementation,
                trial.implementation,
                `Operations changed between trials for ${id}`,
            );
            trial.durations.push(ms);
            if (stats) trial.stats.push(stats);
            return value;
        } finally {
            observeEngine();
        }
    }
    const bytes = await nodeTrials(temp, samples + 1, time, selected);
    const chromium = await browserTrials(join(temp, "handbook"), samples + 1, time, selected);
    assert.deepEqual(
        new Set(times.keys()),
        selected,
        "Each active class must have a measured workload",
    );
    const cases = {};
    for (const [id, { engine, durations: trials, implementation, stats, warmup }] of times) {
        assert.equal(trials.length, samples, id);
        cases[id] = summarize(trials, engine, bytes[id]);
        if (implementation) {
            cases[id].implementation = implementation;
            cases[id].boundary = { warmup, trials: stats };
        }
    }
    return {
        measured_at,
        label: values.label,
        retired,
        run: { ...run, chromium },
        peak_rss_mib: Math.round(process.resourceUsage().maxRSS / 1024),
        cases,
    };
}

function publish(report, previous) {
    const changes = new Map();
    const history = new Map();
    for (const [id, result] of Object.entries(report.cases)) {
        const record = classes.get(id);
        const next = measure(record, speeds.folder, report, result);
        speeds.validate(next.speed);
        changes.set(record.file, next.source);
        history.set(next.file, next.speed);
    }
    checkChanges(changes);
    const output = join(dirname(latest), report.measured_at.replaceAll(":", "-"));
    const markdown = summary(report, previous, values.baseline !== undefined);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    mkdirSync(join(output, "records"), { recursive: true });
    for (const [file, text] of [...history, ...changes]) {
        const path = join(output, "records", file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
    }
    writeFileSync(join(output, "report.json"), json);
    writeFileSync(join(output, "summary.md"), markdown);
    if (values.record) {
        mkdirSync(speeds.folder, { recursive: true });
        for (const [file, text] of history) writeFileSync(file, text, { flag: "wx" });
        for (const [file, text] of changes) writeFileSync(file, text);
    }
    if (!values.class) {
        writeFileSync(join(output, "latest.tmp"), json);
        renameSync(join(output, "latest.tmp"), latest);
    }
    console.log(markdown);
    console.log(`Saved ${output}${values.record ? " and recorded speeds" : ""}`);
}

if (values.compare !== undefined) {
    assert.ok(
        values.baseline &&
            Object.keys(values).every((key) => key === "compare" || key === "baseline"),
        "Use --compare with --baseline and no measurement or retirement options",
    );
    const current = readReport(values.compare);
    const previous = readReport(values.baseline);
    assert.ok(
        Object.keys(current.cases).some((id) => Object.hasOwn(previous.cases, id)),
        "The two results have no benchmark classes in common",
    );
    console.log(summary(current, previous, true));
} else if (values["retire-class"] !== undefined || values["retire-feature"] !== undefined) {
    retireClasses();
} else {
    assert.equal(values.reason, undefined, "--reason requires a retirement target");
    const previous = baseline ? readReport(baseline) : undefined;
    const temp = mkdtempSync(join(tmpdir(), "dooc-performance-"));
    try {
        publish(await collect(temp), previous);
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
