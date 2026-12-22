import {
    EngineError,
    exchange,
    frameView,
    maxInput,
    preserveUnits,
    protocolVersion,
} from "./compute.js";

const encoder = new TextEncoder();
// The CSV parser has already consumed the source BOM. A BOM in a quoted
// first cell is authored content and must survive decoding.
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function request(source: string, separator: string, id: number) {
    if (source.length > maxInput - 13) throw new EngineError("limit", "Table request size");
    const bytes = new Uint8Array(Math.min(maxInput, 13 + source.length * 3));
    const view = new DataView(bytes.buffer);
    encoder.encodeInto("DOCT", bytes);
    view.setUint32(4, protocolVersion, true);
    view.setUint32(8, id, true);
    bytes[12] = separator.charCodeAt(0);
    const { read, written } = encoder.encodeInto(source, bytes.subarray(13));
    if (read !== source.length) throw new EngineError("limit", "Table request size");
    return bytes.subarray(0, 13 + written);
}

function response(bytes: Uint8Array, id: number, units?: ReturnType<typeof preserveUnits>) {
    const view = frameView(bytes, id, "DOCT");
    if (bytes.length < 20) throw new EngineError("response", "Truncated table");
    const width = view.getUint32(12, true);
    const count = view.getUint32(16, true);
    if (!width && !count && bytes.length > 20) return decoder.decode(bytes.subarray(20));
    const offsets = bytes.length - count * 4;
    if (!width || !count || count > 1_000_000 || count % width || offsets < 20)
        throw new EngineError("response", "Invalid table dimensions");
    const decoded = decoder.decode(bytes.subarray(20, offsets));
    const text = units ? units.decode(decoded) : decoded;
    let start = 0;
    const rows: string[][] = [];
    for (let i = 0; i < count; ) {
        const row: string[] = [];
        for (let j = 0; j < width; j++) {
            const end = view.getUint32(offsets + i++ * 4, true);
            if (end < start || end > text.length)
                throw new EngineError("response", "Invalid cell boundary");
            row.push(text.slice(start, end));
            start = end;
        }
        rows.push(row);
    }
    if (start !== text.length) throw new EngineError("response", "Truncated table index");
    return rows;
}

export function parseTable(source: string, separator: string) {
    const units = /[\uD800-\uDFFF]/u.test(source) ? preserveUnits(source) : undefined;
    return exchange(
        "delimited",
        (id) => request(units ? units.encode(source) : source, separator, id),
        (bytes, id) => response(bytes, id, units),
    );
}
