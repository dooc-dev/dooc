import { expect, it } from "vitest";
import type { Adapter, Observation } from "../../packages/engine/src/core/compute.js";
import { observeTrial } from "./engine.js";

const binding: Adapter = {
    target: "wasm",
    profile: "combined",
    toolchain: "rustc",
    digest: "ab".repeat(32),
    version: () => 1,
    execute: (bytes) => bytes,
};
const event: Observation = {
    operation: "inline",
    target: "wasm",
    inputBytes: 10,
    outputBytes: 20,
    elapsed: 12,
    bindingTime: 4,
    initialization: 5,
    memory: 65536,
};

it("attributes only observed operations and separates transfer and initialization", () => {
    const trial = observeTrial();
    expect(trial.result(binding)).toEqual({ engine: "TypeScript" });
    trial.record(event);
    trial.record({ ...event, operation: "anchors", initialization: 0, memory: 131072 });
    expect(trial.result(binding)).toEqual({
        engine: "Wasm",
        implementation: {
            profile: "combined",
            toolchain: "rustc",
            digest: binding.digest,
            operations: ["anchors", "inline"],
        },
        stats: {
            calls: 2,
            input_bytes: 20,
            output_bytes: 40,
            initialization_ms: 5,
            binding_ms: 8,
            conversion_ms: 11,
            wasm_memory_bytes: 131072,
        },
    });
});
it("refuses mixed runs, hidden fallback and missing adapters", () => {
    const trial = observeTrial();
    trial.record(event);
    expect(() => trial.result()).toThrow(/unavailable/);
    trial.record({ ...event, target: "native" });
    expect(() => trial.result(binding)).toThrow(/Mixed/);
    trial.record({ ...event, target: "typescript", fallback: "limit" });
    expect(() => trial.result(binding)).toThrow(/fallback/);
});
