import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";
import * as relay from "../packages/workspace/src/mcp-relay.js";

const root = new URL("../", import.meta.url);
const units: Record<string, number> = { seconds: 1000, MiB: 1024 * 1024 };
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const limits = readdirSync(new URL("dooc-docs/contents/limit/", root)).map((name) => {
    const file = `dooc-docs/contents/limit/${name}`;
    return { file, record: parse(read(file)) };
});

it("documents each limit with the value the code enforces", async () => {
    expect(limits).not.toHaveLength(0);
    for (const { file, record } of limits) {
        const { value, unit, constant } = record;
        const [source, name] = constant.split("#");
        const code = await import(new URL(source, root).href);
        expect(value * (units[unit] ?? Number.NaN), `${file} and ${constant}`).toBe(code[name]);
    }
});

it("has one record for every relay limit", () => {
    const documented = limits.map(({ record }) => record.constant.split("#")[1]).sort();
    expect(documented).toEqual(
        Object.keys(relay)
            .filter((name) => name.startsWith("RELAY_"))
            .sort(),
    );
});

it("keeps an idle connection alive for longer than one poll", () => {
    expect(relay.RELAY_OFFLINE_MS).toBeGreaterThan(relay.RELAY_POLL_MS);
});
