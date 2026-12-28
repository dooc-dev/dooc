// Select the Chromium suites a change can affect. Uses Node.js alone, so hooks can run it before any install.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listed, lists } from "./paths.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = "scripts/test/";
const suffix = ".browser.mjs";
const runner = `${folder}run-browser.mjs`;

/** The "smoke" suite. Standalone pages load every bundle, so any browser run includes them. */
export const smoke = `${folder}application-html.mjs`;

/** Paths no browser scenario reads, in .gitignore order. */
export const unused = [
    ...lists.prose,
    "*.test.ts",
    "/.githooks/",
    "/.github/",
    "/scripts/ci/",
    "/scripts/performance/",
    "/scripts/release/",
    "/scripts/install-hook.mjs",
    "/AGENTS.md",
];

/**
 * Modules of a single feature. Unlisted paths run every suite. browser-suites.test.ts fails when a
 * listed module gets an importer outside its feature: remove the entry or add the suites it needs.
 */
export const areas: { suites: string[]; paths: string[] }[] = [
    {
        suites: ["branches", "reviews", "workspaces"],
        paths: [
            "packages/frontend/src/branch-pull-requests.ts",
            "packages/frontend/src/branch-sync.ts",
            "packages/frontend/src/edit-branch-conflicts.ts",
            "packages/frontend/src/edit-branch-pager.ts",
            "packages/frontend/src/edit-provider-review.ts",
            "packages/frontend/src/git-branches.ts",
            "packages/frontend/src/git-ui.ts",
            "packages/frontend/src/merge-history.ts",
            "packages/frontend/src/pull-request-merge.ts",
            "packages/workspace/src/browser-git-conflicts.ts",
        ],
    },
    {
        suites: ["versions"],
        paths: [
            "packages/frontend/src/document-versions-ui.ts",
            "packages/server/src/document-diff-cli.ts",
            "packages/server/src/document-diff-sources.ts",
        ],
    },
    {
        suites: ["documents", "file-viewers", "files", "subformats", "viewers"],
        paths: [
            "packages/frontend/src/extensions-ui.ts",
            "packages/frontend/src/file-viewer-host.ts",
            "packages/frontend/src/file-viewer-panel.ts",
            "packages/frontend/src/inline-rule-views.ts",
            "packages/frontend/src/openapi-viewer.ts",
            "packages/frontend/src/project-viewers.ts",
            "packages/frontend/src/url-viewers.ts",
            "packages/server/src/file-viewer-package.ts",
        ],
    },
    {
        // Only the catalog opens these formats.
        suites: ["file-viewers", "files", "viewers"],
        paths: [
            "packages/frontend/src/file-viewers/audio-data.ts",
            "packages/frontend/src/file-viewers/audio.ts",
            "packages/frontend/src/file-viewers/calendar.ts",
            "packages/frontend/src/file-viewers/calendar/",
            "packages/frontend/src/file-viewers/dooc-model-viewer.ts",
            "packages/frontend/src/file-viewers/font-variations.ts",
            "packages/frontend/src/file-viewers/font.ts",
            "packages/frontend/src/file-viewers/lottie.ts",
            "packages/frontend/src/file-viewers/lottie/",
            "packages/frontend/src/file-viewers/map.ts",
            "packages/frontend/src/file-viewers/map/",
            "packages/frontend/src/file-viewers/model/",
            "packages/frontend/src/file-viewers/psd.ts",
            "packages/frontend/src/file-viewers/psd/",
        ],
    },
    {
        suites: ["llm"],
        paths: [
            "packages/frontend/src/llm-agent.ts",
            "packages/frontend/src/llm-models.ts",
            "packages/frontend/src/llm-store.ts",
            "packages/frontend/src/llm-style.ts",
        ],
    },
    {
        suites: ["integrations"],
        paths: [
            "packages/frontend/src/editor-presence.ts",
            "packages/frontend/src/mcp-client.ts",
            "packages/frontend/src/web-mcp.ts",
            "packages/server/src/bundled-skills.ts",
            "packages/server/src/editor-collab-server.ts",
            "packages/server/src/mcp-http-transport.ts",
            "packages/server/src/mcp-http.ts",
            "packages/server/src/mcp-relay-entry.ts",
            "packages/server/src/mcp-relay-stdio.ts",
            "packages/server/src/mcp-relay.ts",
            "packages/workspace/src/mcp-relay-client.ts",
        ],
    },
    {
        suites: ["navigation", "reading"],
        paths: [
            "packages/frontend/src/continuous-reading.ts",
            "packages/frontend/src/link-graph-style.ts",
            "packages/frontend/src/link-graph-ui.ts",
            "packages/frontend/src/link-graph-viewport.ts",
            "packages/frontend/src/page-jump.ts",
        ],
    },
    {
        suites: ["documents", "reading"],
        paths: ["packages/frontend/src/link-preview.ts"],
    },
    {
        suites: ["documents", "files", "navigation", "subformats", "workspaces"],
        paths: [
            "packages/frontend/src/date-picker.ts",
            "packages/frontend/src/edit-subformat-form.ts",
            "packages/frontend/src/json-schema.ts",
        ],
    },
];

export function suiteNames(): string[] {
    return readdirSync(join(root, folder))
        .filter((file) => file.endsWith(suffix))
        .map((file) => file.slice(0, -suffix.length))
        .sort();
}

/** The suites listed for a path, or undefined when every suite must run. */
export function areaSuites(path: string): string[] | undefined {
    return areas.find(({ paths }) =>
        paths.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry)),
    )?.suites;
}

/** Test scripts reachable from each suite, including the page scripts it injects by name. */
function scripts(): Map<string, Set<string>> {
    const known = new Set(readdirSync(join(root, folder)));
    const read = (file: string) => readFileSync(join(root, folder, file), "utf8");
    const reach = (file: string, seen: Set<string>) => {
        if (seen.has(file) || !known.has(file)) return seen;
        seen.add(file);
        const source = read(file);
        for (const name of known) {
            if (!name.endsWith(".mjs")) continue;
            const stem = name.slice(0, -4);
            if (source.includes(`./${name}"`) || source.includes(`"${stem}"`)) reach(name, seen);
        }
        return seen;
    };
    const files = new Map(suiteNames().map((suite) => [suite, reach(suite + suffix, new Set())]));
    return files.set("smoke", reach("application-html.mjs", new Set()));
}

/** Suites to run for the changed paths, or none when no scenario can notice the change. */
export function browserSuites(changed: string[]): string[] {
    const selected = new Set<string>();
    let reachable: Map<string, Set<string>> | undefined;
    for (const path of changed) {
        if (listed(path, unused)) continue;
        let suites = areaSuites(path) ?? suiteNames();
        if (path.startsWith(folder) && path !== runner) {
            reachable ??= scripts();
            const file = path.slice(folder.length);
            // Package checks and removed scripts belong to no suite.
            suites = [...reachable].flatMap(([suite, files]) => (files.has(file) ? [suite] : []));
        }
        for (const suite of suites) selected.add(suite);
    }
    return selected.size ? [...new Set(["smoke", ...[...selected].sort()])] : [];
}

/** Scenario seconds measured on 2026-12-28. They only balance the hosted runners. */
export const seconds: Record<string, number> = {
    appearance: 213,
    branches: 195,
    documents: 128,
    engine: 23,
    "file-viewers": 141,
    files: 77,
    integrations: 149,
    llm: 72,
    navigation: 271,
    reading: 146,
    reviews: 217,
    subformats: 194,
    versions: 125,
    viewers: 119,
    workspaces: 228,
};

/** Split suites over hosted runners, filling each up to a limit. The package job runs smoke. */
export function suiteGroups(suites: string[], limit = 300): string[] {
    const groups: { names: string[]; total: number }[] = [];
    const cost = (name: string) => seconds[name] ?? limit;
    const pending = suites.filter((name) => name !== "smoke");
    for (const name of pending.sort((a, b) => cost(b) - cost(a))) {
        const group = groups.find(({ total }) => total + cost(name) <= limit);
        if (group) {
            group.names.push(name);
            group.total += cost(name);
        } else groups.push({ names: [name], total: cost(name) });
    }
    return groups.map(({ names }) => names.join(" "));
}
