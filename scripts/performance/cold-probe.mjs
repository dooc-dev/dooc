// Preloaded in the production CLI. Keep test imports and tsx out of this process.
import { writeFileSync } from "node:fs";
import { loadedEngine, observeEngine } from "../../dist/engine/core/compute.js";

const operations = new Set();
const stats = {
    calls: 0,
    initialization_ms: 0,
    binding_ms: 0,
    conversion_ms: 0,
    input_bytes: 0,
    output_bytes: 0,
    wasm_memory_bytes: 0,
};

observeEngine((event) => {
    if (event.fallback || event.target !== process.env.DOOC_ENGINE)
        throw new Error("Unexpected engine during cold measurement");
    operations.add(event.operation);
    stats.calls++;
    stats.initialization_ms += event.initialization;
    stats.binding_ms += event.bindingTime;
    stats.conversion_ms += Math.max(0, event.elapsed - event.bindingTime - event.initialization);
    stats.input_bytes += event.inputBytes;
    stats.output_bytes += event.outputBytes;
    stats.wasm_memory_bytes = Math.max(stats.wasm_memory_bytes, event.memory ?? 0);
});

process.on("exit", () => {
    const engine = loadedEngine();
    writeFileSync(
        process.env.DOOC_PROBE_REPORT,
        JSON.stringify({
            ...stats,
            target: engine?.target ?? "typescript",
            digest: engine?.digest,
            peak_rss_bytes: process.resourceUsage().maxRSS * 1024,
            operations: [...operations].sort(),
        }),
    );
});
