import { spawn } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { createDevWorkspace } from "./dev-workspace.js";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ on: vi.fn() })) }));
vi.mock("./dev-workspace.js", () => ({
    createDevWorkspace: vi.fn(),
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
afterEach(() => {
    process.argv = argv;
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.resetModules();
});

it.each([
    [[], ["2000", "2001"]],
    [
        ["all", "4900"],
        ["4900", "4901"],
    ],
    [
        ["all", "4900", "5000"],
        ["4900", "5000"],
    ],
    [
        ["all", "65534"],
        ["65534", "65535"],
    ],
    [
        ["all", "65535", "4901"],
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
    process.argv = [process.execPath, "scripts/dev-live.ts", "all", ...ports];
    await expect(import("./dev-live.js")).rejects.toThrow(/ports|different/);
    expect(createDevWorkspace).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
});
