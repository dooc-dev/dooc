// Path lists shared by the job and suite selection. Uses Node.js alone.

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
