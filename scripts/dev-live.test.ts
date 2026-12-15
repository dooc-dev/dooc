import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { copyDocsWorkspace, createDevWorkspace } from "./dev-workspace.js";

vi.mock("node:child_process", () => ({
    spawn: vi.fn(() => ({ on: vi.fn(), kill: vi.fn(), exitCode: null, signalCode: null })),
}));
vi.mock("./dev-workspace.js", () => ({
    copyDocsWorkspace: vi.fn(() => []),
    createDevWorkspace: vi.fn(),
    isolatedGitEnv: () => ({}),
    watchDevWorkspace: vi.fn(),
}));
vi.mock("node:http", () => ({
    createServer: () => ({
        once() {
            return this;
        },
        listen(_port: number, _host: string, ready: () => void) {
            ready();
        },
        unref() {},
        address: () => ({ port: 12345 }),
    }),
}));

const argv = process.argv;
const docs = fileURLToPath(new URL("../", import.meta.url));
afterEach(() => {
    process.argv = argv;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.resetModules();
});

it("gives interrupted watchers time to exit and signals a remaining watcher only once", async () => {
    process.argv = [process.execPath, "scripts/dev-live.ts", "docs"];
    const hooks = vi.spyOn(process, "on").mockReturnValue(process);
    await import("./dev-live.js");
    const [editor, reader] = vi.mocked(spawn).mock.results.map(({ value }) => value);
    const interrupt = hooks.mock.calls.find(([signal]) => signal === "SIGINT")?.[1];
    vi.useFakeTimers();
    interrupt?.();
    expect(reader.kill).not.toHaveBeenCalled();
    Object.assign(editor, { signalCode: "SIGINT" });
    hooks.mock.calls.find(([signal]) => signal === "SIGTERM")?.[1]();
    vi.runAllTimers();
    expect(editor.kill).not.toHaveBeenCalled();
    expect(reader.kill).toHaveBeenCalledOnce();
    expect(reader.kill).toHaveBeenCalledWith("SIGINT");
});

it.each([
    [[], ["2000", "2001"]],
    [
        ["docs", "4900"],
        ["4900", "4901"],
    ],
    [
        ["docs", "4900", "5000"],
        ["4900", "5000"],
    ],
    [
        ["docs", "65534"],
        ["65534", "65535"],
    ],
    [
        ["docs", "65535", "4901"],
        ["65535", "4901"],
    ],
    [["editor", "4900"], ["4900"]],
    [["reader", "4901"], ["4901"]],
    [["editor"], ["2000"]],
    [["reader"], ["2001"]],
])("starts the expected application ports for %j", async (args, expected) => {
    process.argv = [process.execPath, "scripts/dev-live.ts", ...args];
    vi.spyOn(process, "on").mockReturnValue(process);
    await import("./dev-live.js");
    expect(vi.mocked(spawn).mock.calls.map(([, args]) => args?.at(-1))).toEqual(expected);
    for (const [, args, options] of vi.mocked(spawn).mock.calls) {
        if (expected.length === 2 && args?.includes("editor")) {
            expect(args).toEqual([
                "--import",
                "tsx",
                "scripts/dev-server.ts",
                "editor",
                docs,
                expected[0],
            ]);
            expect(options?.env?.DOOC_WATCH_SOURCE).toBe("0");
        } else {
            expect(args).toContain("watch");
            expect(options?.env?.DOOC_WATCH_SOURCE).toBe(process.env.DOOC_WATCH_SOURCE);
        }
    }
    if (expected.length === 2) {
        expect(vi.mocked(spawn).mock.calls.map(([, args]) => args?.slice(-3, -1))).toEqual([
            ["editor", docs],
            ["reader", docs],
        ]);
        expect(createDevWorkspace).not.toHaveBeenCalled();
        expect(copyDocsWorkspace).not.toHaveBeenCalled();
    }
});

it("starts all components for both products on one temporary copy and removes it on exit", async () => {
    process.argv = [process.execPath, "scripts/dev-live.ts", "tmp", "4900", "5000"];
    vi.spyOn(process, "on").mockReturnValue(process);
    const once = vi.spyOn(process, "once").mockReturnValue(process);
    const output = vi.spyOn(console, "log");
    vi.mocked(copyDocsWorkspace).mockReturnValueOnce(["first.md", "second.md", "third.md"]);
    await import("./dev-live.js");
    const temporary = vi.mocked(copyDocsWorkspace).mock.calls[0]?.[1] ?? "";
    try {
        expect(output).not.toHaveBeenCalled();
        expect(existsSync(temporary)).toBe(true);
        expect(temporary).not.toBe(docs);
        expect(vi.mocked(copyDocsWorkspace).mock.calls).toEqual([[docs, temporary]]);
        expect(vi.mocked(spawn).mock.calls.map(([, args]) => args?.slice(-5))).toEqual([
            ["editor", temporary, "4900", "--only", "web-mcp,mcp"],
            ["reader", temporary, "5000", "--only", "web-mcp,mcp"],
        ]);
        for (const [, args] of vi.mocked(spawn).mock.calls) expect(args).toContain("watch");
        expect(createDevWorkspace).not.toHaveBeenCalled();
    } finally {
        once.mock.calls.find(([event]) => event === "exit")?.[1]();
    }
    expect(existsSync(temporary)).toBe(false);
});

it.each([
    ["0"],
    ["65535"],
    ["65536"],
    ["invalid"],
    ["4900", ""],
    ["4900", "65536"],
    ["4900", "4900"],
])("rejects invalid port choices %j before changing the workspace", async (...ports) => {
    process.argv = [process.execPath, "scripts/dev-live.ts", "tmp", ...ports];
    await expect(import("./dev-live.js")).rejects.toThrow(/ports|different/);
    expect(createDevWorkspace).not.toHaveBeenCalled();
    expect(copyDocsWorkspace).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
});
