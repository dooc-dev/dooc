import { execFileSync, spawnSync } from "node:child_process";
import {
    chmodSync,
    copyFileSync,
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
        const env = {
            ...process.env,
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            TMPDIR: scratch,
            HOOK_CALLS: calls,
            GIT_CONFIG_GLOBAL: devNull,
            GIT_CONFIG_NOSYSTEM: "1",
        };
        const git = (...args: string[]) =>
            execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: "pipe" }).trim();
        const pnpm = join(bin, "pnpm");
        writeFileSync(
            pnpm,
            `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$HOOK_CALLS"
if [ "$1 $2" = 'run test:browser' ]; then
    test "$(cat packages/input.txt)" = staged
fi
`,
        );
        chmodSync(pnpm, 0o755);
        git("init", "-b", "main");
        git("config", "user.name", "Hook Test");
        git("config", "user.email", "hook@dooc.invalid");
        mkdirSync(join(repo, ".githooks"));
        const hook = join(repo, ".githooks/pre-commit");
        copyFileSync(new URL("../.githooks/pre-commit", import.meta.url), hook);
        chmodSync(hook, 0o755);
        const install = fileURLToPath(new URL("./install-hook.mjs", import.meta.url));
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

        const installed = join(repo, ".git/hooks/pre-commit");
        const customHook = "#!/bin/sh\necho 'existing checks'\n";
        writeFileSync(installed, customHook);
        expect(spawnSync(process.execPath, [install], { cwd: repo, env }).status).toBe(1);
        expect(readFileSync(installed, "utf8")).toBe(customHook);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
