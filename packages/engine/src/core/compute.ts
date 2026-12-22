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
    "extensionDirectory",
    "extensionCrc",
] as const;
export type Operation = (typeof operations)[number];
export type Target = "native" | "wasm";
export type Selection = Target | "auto" | "typescript";

// Both hosts use this subset unless the caller requests specific operations.
// Keep experiments with mixed timings behind an explicit selection.
const automatic: readonly Operation[] = [
    "markdown",
    "anchors",
    "inline",
    "visibleText",
    "render",
    "resources",
    "versions",
    "edits",
    "patches",
    "language",
    "delimited",
];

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
    target: Target | "typescript";
    operation: Operation;
    fallback?: string;
    inputBytes: number;
    outputBytes: number;
    elapsed: number;
    bindingTime: number;
    initialization: number;
    memory?: number;
}

interface Configuration {
    selection: Selection;
    enabled: ReadonlySet<Operation>;
    load: () => Adapter;
    adapter?: Adapter;
    unavailable?: EngineError;
}

let config: Configuration | undefined;
let observer: ((measurement: Observation) => void) | undefined;
let nextId = 0;

export function configureEngine(
    selection: string,
    load: () => Adapter,
    enabled: readonly string[] = selection === "auto" ? automatic : operations,
) {
    if (selection === "typescript") {
        config = undefined;
        return;
    }
    if (selection !== "native" && selection !== "wasm" && selection !== "auto")
        throw new EngineError("selection", `Unknown engine ${selection}`);
    for (const operation of enabled)
        if (!operations.includes(operation as Operation))
            throw new EngineError("selection", `Unknown operation ${operation}`);
    config = { selection, enabled: new Set(enabled as Operation[]), load };
}

export const engineEnabled = (op: Operation) => config?.enabled.has(op) ?? false;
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
    return indices?.map((index) => rows[index] as T);
}

// JSON.stringify escapes lone UTF-16 units, which cannot enter a Rust String.
// A literal backslash in source is itself escaped and must round-trip unchanged.
function encodeRequest(id: number, operation: Operation, payload: unknown) {
    const json = JSON.stringify({ v: protocolVersion, id, op: { [operation]: payload } });
    if (json.includes("\\ud")) {
        for (const { index } of json.matchAll(/\\ud[89a-f][\da-f]{2}/g)) {
            let start = index;
            while (json[start - 1] === "\\") start--;
            if ((index - start) % 2 === 0) return;
        }
    }
    return encoder.encode(json);
}

// The response belongs to this call only. A worker can discard a stale reply
// before exposing it even when a future adapter completes asynchronously.
export function compute<T>(
    operation: Operation,
    payload: unknown,
    signal?: AbortSignal,
    validate?: (result: T) => void,
): T | undefined {
    return exchange(
        operation,
        (id) => encodeRequest(id, operation, payload),
        (output, id) => {
            const reply = JSON.parse(decoder.decode(output));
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

export function frameView(bytes: Uint8Array, id: number, magic: "DOCT" | "DOCZ" | "DOCE" | "DOCC") {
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
    encode: (id: number) => Uint8Array | undefined,
    decode: (output: Uint8Array, id: number) => T,
    signal?: AbortSignal,
): T | undefined {
    const state = config;
    if (!state?.enabled.has(operation)) return;
    if (signal?.aborted) throw new EngineError("cancelled", operation);
    const start = observer ? performance.now() : 0;
    const stats: Observation = {
        target: "typescript",
        operation,
        inputBytes: 0,
        outputBytes: 0,
        elapsed: 0,
        bindingTime: 0,
        initialization: 0,
    };
    let loading = false;
    try {
        if (state.unavailable) throw state.unavailable;
        nextId = (nextId + 1) >>> 0;
        const id = nextId;
        const input = encode(id);
        if (!input) return;
        if (input.length > maxInput) throw new EngineError("limit", operation);
        if (!state.adapter) {
            loading = true;
            const loadStart = observer ? performance.now() : 0;
            const adapter = state.load();
            if (adapter.version() !== protocolVersion)
                throw new EngineError("version", "Incompatible binding");
            if (state.selection !== "auto" && adapter.target !== state.selection)
                throw new EngineError("target", "Wrong binding target");
            state.adapter = adapter;
            loading = false;
            if (observer) stats.initialization = performance.now() - loadStart;
        }
        const before = observer ? performance.now() : 0;
        const output = state.adapter.execute(input);
        if (observer) stats.bindingTime = performance.now() - before;
        if (output.length > maxOutput) throw new EngineError("limit", "Response too large");
        stats.inputBytes = input.length;
        stats.outputBytes = output.length;
        if (signal?.aborted) throw new EngineError("cancelled", operation);
        const result = decode(output, id);
        stats.target = state.adapter.target;
        stats.memory = state.adapter.memory?.();
        return result;
    } catch (cause) {
        const error =
            cause instanceof EngineError
                ? cause
                : new EngineError(loading ? "unavailable" : "execution", String(cause), cause);
        if (error.code === "cancelled") throw error;
        if (!["limit", "invalid", "position"].includes(error.code)) {
            state.unavailable = error;
            state.adapter = undefined;
        }
        if (state.selection !== "auto") throw error;
        stats.fallback = error.code;
        return;
    } finally {
        if (observer && (stats.target !== "typescript" || stats.fallback)) {
            stats.elapsed = performance.now() - start;
            observer(stats);
        }
    }
}
