import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";
import {
    areaSuites,
    areas,
    browserSuites,
    seconds,
    suiteGroups,
    suiteNames,
} from "./browser-suites.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const all = ["smoke", ...suiteNames()];

it.each([
    [["README.md", "packages/server/src/cli.test.ts", ".github/workflows/check.yml"], []],
    [["dooc-docs/contents/release/0.0.1.release", "scripts/release/release.ts"], []],
    [["scripts/test/binary.mjs"], []],
    [["packages/frontend/src/llm-agent.ts"], ["smoke", "llm"]],
    [["scripts/test/llm.mjs"], ["smoke", "llm"]],
    [["scripts/test/schema-builder.mjs"], ["smoke", "subformats"]],
    [["scripts/test/application-html.mjs"], ["smoke"]],
    [
        ["packages/frontend/src/llm-agent.ts", "packages/frontend/src/document-versions-ui.ts"],
        ["smoke", "llm", "versions"],
    ],
    [["scripts/test/browser-fixture.mjs"], all.filter((name) => name !== "engine")],
    [["packages/frontend/src/edit-client.ts"], all],
    [["packages/frontend/src/llm-agent.ts", "pnpm-lock.yaml"], all],
    [["a-new-folder/index.ts"], all],
    [["scripts/test/run-browser.mjs"], all],
])("selects the suites for %j", (changed, expected) => {
    expect(browserSuites(changed)).toEqual(expected);
});

// These join every feature, so a feature's own suites are what exercise the import.
const shells = [
    "frontend/src/client-entry.ts",
    "frontend/src/document-application.ts",
    "frontend/src/edit-client.ts",
    "frontend/src/edit-textfile.ts",
    "frontend/src/llm-ui.ts",
    "frontend/src/manifest-client.ts",
    "frontend/src/resource-tab.ts",
    "frontend/src/ui-client.ts",
    "frontend/src/workspace-worker.ts",
    "server/src/application.ts",
    "server/src/cli.ts",
    "server/src/serve.ts",
    "workspace/src/browser-git.ts",
].map((path) => `packages/${path}`);

it("lists only modules used within their own feature", () => {
    const sources = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "packages"], {
        cwd: root,
        encoding: "utf8",
    })
        .split("\n")
        .filter((path) => /(?<!\.test)\.tsx?$/.test(path) && existsSync(join(root, path)));
    const leaks: string[] = [];
    const seen = new Set<string>();
    for (const importer of sources) {
        const text = readFileSync(join(root, importer), "utf8");
        for (const { fileName } of ts.preProcessFile(text).importedFiles) {
            if (!fileName.startsWith(".")) continue;
            const path = join(dirname(importer), fileName).replace(/\.js$/, ".ts");
            const needed = areaSuites(path);
            if (!needed) continue;
            seen.add(path);
            if (shells.includes(importer)) continue;
            const own = areaSuites(importer);
            if (!own?.every((suite) => needed.includes(suite)))
                leaks.push(`${importer} imports ${path}`);
        }
    }
    expect(leaks).toEqual([]);
    expect(seen.size).toBeGreaterThan(30);
});

it("names existing suites and paths", () => {
    for (const { suites, paths } of areas) {
        expect(suiteNames()).toEqual(expect.arrayContaining(suites));
        for (const path of paths) expect(existsSync(join(root, path)), path).toBe(true);
    }
    const listed = areas.flatMap(({ paths }) => paths);
    expect(new Set(listed).size).toBe(listed.length);
});

it("gives every selected suite to exactly one balanced runner", () => {
    expect(Object.keys(seconds).sort()).toEqual(suiteNames());
    const groups = suiteGroups(["smoke", ...suiteNames()]);
    expect(groups.join(" ").split(" ").sort()).toEqual(suiteNames());
    expect(groups.length).toBeLessThanOrEqual(10);
    expect(suiteGroups(["smoke", "llm"])).toEqual(["llm"]);
    expect(suiteGroups(["smoke"])).toEqual([]);
    expect(suiteGroups(["added-later", "llm"])).toEqual(["added-later", "llm"]);
});
