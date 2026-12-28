import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

function workflow(name: string) {
    return parse(
        readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), "utf8"),
    );
}

const expression = (value: string) => `\${{ ${value} }}`;

it("starts publication after shared tests and attaches each tested platform independently", () => {
    const { jobs } = workflow("release");
    const platforms = {
        "linux-x64": ["ubuntu-24.04", "bun-linux-x64-baseline"],
        "linux-arm64": ["ubuntu-24.04-arm", "bun-linux-arm64"],
        "darwin-x64": ["macos-15-intel", "bun-darwin-x64"],
        "darwin-arm64": [
            expression("vars.DOOC_MACOS_ARM64_RUNNER || 'macos-15'"),
            "bun-darwin-arm64",
        ],
    };
    expect(jobs.release.needs).toEqual(["unit", "prepare"]);
    const commands = jobs.release.steps.map((step: { run?: string }) => step.run ?? "").join("\n");
    expect(commands).toContain('npm publish "build/packages/$ARCHIVE"');
    expect(commands).toContain("--draft=false --latest=false");
    const native = workflow("binaries");
    expect(native.permissions).toEqual({ contents: "read" });
    expect(native.jobs.build["runs-on"]).toBe(expression("inputs.runner"));
    const steps: { run?: string; uses?: string; if?: string }[] = native.jobs.build.steps;
    expect(steps[0]).toMatchObject({
        if: "inputs.platform == 'darwin-arm64'",
        run: 'test "$RUNNER_OS/$RUNNER_ARCH" = macOS/ARM64',
    });
    const test = steps.findIndex((step) => step.run === "pnpm test:binary");
    expect(test).toBeGreaterThan(0);
    expect(steps[test]?.if).toBeUndefined();
    expect(
        steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact")),
    ).toBeGreaterThan(test);
    for (const [platform, [runner, target]] of Object.entries(platforms)) {
        expect(jobs[platform].needs).toBeUndefined();
        expect(jobs[platform].uses).toBe("./.github/workflows/binaries.yml");
        expect(jobs[platform].with).toEqual({
            platform,
            runner,
            target,
            bump: expression("inputs.bump"),
        });
        const publish = jobs[`publish-${platform}`];
        expect(publish.needs).toEqual(["release", platform]);
        expect(publish.uses).toBe("./.github/workflows/publish-binary.yml");
        expect(publish.with).toEqual({
            tag: expression("needs.release.outputs.tag"),
            commit: expression("needs.release.outputs.commit"),
            archive: expression(`needs.${platform}.outputs.archive`),
        });
    }
    expect(jobs.finalize.needs.sort()).toEqual(
        ["release", ...Object.keys(platforms).map((name) => `publish-${name}`)].sort(),
    );
    expect(jobs.finalize.steps.at(-1).run).toBe('gh release edit "$TAG" --latest');
});

it("only honors a matching head tree for push jobs and keeps release checks independent", () => {
    const { jobs } = workflow("check");
    for (const job of [jobs.changes, jobs.check, workflow("performance").jobs.changes]) {
        expect(job.if).toContain("github.event_name != 'push' ||");
        expect(job.if).toContain("!github.event.head_commit.tree_id ||");
        expect(job.if).toContain(
            "!contains(github.event.head_commit.message, format('Dooc-Local-Checks: {0}', github.event.head_commit.tree_id))",
        );
    }
    expect(jobs.check.if).toContain("!cancelled()");
    expect(jobs.check.needs).toEqual(["changes", "unit", "package", "browser", "docs"]);
    // Every release runs all checks, whatever changed.
    expect(JSON.stringify(workflow("release"))).not.toContain("changes.yml");
    for (const name of [
        "release",
        "unit",
        "binaries",
        "publish-binary",
        "publish-plugin",
        "rust-engine",
    ])
        expect(JSON.stringify(workflow(name))).not.toContain("Dooc-Local-Checks");
});

it("compiles Rust from source for every published file", () => {
    for (const name of ["binaries", "publish-binary", "publish-plugin"])
        expect(JSON.stringify(workflow(name))).not.toContain("rust-output");
    const { prepare, release } = workflow("release").jobs;
    expect(JSON.stringify([prepare, release])).not.toContain("rust-output");
});
