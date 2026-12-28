import { execFileSync, spawnSync } from "node:child_process";
import {
    chmodSync,
    copyFileSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { suiteNames } from "./ci/browser-suites.js";
import { lists } from "./ci/paths.js";

it("runs the checks a staged change needs, blocks failures and records local results", {
    // Each commit starts Node.js and Git several times.
    timeout: 60_000,
}, () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-hook-test-"));
    try {
        const repo = join(root, "working checkout");
        const bin = join(root, "bin");
        const scratch = join(root, "tmp");
        for (const directory of [repo, bin, scratch]) mkdirSync(directory);
        const calls = join(root, "calls");
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            TMPDIR: scratch,
            HOOK_CALLS: calls,
            GIT_CONFIG_GLOBAL: devNull,
            GIT_CONFIG_NOSYSTEM: "1",
            DOOC_PRECOMMIT: undefined,
            VITEST_MAX_WORKERS: undefined,
        };
        const git = (...args: string[]) =>
            execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: "pipe" }).trim();
        const pnpm = join(bin, "pnpm");
        writeFileSync(
            pnpm,
            `#!/bin/sh
set -eu
test -z "\${DOOC_PRECOMMIT:-}"
printf '%s\\n' "$*" >> "$HOOK_CALLS"
test "$*" != "\${FAIL_COMMAND:-}"
if [ "$1 $2" = 'run check' ] || [ "$1 $2" = 'run test' ]; then
    printf '%s' "$VITEST_MAX_WORKERS" > "$HOOK_CALLS.workers"
fi
if [ "$1 $2" = 'run test:browser' ] || [ "$1 $2" = 'run check' ]; then
    test "$(cat packages/input.txt)" = "staged again"
fi
`,
        );
        chmodSync(pnpm, 0o755);
        // No GitHub runs are visible, so only local trailers can be a base.
        writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
        chmodSync(join(bin, "gh"), 0o755);
        for (const folder of ["ci", "test"])
            cpSync(new URL(folder, import.meta.url), join(repo, "scripts", folder), {
                recursive: true,
            });
        git("init", "-b", "main");
        git("config", "user.name", "Hook Test");
        git("config", "user.email", "hook@dooc.invalid");
        mkdirSync(join(repo, ".githooks"));
        for (const name of ["pre-commit", "commit-msg"]) {
            const hook = join(repo, ".githooks", name);
            copyFileSync(new URL(`../.githooks/${name}`, import.meta.url), hook);
            chmodSync(hook, 0o755);
        }
        const installer = fileURLToPath(new URL("./install-hook.mjs", import.meta.url));
        const installed = join(repo, ".git/hooks/pre-commit");
        const messageHook = join(repo, ".git/hooks/commit-msg");
        const customHook = "#!/bin/sh\necho 'existing checks'\n";
        writeFileSync(messageHook, customHook);
        expect(spawnSync(process.execPath, [installer], { cwd: repo, env }).status).toBe(1);
        expect(readFileSync(messageHook, "utf8")).toBe(customHook);
        expect(existsSync(installed)).toBe(false);
        rmSync(messageHook);
        execFileSync(process.execPath, [installer], { cwd: repo, env });
        execFileSync(process.execPath, [installer], { cwd: repo, env });
        mkdirSync(join(repo, "packages"));
        const input = join(repo, "packages/input.txt");
        writeFileSync(input, "staged\n");
        git("add", ".");
        // GitHub checks the push, so an ordinary commit does not wait.
        git("commit", "-m", "Commit without local checks");
        expect(existsSync(calls)).toBe(false);
        env.DOOC_PRECOMMIT = "browser";
        writeFileSync(input, "staged again\n");
        git("add", input);
        writeFileSync(input, "unstaged\n");
        git("commit", "-m", "Add browser input");
        expect(git("show", "HEAD:packages/input.txt")).toBe("staged again");
        expect(readFileSync(input, "utf8")).toBe("unstaged\n");
        const every = `run test:browser smoke ${suiteNames().join(" ")}`;
        const recorded = () => readFileSync(calls, "utf8").trim().split("\n");
        const install = "install --frozen-lockfile --prefer-offline";
        expect(recorded()).toEqual([install, "run build", every]);

        git("add", "packages/input.txt");
        expect(
            spawnSync("git", ["commit", "-m", "Fail browser check"], { cwd: repo, env }).status,
        ).toBe(1);
        expect(git("show", "HEAD:packages/input.txt")).toBe("staged again");
        expect(git("show", ":packages/input.txt")).toBe("unstaged");
        git("restore", "--staged", "packages/input.txt");
        mkdirSync(join(repo, "rust"));
        writeFileSync(join(repo, "rust/lib.rs"), "pub const VERSION: u32 = 1;\n");
        git("add", "rust");
        const previous = readFileSync(calls, "utf8");
        git("commit", "-m", "Update the workspace engine");
        expect(readFileSync(calls, "utf8").slice(previous.length)).toContain(every);

        mkdirSync(join(repo, "packages/frontend/src"), { recursive: true });
        const feature = join(repo, "packages/frontend/src/llm-agent.ts");
        writeFileSync(feature, "export {};\n");
        git("add", feature);
        writeFileSync(calls, "");
        git("commit", "-m", "Change one feature");
        expect(recorded()).toEqual([install, "run build", "run test:browser smoke llm"]);
        writeFileSync(join(repo, "packages/frontend/src/llm-agent.test.ts"), "export {};\n");
        git("add", "packages/frontend");
        writeFileSync(calls, "");
        git("commit", "-m", "Test one feature");
        expect(readFileSync(calls, "utf8")).toBe("");

        mkdirSync(join(repo, "dooc-docs/contents/md"), { recursive: true });
        writeFileSync(join(repo, "dooc-docs/contents/md/guide.md"), "# Guide\n");
        git("add", "dooc-docs");
        const before = readFileSync(calls, "utf8");
        git("commit", "-m", "Document the guide");
        expect(readFileSync(calls, "utf8")).toBe(before);
        expect(readdirSync(scratch)).toEqual([]);

        const all = [
            install,
            "run check",
            "run test:engine wasm",
            "run test:engine-package",
            "run build:binary",
            "run test:binary",
            "run performance:measure",
        ];
        const guide = join(repo, "dooc-docs/contents/md/guide.md");
        const receipt = join(repo, ".git/dooc-checked-tree");
        env.DOOC_PRECOMMIT = "ci";
        writeFileSync(calls, "");
        writeFileSync(guide, "# More\n");
        git("add", "dooc-docs");
        git("commit", "-m", "Run checks without opting out");
        expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual(all);
        const workers = () => Number(readFileSync(`${calls}.workers`, "utf8"));
        expect(workers()).toBeGreaterThanOrEqual(1);
        expect(workers()).toBeLessThanOrEqual(4);
        expect(git("log", "-1", "--format=%B")).not.toContain("Dooc-Local-Checks");
        expect(existsSync(receipt)).toBe(false);

        env.DOOC_PRECOMMIT = "skip-actions";
        env.VITEST_MAX_WORKERS = "6";
        writeFileSync(guide, "# Next\n");
        git("add", "dooc-docs");
        const tree = git("write-tree");
        const previousHead = git("rev-parse", "HEAD");
        // Without a checked ancestor, everything GitHub would run is in scope.
        const hosted = [
            install,
            "run check:build",
            "run check:docs",
            "run test:package",
            "run test",
            "run test:install",
            "run test:plugin-package",
            every,
            "run performance:measure",
        ];
        for (const failure of hosted) {
            writeFileSync(receipt, tree);
            const result = spawnSync("git", ["commit", "-m", "Should fail"], {
                cwd: repo,
                env: { ...env, FAIL_COMMAND: failure },
            });
            expect(result.status).toBe(1);
            expect(existsSync(receipt)).toBe(false);
            expect(git("rev-parse", "HEAD")).toBe(previousHead);
        }
        writeFileSync(calls, "");
        git("commit", "-m", "Check this tree locally");
        expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual(hosted);
        expect(workers()).toBe(6);
        expect(git("log", "-1", "--format=%B")).toBe(
            `Check this tree locally\n\nDooc-Local-Checks: ${tree}`,
        );
        expect(git("rev-parse", "HEAD^{tree}")).toBe(tree);
        expect(existsSync(receipt)).toBe(false);
        expect(readFileSync(input, "utf8")).toBe("unstaged\n");

        // Later commits only cover what changed since, and the setting can stay on.
        env.DOOC_PRECOMMIT = undefined;
        git("config", "dooc.precommit", "skip-actions");
        writeFileSync(guide, "# Scoped\n");
        git("add", "dooc-docs");
        writeFileSync(calls, "");
        git("commit", "-m", "Check the prose locally");
        const documents = lists.documentTests.map((path) => path.slice(1)).join(" ");
        expect(recorded()).toEqual([
            install,
            "run check:build",
            "run check:docs",
            "run test:package",
            `run test ${documents}`,
            "run performance:measure",
        ]);
        expect(git("log", "-1", "--format=%B")).toContain("Dooc-Local-Checks: ");
        // An unchecked commit in between stays in scope.
        env.DOOC_PRECOMMIT = "browser";
        writeFileSync(feature, "export const changed = 1;\n");
        git("add", feature);
        git("commit", "-m", "Commit without the full checks");
        env.DOOC_PRECOMMIT = undefined;
        writeFileSync(guide, "# Later\n");
        git("add", "dooc-docs");
        writeFileSync(calls, "");
        git("commit", "-m", "Check both commits");
        expect(recorded()).toContain("run test");
        expect(recorded()).toContain("run test:browser smoke llm");
        env.DOOC_PRECOMMIT = "skip-actions";
        const message = join(repo, ".git/COMMIT_EDITMSG");
        expect(spawnSync(messageHook, [message], { cwd: repo, env }).status).toBe(1);
        writeFileSync(receipt, git("rev-parse", "HEAD^^{tree}"));
        expect(spawnSync(messageHook, [message], { cwd: repo, env }).status).toBe(1);
        env.DOOC_PRECOMMIT = "browser";
        git("commit", "--amend", "--no-edit");
        expect(git("log", "-1", "--format=%B")).toBe("Check both commits");
        expect(readdirSync(scratch)).toEqual([]);

        writeFileSync(installed, customHook);
        expect(spawnSync(process.execPath, [installer], { cwd: repo, env }).status).toBe(1);
        expect(readFileSync(installed, "utf8")).toBe(customHook);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
