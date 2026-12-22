import type { Adapter, Observation, Operation } from "../../packages/engine/src/core/compute.js";
import type { Engine } from "./report.js";

// A focused pilot must exercise its named operation when enabled. Whole
// application workloads can legitimately complete without using a binding.
const pilots = new Map<string, Operation[]>([
    ["markdown-parse", ["markdown"]],
    ["language-ranking", ["language"]],
    ["table-parse", ["delimited"]],
    ["nested-fences", ["markdown", "records"]],
    ["record-decode", ["records"]],
    ["block-render", ["render"]],
    ["structured-graphs", ["graph", "schema"]],
    ["diagram-layout", ["graphRoutes", "placement", "schemaRoutes"]],
    ["issue-aggregation", ["issues"]],
    ["collection-query", ["collection"]],
    ["history-select", ["versions"]],
    ["line-patches", ["patches"]],
    ["extension-inspect", ["extensionCrc", "extensionDirectory"]],
    ["zip", ["zip"]],
]);

/** Scope a measurement to the calls made by one workload, including setup on first use. */
export function observeTrial(id?: string, enabled?: (operation: Operation) => boolean) {
    const required = id && enabled ? pilots.get(id)?.filter(enabled) : undefined;
    const operations = new Set<string>();
    const targets = new Set<string>();
    const stats = {
        calls: 0,
        input_bytes: 0,
        output_bytes: 0,
        initialization_ms: 0,
        binding_ms: 0,
        conversion_ms: 0,
        wasm_memory_bytes: 0,
    };
    let fallback: string | undefined;
    return {
        record(event: Observation) {
            if (event.fallback) fallback = `${event.operation} (${event.fallback})`;
            operations.add(event.operation);
            targets.add(event.target);
            stats.calls++;
            stats.input_bytes += event.inputBytes;
            stats.output_bytes += event.outputBytes;
            stats.initialization_ms += event.initialization;
            stats.binding_ms += event.bindingTime;
            stats.conversion_ms += Math.max(
                0,
                event.elapsed - event.initialization - event.bindingTime,
            );
            stats.wasm_memory_bytes = Math.max(stats.wasm_memory_bytes, event.memory ?? 0);
        },
        result(binding?: Adapter) {
            if (fallback) throw new Error(`Cannot benchmark an engine fallback for ${fallback}`);
            for (const operation of required ?? [])
                if (!operations.has(operation))
                    throw new Error(`${id} did not exercise the enabled ${operation} operation`);
            if (!stats.calls) return { engine: "TypeScript" as Engine };
            if (!binding || targets.size !== 1 || !targets.has(binding.target))
                throw new Error("Mixed or unavailable engine during measurement");
            const { profile, toolchain, digest, target } = binding;
            const engine: Engine = target === "native" ? "Rust Native" : "Wasm";
            return {
                engine,
                implementation: { profile, toolchain, digest, operations: [...operations].sort() },
                stats,
            };
        },
    };
}
