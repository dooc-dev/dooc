import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { publishAssets } from "./assets.js";

const staging = new Set<string>();
afterEach(() => {
    for (const path of staging) rmSync(path, { recursive: true, force: true });
    staging.clear();
});

const tag = "dooc-v2.3.4";
const commit = "a".repeat(40);
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const archives = ["linux-arm64", "darwin-x64", "linux-x64", "darwin-arm64"].map(
    (platform) => `dooc-${platform}.tar.gz`,
);

function release() {
    const dir = mkdtempSync(join(tmpdir(), "dooc-release-assets-"));
    staging.add(dir);
    const assets = new Map<string, Buffer>();
    const calls: string[] = [];
    for (const file of archives) writeFileSync(join(dir, file), file);
    const sums = archives.map((file) => `${hash(file)}  ${file}\n`).join("");
    writeFileSync(join(dir, "SHA256SUMS"), sums);
    function command(args: string[]) {
        const [action, path, ref, source] = args;
        if (action === "api" && path?.includes("/git/ref/")) return commit;
        if (action === "api" && path?.endsWith(`/releases/tags/${tag}`))
            return JSON.stringify({
                tag_name: tag,
                draft: false,
                assets: [...assets].map(([name, bytes]) => ({
                    name,
                    state: "uploaded",
                    digest: `sha256:${hash(bytes)}`,
                })),
            });
        if (action !== "release" || path !== "upload" || ref !== tag || !source)
            throw new Error(`Unexpected command: ${args.join(" ")}`);
        const name = basename(source);
        expect(args).not.toContain("--clobber");
        expect(assets.has(name)).toBe(false);
        calls.push(name);
        assets.set(name, readFileSync(source));
        return "";
    }
    const send = (file: string, source = commit) => publishAssets(file, tag, source, dir, command);
    return { assets, calls, send, sums };
}

it("publishes independently and withholds the combined checksums until every platform is ready", () => {
    const { assets, calls, send, sums } = release();
    for (const file of archives) {
        expect(() => send("SHA256SUMS")).toThrow("Incomplete release");
        expect(assets.has("SHA256SUMS")).toBe(false);
        send(file);
        expect(calls.slice(-2)).toEqual([`${file}.sha256`, file]);
        expect(assets.get(`${file}.sha256`)?.toString()).toBe(`${hash(file)}  ${file}\n`);
    }
    send("SHA256SUMS");
    expect(assets.get("SHA256SUMS")?.toString()).toBe(sums);
    for (const file of [...archives, "SHA256SUMS"]) send(file);
    expect(calls).toHaveLength(9);
});

it("resumes an interrupted upload and rejects a changed archive, sidecar or tag", () => {
    const { assets, send, calls } = release();
    const file = "dooc-darwin-arm64.tar.gz";
    expect(() => send(file, "b".repeat(40))).toThrow("Unexpected release commit");
    expect(() => send("../other")).toThrow("Unknown release asset");
    expect(calls).toEqual([]);
    assets.set(`${file}.sha256`, Buffer.from(`${hash(file)}  ${file}\n`));
    send(file);
    expect(calls).toEqual([file]);
    assets.set(file, Buffer.from("different"));
    expect(() => send(file)).toThrow("Conflicting release asset");
    assets.delete(file);
    assets.set(`${file}.sha256`, Buffer.from("different"));
    expect(() => send(file)).toThrow("Conflicting release asset");
    expect(calls).toEqual([file]);
});

it("rechecks remote files before promotion even after the platform jobs passed", () => {
    const { assets, send } = release();
    for (const file of archives) send(file);
    assets.set("dooc-linux-x64.tar.gz.sha256", Buffer.from("different"));
    expect(() => send("SHA256SUMS")).toThrow("Conflicting release asset");
    expect(assets.has("SHA256SUMS")).toBe(false);
});
