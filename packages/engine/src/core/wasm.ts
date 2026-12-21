import { type Binding, EngineError, maxInput, maxOutput } from "./compute.js";

interface WasmExports extends WebAssembly.Exports {
    memory: WebAssembly.Memory;
    version(): number;
    reserve(length: number): number;
    execute(): number;
    length(): number;
    release(): void;
}

export function wasmBinding(instance: WebAssembly.Instance): Binding {
    const wasm = instance.exports as WasmExports;
    return {
        version: () => wasm.version(),
        memory: () => wasm.memory.buffer.byteLength,
        execute(input) {
            if (!input.length || input.length > maxInput)
                throw new EngineError("limit", "Wasm request size");
            const pointer = wasm.reserve(input.length);
            if (!pointer) throw new EngineError("limit", "Wasm allocation");
            try {
                new Uint8Array(wasm.memory.buffer, pointer, input.length).set(input);
                const output = wasm.execute();
                // Allocation may have grown memory, detaching the previous view.
                const length = wasm.length();
                if (length > maxOutput) throw new EngineError("limit", "Wasm response size");
                if (!output || !length) throw new EngineError("response", "Empty Wasm output");
                return new Uint8Array(wasm.memory.buffer, output, length).slice();
            } finally {
                wasm.release();
            }
        },
    };
}
