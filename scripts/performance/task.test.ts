import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { type MigrationTask, planTask, readTasks, validateTasks } from "./task.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const task: MigrationTask = {
    id: "MIG-100",
    title: "Check a candidate",
    status: "Candidate",
    target: "Wasm",
    depends_on: [],
    classes: ["compile", "old"],
    checks: ["Unit", "Browser", "Packages", "Binary"],
    sources: [],
};
const classes = new Map([
    ["compile", { status: "Active" }],
    ["old", { status: "Retired" }],
]);

it("validates the handbook task graph, benchmark references and proposed source files", () => {
    const { tasks, classes } = readTasks(root);
    expect(tasks.has("MIG-001")).toBe(true);
    for (const item of tasks.values()) {
        if (["Done", "Deferred", "Retired"].includes(item.status)) continue;
        for (const file of item.sources)
            expect(existsSync(join(root, file)), `${item.id} references ${file}`).toBe(true);
        const commands = planTask(item, classes, {});
        expect(commands[0]).toEqual(["pnpm", "run", "check:build"]);
        expect(commands.flat()).not.toContain("release");
    }
});

it("rejects mismatched IDs, missing prerequisites, cycles and unknown classes", () => {
    const check = (changes: Partial<typeof task>) =>
        validateTasks(new Map([[task.id, { ...task, ...changes }]]), classes);
    expect(() => check({ id: "MIG-101" })).toThrow(/match/);
    expect(() => check({ depends_on: ["MIG-999"] })).toThrow(/Unknown migration/);
    expect(() => check({ depends_on: [task.id] })).toThrow(/Circular/);
    expect(() => check({ classes: ["unknown"] })).toThrow(/Unknown benchmark/);
});

it("builds once, runs checks in order and labels only the linked active classes", () => {
    const commands = planTask(task, classes, {
        verify: true,
        bench: true,
        samples: "3",
        record: true,
    });
    expect(commands.slice(0, -1)).toEqual([
        ["pnpm", "run", "check:build"],
        ["pnpm", "run", "test:engine", "wasm"],
        ...[
            "test",
            "test:browser",
            "check:packages",
            "test:engine-package",
            "build:binary",
            "test:binary",
        ].map((script) => ["pnpm", "run", script]),
    ]);
    expect(commands.at(-1)).toEqual([
        "node",
        "--import",
        "tsx",
        "scripts/performance/run.mjs",
        "--class",
        "compile",
        "--label",
        task.id,
        "--samples",
        "3",
        "--record",
    ]);
    expect(planTask(task, classes, { bench: true })[0]).toEqual(["pnpm", "run", "build"]);
    expect(
        planTask(task, classes, { bench: true, samples: "3", record: true, "reuse-build": true }),
    ).toEqual([["node", "scripts/build/profile.mjs", "wasm", "--supports"], commands.at(-1)]);
    expect(planTask(task, classes, { verify: true })).toEqual(commands.slice(0, -1));
});

it("keeps missing workloads and incompatible options from starting the full suite", () => {
    for (const options of [
        { record: true },
        { engine: "auto" },
        { engine: "typescript" },
        { engine: "release" },
        { bench: true, samples: "0" },
        { "reuse-build": true },
        { verify: true, bench: true, "reuse-build": true },
    ])
        expect(() => planTask(task, classes, options)).toThrow();
    for (const changes of [
        { status: "Retired" },
        { status: "Deferred" },
        { classes: [] },
        { classes: ["old"] },
    ])
        expect(() => planTask({ ...task, ...changes }, classes, { bench: true })).toThrow();
});

it.each([
    "native",
    "wasm",
])("plans a verified %s build and checks the loaded implementation", (engine) => {
    const plan = planTask(task, classes, { engine, verify: true, bench: true });
    expect(plan).toContainEqual(["pnpm", "run", `build:${engine}`]);
    expect(plan).toContainEqual(["pnpm", "run", "test:engine", engine]);
    expect(plan).toContainEqual(["pnpm", "run", "test:engine-package"]);
    expect(plan.flat()).not.toContain("check:build");
    const reuse = planTask(task, classes, { engine, bench: true, "reuse-build": true });
    expect(reuse).toHaveLength(2);
    expect(reuse[0]).toEqual(["node", "scripts/build/profile.mjs", engine, "--supports"]);
    expect(reuse[1]).toEqual(plan.at(-1));
});
