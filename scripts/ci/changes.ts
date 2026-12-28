// Select the CI jobs a change can affect. Uses Node.js alone, so it runs before any install.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Paths a job may skip, in .gitignore order: a later "!" entry keeps a path. Jobs that skip a
// list run without its files, so CI fails when a job starts to depend on one of them.
export const lists = {
    /** Only the docs job reads these. */
    prose: [
        "/README.md",
        "/dooc-docs/contents/md/",
        "/dooc-docs/contents/gif/",
        "/dooc-docs/contents/release/",
    ],
    /** Performance reads none of these. The handbook is its input. */
    unmeasured: [
        "*.test.ts",
        "/scripts/release/",
        "!/scripts/release/install.sh",
        "/scripts/test/",
        "!/scripts/test/reading-surface.mjs",
        "!/scripts/test/engine-probe.mjs",
        "/.githooks/",
        "/.github/workflows/",
        "!/.github/workflows/performance.yml",
        "!/.github/workflows/changes.yml",
    ],
    /** Tests that fail without the prose. The docs job runs them and checks that they do. */
    documentTests: [
        "/packages/engine/src/compiler/compile.test.ts",
        "/packages/engine/src/compiler/document-previews.test.ts",
        "/packages/engine/src/compiler/format.test.ts",
        "/packages/engine/src/compiler/markdown-html.test.ts",
        "/packages/engine/src/compiler/sample-workspaces.test.ts",
        "/packages/server/src/mcp.test.ts",
        "/packages/server/src/plugins/sample.test.ts",
        "/packages/server/src/self.test.ts",
        "/packages/server/src/serve.test.ts",
        "/scripts/dev-workspace.test.ts",
        "/scripts/performance/task.test.ts",
        "/scripts/release/record.test.ts",
        "/scripts/repository-artifacts.test.ts",
        "/scripts/test/viewer-catalog.test.ts",
    ],
};

function matches(path: string, pattern: string): boolean {
    if (pattern.startsWith("*")) return path.endsWith(pattern.slice(1));
    return pattern.endsWith("/") ? `/${path}`.startsWith(pattern) : `/${path}` === pattern;
}

export function listed(path: string, patterns: string[]): boolean {
    const last = patterns.findLast((pattern) => matches(path, pattern.replace(/^!/, "")));
    return last !== undefined && !last.startsWith("!");
}

/** Paths missing from the lists count as code, so a new folder is never skipped. */
export function changeScope(files: string[]) {
    return {
        code: files.some((file) => !listed(file, lists.prose)),
        performance: files.some((file) => !listed(file, lists.unmeasured)),
    };
}

/** Remove the listed files from a CI checkout. */
function isolate(names: string[]) {
    if (!process.env.CI) throw new Error("Refusing to remove files outside CI");
    const patterns = names.flatMap((name) => lists[name as keyof typeof lists]);
    const inverted = patterns.map((entry) => (entry[0] === "!" ? entry.slice(1) : `!${entry}`));
    run("git", ["sparse-checkout", "set", "--no-cone", "/*", ...inverted]);
}

/** Fail when a listed test passed in a Vitest report made without the prose. */
export function unneeded(report: { testResults: { name: string; status: string }[] }): string[] {
    return lists.documentTests.filter(
        (test) =>
            !report.testResults.some(
                ({ name, status }) => name.endsWith(test) && status === "failed",
            ),
    );
}

export const everything = { code: true, performance: true };
export const run = (command: string, args: string[]) =>
    execFileSync(command, args, { encoding: "utf8" }).trim();

/** A cancelled or failed run leaves its changes unchecked, so compare with the last success. */
function lastSuccess({ GITHUB_REPOSITORY, GITHUB_REF_NAME, WORKFLOW }: NodeJS.ProcessEnv): string {
    if (!GITHUB_REF_NAME) return "";
    return run("gh", [
        "api",
        `repos/${GITHUB_REPOSITORY}/actions/workflows/${WORKFLOW}/runs?branch=${encodeURIComponent(GITHUB_REF_NAME)}&event=push&status=success&per_page=1`,
        "--jq",
        ".workflow_runs[0].head_sha // empty",
    ]);
}

/** Release commits bump the version after running every check on it. */
function onlyVersionChanged(file: string, base: string, target: string): boolean {
    if (!/^(?:plugins\/)?package\.json$/.test(file)) return false;
    const [before, after] = [base, target].map((revision) =>
        JSON.stringify({ ...JSON.parse(run("git", ["show", `${revision}:${file}`])), version: "" }),
    );
    return before === after;
}

/** Paths that differ between two trees. A moved file counts at both paths. */
export function changedFiles(range: string[], base: string, target = "HEAD"): string[] {
    const output = run("git", ["diff", "--name-only", "--no-renames", "-z", ...range, "--"]);
    return output.split("\0").filter((file) => file && !onlyVersionChanged(file, base, target));
}

/** Commits whose Check and Performance runs both passed. */
function checkedCommits(): string[] {
    const [check = [], performance = []] = ["check.yml", "performance.yml"].map((workflow) =>
        run("gh", [
            "run",
            "list",
            `--workflow=${workflow}`,
            "--branch=main",
            "--event=push",
            "--status=success",
            "--limit=50",
            "--json=headSha",
            "--jq=.[].headSha",
        ]).split("\n"),
    );
    return check.filter((commit) => performance.includes(commit));
}

/** The nearest ancestor that passed the checks here or on GitHub. Later failures stay in scope. */
export function checkedBase(passed = checkedCommits): string | undefined {
    const format = "--format=%H %T %(trailers:key=Dooc-Local-Checks,valueonly,separator=%x20)";
    const log = run("git", ["log", "--first-parent", "-200", format]).split("\n");
    const commits = log.map((line) => line.split(" "));
    let remote: string[] = [];
    try {
        remote = passed();
    } catch (error) {
        console.error(`Could not read the GitHub runs: ${error}`);
    }
    return commits.find(
        ([commit = "", tree = "", ...trailers]) =>
            trailers.includes(tree) || remote.includes(commit),
    )?.[0];
}

export function detect(env: NodeJS.ProcessEnv, lookup = lastSuccess) {
    try {
        const base =
            env.GITHUB_EVENT_NAME === "pull_request"
                ? env.PULL_REQUEST_BASE
                : env.GITHUB_EVENT_NAME === "push"
                  ? lookup(env)
                  : undefined;
        if (!base) return { ...everything, reason: "No base to compare with" };
        const range = `${base}${env.GITHUB_EVENT_NAME === "pull_request" ? "..." : ".."}HEAD`;
        const files = changedFiles([range], base);
        return { ...changeScope(files), reason: `${files.length} files changed since ${base}` };
    } catch (error) {
        return { ...everything, reason: `Could not compare changes: ${error}` };
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const [command, ...args] = process.argv.slice(2);
    if (command === "isolate") isolate(args);
    else if (command === "document-tests")
        console.log(lists.documentTests.map((path) => path.slice(1)).join("\n"));
    else if (command === "verify-document-tests") {
        const extra = unneeded(JSON.parse(readFileSync(args[0] ?? "", "utf8")));
        if (extra.length) throw new Error(`These tests pass without prose: ${extra.join(", ")}`);
    } else {
        const { reason, ...scope } = detect(process.env);
        console.log(reason, scope);
        const lines = Object.entries(scope).map(([name, value]) => `${name}=${value}\n`);
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(""));
    }
}
