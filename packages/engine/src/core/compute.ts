import { loadWidget } from "./widget.js";

// The host chooses a target before opening a workspace. Only pure computations
// cross this boundary. Never retry a request handler, a file read or a write.
export const protocolVersion = 1;
export const maxInput = 32 << 20;
export const maxOutput = 64 << 20;
export const operations = [
    "positions",
    "markdown",
    "anchors",
    "inline",
    "visibleText",
    "render",
    "resources",
    "versions",
    "changes",
    "edits",
    "patches",
    "placement",
    "graphRoutes",
    "schemaRoutes",
    "language",
    "delimited",
    "graph",
    "schema",
    "routes",
    "inventory",
    "retainSources",
    "diagnostics",
    "issues",
    "collection",
    "records",
    "zip",
    "applicationArchive",
    "extensionDirectory",
    "extensionCrc",
] as const;
export type Operation = (typeof operations)[number];
export type Target = "native" | "wasm";
export type Selection = Target | "auto";

export class EngineError extends Error {
    constructor(
        readonly code: string,
        message: string,
        cause?: unknown,
    ) {
        super(`dooc engine (${code}): ${message}`, { cause });
        this.name = "EngineError";
    }
}

export interface Binding {
    version(): number;
    execute(input: Uint8Array): Uint8Array;
    memory?(): number;
}

export interface Adapter extends Binding {
    target: Target;
    digest: string;
    profile: string;
    toolchain: string;
}

export interface Observation {
    target: Target;
    operation: Operation;
    inputBytes: number;
    outputBytes: number;
    elapsed: number;
    bindingTime: number;
    initialization: number;
    memory?: number;
}

interface Configuration {
    selection: Selection;
    load: () => Adapter;
    adapter?: Adapter;
}

let config: Configuration | undefined = loadWidget
    ? { selection: "wasm", load: loadWidget }
    : undefined;
let observer: ((measurement: Observation) => void) | undefined;
let nextId = 0;

export function configureEngine(selection: string, load: () => Adapter) {
    if (selection !== "native" && selection !== "wasm" && selection !== "auto")
        throw new EngineError("selection", "Expected DOOC_ENGINE=auto, native or wasm");
    config = { selection, load };
}

export const hasCompiler = () => !!config && config.load !== loadWidget;
export function requireEngine(): Adapter {
    if (!config) throw new EngineError("host", "Rust engine not initialized");
    if (config.adapter) return config.adapter;
    try {
        const adapter = config.load();
        if (adapter.version() !== protocolVersion)
            throw new EngineError("version", "Incompatible binding");
        if (config.selection !== "auto" && adapter.target !== config.selection)
            throw new EngineError("target", "Wrong binding target");
        config.adapter = adapter;
        return adapter;
    } catch (cause) {
        if (cause instanceof EngineError) throw cause;
        throw new EngineError("unavailable", String(cause), cause);
    }
}

export const loadedEngine = () => config?.adapter;
export function observeEngine(callback?: typeof observer) {
    observer = callback;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function validateIndices(indices: number[], size: number, ordered = false) {
    if (
        !Array.isArray(indices) ||
        indices.length > size ||
        indices.some((index) => !Number.isInteger(index) || index < 0 || index >= size) ||
        (indices.length > 1 &&
            (ordered
                ? indices.some((index, i) => i > 0 && index <= (indices[i - 1] as number))
                : new Set(indices).size !== indices.length))
    )
        throw new EngineError("response", "Invalid selection indices");
}

/** Keep object identity in the host and resolve only against the request's snapshot. */
export function selectRows<T>(
    operation: "inventory" | "diagnostics" | "versions" | "collection" | "retainSources",
    rows: readonly T[],
    payload: unknown,
) {
    const indices = compute<number[]>(operation, payload, undefined, (indices) =>
        validateIndices(indices, rows.length, operation === "collection"),
    );
    return indices.map((index) => rows[index] as T);
}

// Incomplete editor input can contain isolated UTF-16 units. Preserve their
// width and equality using unused private-use scalars for this exchange only.
// Literal backslashes, paired surrogates and existing private-use text survive.
export function preserveUnits(source: string) {
    let next = 0xe000;
    const original = new Map<string, string>();
    const encoded = new Map<string, string>();
    const reserve = (unit: string) => {
        const known = encoded.get(unit);
        if (known) return known;
        while (next <= 0xf8ff && source.includes(String.fromCharCode(next))) next++;
        if (next > 0xf8ff) throw new EngineError("limit", "No free UTF-16 placeholder");
        const key = String.fromCharCode(next++);
        encoded.set(unit, key);
        original.set(key, unit);
        return key;
    };
    return {
        encode: (text: string) => text.replace(/[\uD800-\uDFFF]/gu, reserve),
        decode: (text: string) =>
            text.replace(/[\uE000-\uF8FF]/g, (key) => original.get(key) ?? key),
    };
}

// The response belongs to this call only. A worker can discard a stale reply
// before exposing it even when a future adapter completes asynchronously.
export function compute<T>(
    operation: Operation,
    payload: unknown,
    signal?: AbortSignal,
    validate?: (result: T) => void,
): T {
    let units: ReturnType<typeof preserveUnits> | undefined;
    return exchange(
        operation,
        (id) => {
            const request = { v: protocolVersion, id, op: { [operation]: payload } };
            const json = JSON.stringify(request);
            if (!/\\ud[89a-f][\da-f]{2}/.test(json)) return encoder.encode(json);
            const codec = preserveUnits(json);
            units = codec;
            return encoder.encode(
                JSON.stringify(request, (_, value) =>
                    typeof value === "string" ? codec.encode(value) : value,
                ),
            );
        },
        (output, id) => {
            const text = decoder.decode(output);
            const reply = JSON.parse(units ? units.decode(text) : text);
            if (reply.v !== protocolVersion) throw new EngineError("version", operation);
            if (typeof reply.error === "string") throw new EngineError(reply.error, operation);
            const result = reply.result;
            if (reply.id !== id || !Array.isArray(result))
                throw new EngineError("response", operation);
            if (Array.isArray(payload) && result.length !== payload.length)
                throw new EngineError("response", "Unexpected batch length");
            if (
                (operation === "positions" || operation === "markdown") &&
                (!Array.isArray(payload) ||
                    payload.some((entry, index) => entry.id !== result[index]?.id))
            )
                throw new EngineError("response", "Unexpected document order");
            validate?.(result as T);
            return result as T;
        },
        signal,
    );
}

export function frameView(
    bytes: Uint8Array,
    id: number,
    magic: "DOCA" | "DOCT" | "DOCZ" | "DOCH" | "DOCB" | "DOCE" | "DOCC",
) {
    if (bytes[0] === 123) {
        const reply = JSON.parse(decoder.decode(bytes));
        if (reply.v === protocolVersion && typeof reply.error === "string")
            throw new EngineError(reply.error, magic);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (
        bytes.length < 12 ||
        decoder.decode(bytes.subarray(0, 4)) !== magic ||
        view.getUint32(4, true) !== protocolVersion ||
        view.getUint32(8, true) !== id
    )
        throw new EngineError("response", "Invalid binary response header");
    return view;
}

export function exchange<T>(
    operation: Operation,
    encode: (id: number) => Uint8Array,
    decode: (output: Uint8Array, id: number) => T,
    signal?: AbortSignal,
): T {
    if (signal?.aborted) throw new EngineError("cancelled", operation);
    const start = observer ? performance.now() : 0;
    nextId = (nextId + 1) >>> 0;
    const id = nextId;
    const input = encode(id);
    if (input.length > maxInput) throw new EngineError("limit", operation);
    const init = observer && !loadedEngine() ? performance.now() : 0;
    const adapter = requireEngine();
    const before = observer ? performance.now() : 0;
    try {
        const output = adapter.execute(input);
        const after = observer ? performance.now() : 0;
        if (output.length > maxOutput) throw new EngineError("limit", "Response too large");
        if (signal?.aborted) throw new EngineError("cancelled", operation);
        const result = decode(output, id);
        observer?.({
            target: adapter.target,
            operation,
            inputBytes: input.length,
            outputBytes: output.length,
            elapsed: performance.now() - start,
            bindingTime: after - before,
            initialization: init ? before - init : 0,
            memory: adapter.memory?.(),
        });
        return result;
    } catch (cause) {
        const error =
            cause instanceof EngineError
                ? cause
                : new EngineError("execution", String(cause), cause);
        // Never replay the operation. Discard a trapped or malformed instance
        // so the next independent request can start from a fresh one.
        if (
            config?.adapter === adapter &&
            !["limit", "invalid", "position", "cancelled"].includes(error.code)
        )
            config.adapter = undefined;
        throw error;
    }
}
