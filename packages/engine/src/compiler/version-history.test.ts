import { expect, it, vi } from "vitest";
import { parseVersionConfig } from "../core/document-version.js";
import { createVersionHistory } from "./version-history.js";

const input = (content: string) => ({ config: parseVersionConfig({}), definition: "doc", content });

it("shares in-flight data without mixing the revision indexes of divergent histories", async () => {
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
        release = resolve;
    });
    const read = vi.fn(async (revision: string) => {
        if (revision === "base") await ready;
        return input(revision);
    });
    const history = createVersionHistory(async (head) => ["base", head], read);
    const left = history("left");
    const right = history("right");
    const repeated = history("left");
    await Promise.resolve();
    expect(read).toHaveBeenCalledOnce();
    release();
    const [a, b, again] = await Promise.all([left, right, repeated]);
    expect(read).toHaveBeenCalledTimes(3);
    expect(a).toBe(again);
    expect(a.byRevision?.get("right")).toBeUndefined();
    expect(b.byRevision?.get("left")).toBeUndefined();
    expect(a.rows[0]).toEqual({ version: "0.0.1", revision: "left", current: true });
    expect(b.rows[0]).toEqual({ version: "0.0.1", revision: "right", current: true });
});

it("retries failed reads and preserves resets and superseded revisions on refresh", async () => {
    const read = vi
        .fn(async (revision: string) => {
            if (revision === "absent") return;
            return input(revision === "repeat" ? "second" : revision);
        })
        .mockRejectedValueOnce(new Error("unavailable"));
    const history = createVersionHistory(
        async (head) => ["first", "second", "repeat", "absent", head],
        read,
    );
    await expect(history("third")).rejects.toThrow("unavailable");
    const first = await history("third");
    expect(first.rows).toEqual([
        { version: "0.0.1", revision: "repeat", current: false },
        { version: "0.0.0", revision: "third", current: true },
    ]);
    expect(first.byRevision?.get("second")).toBe("0.0.1");
    read.mockClear();
    const next = await history("other");
    expect(next.rows[1]).toEqual({ version: "0.0.0", revision: "other", current: true });
    expect(read.mock.calls).toEqual([["other"]]);
});
