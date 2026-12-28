// Print the checks a staged tree needs as shell assignments. The Git hooks run this with Node.js alone.
import { browserSuites, suiteNames } from "./browser-suites.ts";
import { changedFiles, changeScope, checkedBase, everything, run } from "./changes.ts";

const [tree = "", mode] = process.argv.slice(2);

function head(): string | undefined {
    try {
        return run("git", ["rev-parse", "--verify", "--quiet", "HEAD"]);
    } catch {
        // The first commit of a repository.
        return undefined;
    }
}

const latest = head();
const base = latest && mode === "checked" ? checkedBase() : latest;
const files = base ? changedFiles([base, tree], base, tree) : [];
const scope = base ? changeScope(files) : everything;
const suites = base ? browserSuites(files) : ["smoke", ...suiteNames()];
console.error(base ? `${files.length} files changed since ${base}` : "No checked commit found");
console.log(`code=${scope.code}\nperformance=${scope.performance}\nsuites='${suites.join(" ")}'`);
