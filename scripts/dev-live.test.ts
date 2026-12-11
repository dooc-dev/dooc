import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { copyDocsWorkspace, createDevWorkspace } from "./dev-workspace.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ on: vi.fn() })) }));
vi.mock("./dev-workspace.js", () => ({
    copyDocsWorkspace: vi.fn(),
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
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.resetModules();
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
    await import("./dev-live.js");
    const temporary = vi.mocked(copyDocsWorkspace).mock.calls[0]?.[1] ?? "";
    try {
        expect(existsSync(temporary)).toBe(true);
        expect(temporary).not.toBe(docs);
        expect(vi.mocked(copyDocsWorkspace).mock.calls).toEqual([[docs, temporary]]);
        expect(vi.mocked(spawn).mock.calls.map(([, args]) => args?.slice(-5))).toEqual([
            ["editor", temporary, "4900", "--only", "web-mcp,mcp"],
            ["reader", temporary, "5000", "--only", "web-mcp,mcp"],
        ]);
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
