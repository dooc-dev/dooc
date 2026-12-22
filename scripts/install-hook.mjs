import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const gitPath = (...args) =>
    resolve(
        execFileSync("git", ["rev-parse", "--path-format=absolute", ...args], {
            encoding: "utf8",
        }).trim(),
    );
const root = gitPath("--show-toplevel");
const common = gitPath("--git-common-dir");
// Validate both destinations before changing either hook.
const hooks = ["pre-commit", "commit-msg"].map((name) => {
    const hook = gitPath("--git-path", `hooks/${name}`);
    const launcher = `#!/bin/sh
hook="$(git rev-parse --show-toplevel)/.githooks/${name}"
if [ -x "$hook" ]; then exec "$hook" "$@"; fi
`;
    if (hook === join(root, ".githooks", name)) return { name, hook };
    const existing = lstatSync(hook, { throwIfNoEntry: false });
    if (
        hook !== join(common, "hooks", name) ||
        (existing && (!existing.isFile() || readFileSync(hook, "utf8") !== launcher))
    ) {
        throw new Error(
            `Your Git hooks use ${hook}. Invoke .githooks/${name} from that hook to enable the dooc checks.`,
        );
    }
    return { name, hook, launcher: existing ? undefined : launcher };
});
for (const { name, hook, launcher } of hooks) {
    if (launcher) {
        mkdirSync(dirname(hook), { recursive: true });
        writeFileSync(hook, launcher, { flag: "wx", mode: 0o755 });
    }
    console.log(`Enabled the dooc ${name} hook at ${hook}`);
}
