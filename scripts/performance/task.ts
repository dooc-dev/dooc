import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { manifestFile, parseManifestText } from "../../packages/engine/src/compiler/manifest.js";
import {
    loadSubformat,
    parseSubformatRecord,
    subformatDirectory,
    validateSubformatRecord,
} from "../../packages/engine/src/compiler/subformats.js";

// The handbook selects checks by name. Only this fixed list can start a process.
const checks = {
    Unit: ["test"],
    Browser: ["test:browser"],
    Packages: ["check:packages"],
    Binary: ["build:binary", "test:binary"],
} as const;

export interface MigrationTask extends Record<string, unknown> {
    id: string;
    title: string;
    status: string;
    target: string;
    depends_on: string[];
    classes: string[];
    checks: (keyof typeof checks)[];
    sources: string[];
    benchmark_gap?: string;
}

export function readTasks(root: string) {
    // Planning a first build needs the root registrations, before routing is available.
    const file = manifestFile(root);
    const manifest = parseManifestText(readFileSync(join(root, file), "utf8"), file, false);
    assert.deepEqual(manifest.errors, []);
    function collection(ext: string) {
        const config = manifest.subformats?.find((item) => item.ext === ext);
        const folder = subformatDirectory(manifest, ext);
        assert.ok(config && folder, `Missing ${ext} registration`);
        const format = loadSubformat(root, config);
        const records = new Map<string, Record<string, unknown>>();
        for (const file of readdirSync(join(root, folder))) {
            if (!file.endsWith(`.${ext}`)) continue;
            const source = readFileSync(join(root, folder, file), "utf8");
            const data = parseSubformatRecord(source, config.format);
            validateSubformatRecord(format, data);
            records.set(file.slice(0, -ext.length - 1), data);
        }
        return records;
    }
    const classes = collection("performance");
    const tasks = collection("migration") as Map<string, MigrationTask>;
    validateTasks(tasks, classes);
    return { tasks, classes };
}

export function validateTasks(
    tasks: Map<string, MigrationTask>,
    classes: Map<string, Record<string, unknown>>,
) {
    const pending = new Set<string>();
    const visited = new Set<string>();
    function visit(id: string) {
        if (visited.has(id)) return;
        const task = tasks.get(id);
        assert.ok(task, `Unknown migration task ${id}`);
        assert.equal(task.id, id, `Task ID must match ${id}.migration`);
        assert.ok(!pending.has(id), `Circular dependency at ${id}`);
        for (const name of task.classes)
            assert.ok(classes.has(name), `Unknown benchmark class ${name} in ${id}`);
        pending.add(id);
        for (const prerequisite of task.depends_on) visit(prerequisite);
        pending.delete(id);
        visited.add(id);
    }
    for (const id of tasks.keys()) visit(id);
}

interface Options {
    engine?: string;
    verify?: boolean;
    bench?: boolean;
    record?: boolean;
    samples?: string;
    "reuse-build"?: boolean;
}

export function planTask(
    task: MigrationTask,
    classes: Map<string, Record<string, unknown>>,
    options: Options,
) {
    const { verify, bench, samples, record } = options;
    const engine = options.engine ?? "wasm";
    assert.ok(["native", "wasm"].includes(engine), "Unknown benchmark engine");
    const reuse = options["reuse-build"];
    assert.ok(
        bench || (!record && samples === undefined),
        "--record and --samples require --bench",
    );
    assert.ok(!reuse || (bench && !verify), "Use --reuse-build only with --bench and no --verify");
    if (samples !== undefined)
        assert.ok(
            Number.isSafeInteger(Number(samples)) && Number(samples) > 0,
            "Invalid sample count",
        );
    const active = task.classes.filter((name) => classes.get(name)?.status === "Active");
    if (verify || bench)
        assert.ok(!["Deferred", "Retired"].includes(task.status), `${task.id} is ${task.status}`);
    if (bench) assert.ok(active.length, `No active benchmark classes for ${task.id}`);
    const preview = !verify && !bench;
    const commands: string[][] = [];
    const checking = verify || preview;
    if (!options.engine) {
        if (reuse) commands.push(["node", "scripts/build/profile.mjs", engine, "--supports"]);
        else commands.push(["pnpm", "run", checking ? "check:build" : "build"]);
    } else {
        if (checking)
            commands.push(
                ["pnpm", "exec", "biome", "check", "."],
                ["pnpm", "exec", "tsc", "--noEmit"],
            );
        if (!reuse) commands.push(["pnpm", "run", `build:${engine}`]);
        commands.push(["node", "scripts/build/profile.mjs", engine, "--supports"]);
    }
    if (checking) {
        commands.push(["pnpm", "run", "test:engine", engine]);
        for (const check of task.checks) {
            for (const script of checks[check]) commands.push(["pnpm", "run", script]);
            if (check === "Packages") commands.push(["pnpm", "run", "test:engine-package"]);
        }
    }
    if (bench || (preview && active.length))
        commands.push([
            "node",
            "--import",
            "tsx",
            "scripts/performance/run.mjs",
            ...active.flatMap((name) => ["--class", name]),
            "--label",
            task.id,
            ...(samples ? ["--samples", samples] : []),
            ...(record ? ["--record"] : []),
        ]);
    return commands;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            engine: { type: "string" },
            verify: { type: "boolean" },
            bench: { type: "boolean" },
            "reuse-build": { type: "boolean" },
            record: { type: "boolean" },
            samples: { type: "string" },
        },
    });
    const [id] = positionals;
    assert.ok(id && positionals.length === 1, "Supply one migration task ID such as MIG-011");
    const { tasks, classes } = readTasks(process.cwd());
    const task = tasks.get(id);
    assert.ok(task, `Unknown migration task ${id}`);
    const prerequisites = task.depends_on.map((key) => `${key} (${tasks.get(key)?.status})`);
    console.log(`${id} · ${task.title} · ${task.status}`);
    console.log(`Proposed target · ${task.target}`);
    console.log(`Prerequisites · ${prerequisites.join(", ") || "none"}`);
    if (task.benchmark_gap) console.log(task.benchmark_gap);
    const execute = values.verify || values.bench;
    if (!execute) console.log("Plan only. Use --verify for checks and --bench for timings.");
    const commands = planTask(task, classes, values);
    const engine = values.engine ?? "wasm";
    console.log(`Selected engine · ${engine}`);
    for (const [program, ...args] of commands) {
        assert.ok(program);
        console.log([program, ...args].join(" "));
        if (execute) {
            // Standalone binaries keep their own portable host. Benchmark and
            // unit processes must explicitly select the requested implementation.
            const portable = args.some((arg) => arg.endsWith(":binary"));
            execFileSync(program, args, {
                stdio: "inherit",
                env: {
                    ...process.env,
                    DOOC_ENGINE: portable ? "wasm" : engine,
                },
            });
        }
    }
}
