import { inflateSync } from "fflate";
import type { Adapter } from "./compute.js";
import { wasmBinding } from "./wasm.js";

// Each self-contained UI script links only its own Rust operations.
// The Node and workspace hosts supply the full compiler separately.
export interface EmbeddedWasm {
    bytes: string;
    digest: string;
    profile: string;
    toolchain: string;
}

export function loadEmbedded(
    { bytes, ...metadata }: EmbeddedWasm,
    verify?: (data: Uint8Array) => void,
): Adapter {
    const packed = atob(bytes);
    const compressed = new Uint8Array(packed.length);
    for (let i = 0; i < packed.length; i++) compressed[i] = packed.charCodeAt(i);
    const data = inflateSync(compressed);
    verify?.(data);
    const module = new WebAssembly.Module(new Uint8Array(data));
    return { ...metadata, target: "wasm", ...wasmBinding(new WebAssembly.Instance(module)) };
}

declare const DOOC_WIDGET: EmbeddedWasm | null;
const artifact = typeof DOOC_WIDGET === "undefined" ? null : DOOC_WIDGET;
export const loadWidget = artifact ? () => loadEmbedded(artifact) : undefined;
