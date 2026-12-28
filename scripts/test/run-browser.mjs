// Run every Chromium suite, or the named ones: node scripts/test/run-browser.mjs reviews llm
import { spawnSync } from "node:child_process";
import { smoke, suiteNames } from "../ci/browser-suites.ts";

const known = suiteNames();
const names = process.argv.slice(2);
const unknown = names.filter((name) => !known.includes(name) && name !== "smoke");
if (unknown.length) {
    console.error(`Unknown suite: ${unknown.join(", ")}\nSuites: smoke ${known.join(" ")}`);
    process.exit(1);
}
const files = (names.length ? names : ["smoke", ...known]).map((name) =>
    name === "smoke" ? smoke : `scripts/test/${name}.browser.mjs`,
);
const { status } = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", "--test-concurrency=4", ...files],
    { stdio: "inherit" },
);
process.exit(status ?? 1);
