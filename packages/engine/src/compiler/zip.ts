// The Rust writer owns the ZIP format, UTF-8 names, timestamps and compression.
import { EngineError, exchange, frameView, maxInput, protocolVersion } from "../core/compute.js";
import "./host.js";

export interface ZipEntry {
    /** Path inside the zip (`/`-separated). */
    name: string;
    data: Buffer;
}

function zipRequest(entries: readonly ZipEntry[], id: number) {
    let length = 16;
    if (entries.length > 65535) throw new EngineError("limit", "ZIP entry count");
    for (const { name, data } of entries) {
        const size = Buffer.byteLength(name);
        length += 6 + size + data.byteLength;
        if (size > 65535 || length > maxInput) throw new EngineError("limit", "ZIP request size");
    }
    const input = Buffer.allocUnsafe(length);
    input.write("DOCZ");
    input.writeUInt32LE(protocolVersion, 4);
    input.writeUInt32LE(id, 8);
    input.writeUInt32LE(entries.length, 12);
    let offset = 16;
    for (const { name, data } of entries) {
        const size = input.write(name, offset + 6, "utf8");
        input.writeUInt16LE(size, offset);
        input.writeUInt32LE(data.length, offset + 2);
        offset += 6 + size;
        input.set(data, offset);
        offset += data.length;
    }
    return input;
}

export const zip = (entries: readonly ZipEntry[]): Buffer => {
    return exchange(
        "zip",
        (id) => zipRequest(entries, id),
        (output, id) => {
            frameView(output, id, "DOCZ");
            if (output.length < 34) throw new EngineError("response", "Invalid ZIP response");
            return Buffer.from(output.buffer, output.byteOffset + 12, output.length - 12);
        },
    );
};
