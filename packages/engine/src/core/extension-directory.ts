import { EngineError, engineEnabled, exchange, frameView, protocolVersion } from "./compute.js";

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
    if (!engineEnabled("extensionDirectory")) return;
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
    if (result) {
        if (!result.length) throw invalid();
        return result;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (
        end >= Math.max(0, bytes.length - 65557) &&
        (view.getUint32(end, true) !== 0x06054b50 ||
            end + 22 + view.getUint16(end + 20, true) !== bytes.length)
    )
        end--;
    if (
        end < Math.max(0, bytes.length - 65557) ||
        view.getUint16(end + 4, true) ||
        view.getUint16(end + 6, true)
    )
        throw invalid();
    const count = view.getUint16(end + 10, true);
    const directory = view.getUint32(end + 16, true);
    if (
        !count ||
        count > MAX_EXTENSION_FILES ||
        view.getUint16(end + 8, true) !== count ||
        directory + view.getUint32(end + 12, true) !== end
    )
        throw invalid();
    const entries: Entry[] = [];
    const ranges: [number, number][] = [];
    let at = directory,
        total = 0;
    for (let index = 0; index < count; index++) {
        if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw invalid();
        const flags = view.getUint16(at + 8, true),
            method = view.getUint16(at + 10, true);
        const compressed = view.getUint32(at + 20, true),
            size = view.getUint32(at + 24, true);
        const length = view.getUint16(at + 28, true),
            extra = view.getUint16(at + 30, true),
            comment = view.getUint16(at + 32, true);
        const offset = view.getUint32(at + 42, true),
            type = (view.getUint32(at + 38, true) >>> 16) & 0xf000;
        total += size;
        if (
            flags & ~0x080e ||
            ![0, 8].includes(method) ||
            (method === 0 && size !== compressed) ||
            total > MAX_EXTENSION_BYTES ||
            at + 46 + length + extra + comment > end ||
            offset + 30 > directory ||
            view.getUint16(at + 34, true) ||
            ![0, 0x8000, 0x4000].includes(type)
        )
            throw invalid();
        if (
            view.getUint32(offset, true) !== 0x04034b50 ||
            view.getUint16(offset + 6, true) !== flags ||
            view.getUint16(offset + 8, true) !== method
        )
            throw invalid();
        const localName = view.getUint16(offset + 26, true),
            localExtra = view.getUint16(offset + 28, true);
        const start = offset + 30 + localName + localExtra;
        if (start + compressed > directory) throw invalid();
        if (ranges.some(([from, to]) => offset < to && start + compressed > from)) throw invalid();
        ranges.push([offset, start + compressed]);
        entries.push({
            nameAt: at + 46,
            length,
            localAt: offset + 30,
            localName,
            start,
            compressed,
            size,
            method,
            type,
            crc: view.getUint32(at + 16, true),
        });
        at += 46 + length + extra + comment;
    }
    if (at !== end) throw invalid();
    return entries;
}

const table = new Uint32Array(256).map((_, value) => {
    let crc = value;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    return crc >>> 0;
});
export const extensionCrc = (data: Uint8Array): number => {
    if (data.length <= MAX_EXTENSION_BYTES && engineEnabled("extensionCrc")) {
        const checksum = exchange(
            "extensionCrc",
            (id) => request(data, id, "DOCC"),
            (bytes, id) => {
                const view = frameView(bytes, id, "DOCC");
                if (bytes.length !== 16) throw new EngineError("response", "Invalid checksum");
                return view.getUint32(12, true);
            },
        );
        if (checksum !== undefined) return checksum;
    }
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ (table[(crc ^ byte) & 255] ?? 0);
    return (crc ^ 0xffffffff) >>> 0;
};
