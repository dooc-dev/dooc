import { execFileSync, spawnSync } from "node:child_process";
import {
    chmodSync,
    copyFileSync,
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

it("checks the staged browser inputs, blocks failures and skips handbook prose", () => {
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
if [ "$1 $2" = 'run check' ]; then
    printf '%s' "$VITEST_MAX_WORKERS" > "$HOOK_CALLS.workers"
fi
if [ "$1 $2" = 'run test:browser' ] || [ "$1 $2" = 'run check' ]; then
    test "$(cat packages/input.txt)" = staged
fi
`,
        );
        chmodSync(pnpm, 0o755);
        git("init", "-b", "main");
        git("config", "user.name", "Hook Test");
        git("config", "user.email", "hook@dooc.invalid");
        mkdirSync(join(repo, ".githooks"));
        for (const name of ["pre-commit", "commit-msg"]) {
            const hook = join(repo, ".githooks", name);
            copyFileSync(new URL(`../.githooks/${name}`, import.meta.url), hook);
            chmodSync(hook, 0o755);
        }
        const install = fileURLToPath(new URL("./install-hook.mjs", import.meta.url));
        const installed = join(repo, ".git/hooks/pre-commit");
        const messageHook = join(repo, ".git/hooks/commit-msg");
        const customHook = "#!/bin/sh\necho 'existing checks'\n";
        writeFileSync(messageHook, customHook);
        expect(spawnSync(process.execPath, [install], { cwd: repo, env }).status).toBe(1);
        expect(readFileSync(messageHook, "utf8")).toBe(customHook);
        expect(existsSync(installed)).toBe(false);
        rmSync(messageHook);
        execFileSync(process.execPath, [install], { cwd: repo, env });
        execFileSync(process.execPath, [install], { cwd: repo, env });
        mkdirSync(join(repo, "packages"));
        const input = join(repo, "packages/input.txt");
        writeFileSync(input, "staged\n");
        git("add", ".");
        writeFileSync(input, "unstaged\n");
        git("commit", "-m", "Add browser input");
        expect(git("show", "HEAD:packages/input.txt")).toBe("staged");
        expect(readFileSync(input, "utf8")).toBe("unstaged\n");
        expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
            "install --frozen-lockfile --prefer-offline",
            "run build",
            "run test:browser",
        ]);

        git("add", "packages/input.txt");
        expect(
            spawnSync("git", ["commit", "-m", "Fail browser check"], { cwd: repo, env }).status,
        ).toBe(1);
        expect(git("show", "HEAD:packages/input.txt")).toBe("staged");
        expect(git("show", ":packages/input.txt")).toBe("unstaged");
        git("restore", "--staged", "packages/input.txt");
        mkdirSync(join(repo, "rust"));
        writeFileSync(join(repo, "rust/lib.rs"), "pub const VERSION: u32 = 1;\n");
        git("add", "rust");
        const previous = readFileSync(calls, "utf8");
        git("commit", "-m", "Update the workspace engine");
        expect(readFileSync(calls, "utf8").slice(previous.length)).toContain("run test:browser");

        mkdirSync(join(repo, "dooc-docs/contents/md"), { recursive: true });
        writeFileSync(join(repo, "dooc-docs/contents/md/guide.md"), "# Guide\n");
        git("add", "dooc-docs");
        const before = readFileSync(calls, "utf8");
        git("commit", "-m", "Document the guide");
        expect(readFileSync(calls, "utf8")).toBe(before);
        expect(readdirSync(scratch)).toEqual([]);

        const all = [
            "install --frozen-lockfile --prefer-offline",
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
        for (const failure of all) {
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
        expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual(all);
        expect(workers()).toBe(6);
        expect(git("log", "-1", "--format=%B")).toBe(
            `Check this tree locally\n\nDooc-Local-Checks: ${tree}`,
        );
        expect(git("rev-parse", "HEAD^{tree}")).toBe(tree);
        expect(existsSync(receipt)).toBe(false);
        expect(readFileSync(input, "utf8")).toBe("unstaged\n");
        const message = join(repo, ".git/COMMIT_EDITMSG");
        expect(spawnSync(messageHook, [message], { cwd: repo, env }).status).toBe(1);
        writeFileSync(receipt, git("rev-parse", "HEAD^^{tree}"));
        expect(spawnSync(messageHook, [message], { cwd: repo, env }).status).toBe(1);
        env.DOOC_PRECOMMIT = undefined;
        git("commit", "--amend", "--no-edit");
        expect(git("log", "-1", "--format=%B")).toBe("Check this tree locally");
        expect(readdirSync(scratch)).toEqual([]);

        writeFileSync(installed, customHook);
        expect(spawnSync(process.execPath, [install], { cwd: repo, env }).status).toBe(1);
        expect(readFileSync(installed, "utf8")).toBe(customHook);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
