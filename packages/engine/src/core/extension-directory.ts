import { EngineError, exchange, frameView, protocolVersion } from "./compute.js";

export const MAX_EXTENSION_BYTES = 16 * 1024 * 1024;
export const MAX_EXTENSION_FILES = 256;
export const invalid = () => new Error("Invalid or unsupported plugin ZIP");

interface Entry {
    nameAt: number;
    length: number;
    localAt: number;
    localName: number;
    start: number;
    compressed: number;
    size: number;
    method: number;
    type: number;
    crc: number;
}

const encoder = new TextEncoder();
function request(source: Uint8Array, id: number, magic: "DOCE" | "DOCC") {
    const bytes = new Uint8Array(12 + source.length);
    const view = new DataView(bytes.buffer);
    encoder.encodeInto(magic, bytes);
    view.setUint32(4, protocolVersion, true);
    view.setUint32(8, id, true);
    bytes.set(source, 12);
    return bytes;
}

function inspectDirectory(input: Uint8Array) {
    return exchange(
        "extensionDirectory",
        (id) => request(input, id, "DOCE"),
        (bytes, id) => {
            const view = frameView(bytes, id, "DOCE");
            if (view.byteLength < 16) throw new EngineError("response", "Missing ZIP count");
            const count = view.getUint32(12, true);
            if (count > MAX_EXTENSION_FILES || bytes.length !== 16 + 40 * count)
                throw new EngineError("response", "Invalid ZIP directory length");
            const entries: Entry[] = [];
            let at = 16;
            const read = () => {
                const field = view.getUint32(at, true);
                at += 4;
                return field;
            };
            let total = 0;
            for (let i = 0; i < count; i++) {
                const nameAt = read(),
                    length = read(),
                    localAt = read(),
                    localName = read();
                const start = read(),
                    compressed = read(),
                    size = read(),
                    method = read(),
                    type = read(),
                    crc = read();
                total += size;
                if (
                    nameAt + length > input.length ||
                    localAt + localName > start ||
                    start + compressed > input.length ||
                    total > MAX_EXTENSION_BYTES ||
                    (method !== 0 && method !== 8) ||
                    (method === 0 && compressed !== size) ||
                    ![0, 0x8000, 0x4000].includes(type)
                )
                    throw new EngineError("response", "Invalid ZIP entry");
                entries.push({
                    nameAt,
                    length,
                    localAt,
                    localName,
                    start,
                    compressed,
                    size,
                    method,
                    type,
                    crc,
                });
            }
            return entries;
        },
    );
}

export function extensionDirectory(bytes: Uint8Array) {
    if (bytes.length < 22 || bytes.length > MAX_EXTENSION_BYTES) throw invalid();
    const result = inspectDirectory(bytes);
    if (!result.length) throw invalid();
    return result;
}

export const extensionCrc = (data: Uint8Array): number => {
    if (data.length > MAX_EXTENSION_BYTES) throw invalid();
    return exchange(
        "extensionCrc",
        (id) => request(data, id, "DOCC"),
        (bytes, id) => {
            const view = frameView(bytes, id, "DOCC");
            if (bytes.length !== 16) throw new EngineError("response", "Invalid checksum");
            return view.getUint32(12, true);
        },
    );
};
