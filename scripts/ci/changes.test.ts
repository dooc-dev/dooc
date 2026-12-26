import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { changeScope, detect, lists, unneeded } from "./changes.js";

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it.each([
    [["README.md", "dooc-docs/contents/md/cli.md"], false, true],
    [["dooc-docs/contents/release/0.0.1.release"], false, true],
    [["packages/server/src/cli.test.ts", "scripts/test/browser.mjs"], true, false],
    [["scripts/test/reading-surface.mjs"], true, true],
    [["scripts/release/install.sh"], true, true],
    [[".github/workflows/check.yml", ".githooks/pre-commit"], true, false],
    [[".github/workflows/performance.yml"], true, true],
    [["dooc-docs/contents/migration/MIG-001.migration"], true, true],
    [["package.json"], true, true],
    [["a-new-folder/README.md"], true, true],
    [[], false, false],
])("selects the jobs for %j", (files, code, performance) => {
    expect(changeScope(files)).toEqual({ code, performance });
});

it("reports a listed test that no longer needs the prose", () => {
    const [first = "", ...rest] = lists.documentTests;
    const testResults = rest.map((name) => ({ name: `/work${name}`, status: "failed" }));
    const passed = { name: `/work${first}`, status: "passed" };
    expect(unneeded({ testResults: [passed, ...testResults] })).toEqual([first]);
    expect(unneeded({ testResults: [{ ...passed, status: "failed" }, ...testResults] })).toEqual(
        [],
    );
});

function repository() {
    const root = mkdtempSync(join(tmpdir(), "dooc-ci-changes-"));
    roots.push(root);
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-q", "-b", "main");
    const commit = (file: string, text: string) => {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
        git("add", "-A");
        git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", file);
        return git("rev-parse", "HEAD");
    };
    return { root, commit };
}

it("compares main with its last success, so skipped-over code is still checked", () => {
    const { root, commit } = repository();
    const released = commit("package.json", '{"version":"1.0.0","type":"module"}');
    const checked = commit("package.json", '{"version":"1.0.1","type":"module"}');
    const cancelled = commit("packages/a.ts", "code");
    commit("README.md", "two");
    const script = join(import.meta.dirname, "changes.ts");
    const scope = (base: string) =>
        execFileSync(
            process.execPath,
            [
                "--import",
                import.meta.resolve("tsx"),
                "--input-type=module",
                "-e",
                `import { detect } from ${JSON.stringify(script)};
                console.log(JSON.stringify(detect({ GITHUB_EVENT_NAME: "push" }, () => ${JSON.stringify(base)})));`,
            ],
            { cwd: root, encoding: "utf8" },
        );
    expect(JSON.parse(scope(checked))).toMatchObject({ code: true, performance: true });
    expect(JSON.parse(scope(cancelled))).toMatchObject({ code: false, performance: true });
    commit("package.json", '{"version":"1.0.2","type":"module"}');
    expect(JSON.parse(scope(cancelled))).toMatchObject({ code: false, performance: true });
    commit("package.json", '{"version":"1.0.2","type":"commonjs"}');
    expect(JSON.parse(scope(cancelled))).toMatchObject({ code: true, performance: true });
    expect(JSON.parse(scope(released))).toMatchObject({ code: true, performance: true });
    expect(JSON.parse(scope("0".repeat(40)))).toMatchObject({ code: true, performance: true });
});

it("runs everything without a base", () => {
    const all = { code: true, performance: true };
    expect(detect({ GITHUB_EVENT_NAME: "workflow_dispatch" })).toMatchObject(all);
    expect(detect({ GITHUB_EVENT_NAME: "push" }, () => "")).toMatchObject(all);
    expect(
        detect({ GITHUB_EVENT_NAME: "push" }, () => {
            throw new Error("API unavailable");
        }),
    ).toMatchObject(all);
});
