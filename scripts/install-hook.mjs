import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const gitPath = (...args) =>
    resolve(
        execFileSync("git", ["rev-parse", "--path-format=absolute", ...args], {
            encoding: "utf8",
        }).trim(),
    );
const hook = gitPath("--git-path", "hooks/pre-commit");
const tracked = join(gitPath("--show-toplevel"), ".githooks/pre-commit");
const launcher = `#!/bin/sh
hook="$(git rev-parse --show-toplevel)/.githooks/pre-commit"
if [ -x "$hook" ]; then exec "$hook" "$@"; fi
`;

if (hook !== tracked) {
    const existing = lstatSync(hook, { throwIfNoEntry: false });
    if (
        hook !== join(gitPath("--git-common-dir"), "hooks/pre-commit") ||
        (existing && (!existing.isFile() || readFileSync(hook, "utf8") !== launcher))
    ) {
        throw new Error(
            `Your Git hooks use ${hook}. Invoke .githooks/pre-commit from that hook to enable the dooc checks.`,
        );
    }
    if (!existing) {
        mkdirSync(dirname(hook), { recursive: true });
        writeFileSync(hook, launcher, { flag: "wx", mode: 0o755 });
    }
}
console.log(`Enabled the dooc pre-commit hook at ${hook}`);
