// The Rust writer owns ZIP headers, checksums, timestamps and compression.
import { EngineError, exchange, frameView, maxInput, protocolVersion } from "../core/compute.js";
import "./host.js";

export interface ZipEntry {
    /** Path inside the zip (`/`-separated). */
    name: string;
    data: Buffer;
}

function request(kind: "DOCB" | "DOCZ" | "DOCH", size: number, id: number) {
    const input = Buffer.allocUnsafe(size);
    input.write(kind);
    input.writeUInt32LE(protocolVersion, 4);
    input.writeUInt32LE(id, 8);
    return input;
}

function pack({ data }: ZipEntry) {
    const chunks: Uint8Array[] = [];
    let crc = 0;
    let size = 0;
    const block = 8 << 20;
    // Even an empty file has one final DEFLATE block.
    for (let at = 0; at === 0 || at < data.length; at += block) {
        const source = data.subarray(at, at + block);
        exchange(
            "zip",
            (id) => {
                const input = request("DOCB", 17 + source.length, id);
                input.writeUInt32LE(crc, 12);
                input[16] = Number(at + source.length === data.length);
                input.set(source, 17);
                return input;
            },
            (output, id) => {
                const frame = frameView(output, id, "DOCB");
                if (output.length <= 16) throw new EngineError("response", "Empty ZIP block");
                crc = frame.getUint32(12, true);
                chunks.push(output.subarray(16));
                size += output.length - 16;
            },
        );
    }
    return { crc, size, chunks };
}

// Keep one call for small bundles. For larger workspaces send bounded bodies
// independently, then insert them at the offsets supplied by the Rust writer.
export function zip(entries: readonly ZipEntry[]): Buffer {
    if (entries.length > 65535) throw new EngineError("limit", "ZIP entry count");
    let metadata = 16;
    let bytes = 0;
    for (const { name, data } of entries) {
        const size = Buffer.byteLength(name);
        if (size > 65535 || data.length > 0xffffffff)
            throw new EngineError("limit", "ZIP entry size");
        metadata += 6 + size;
        bytes += data.length;
    }
    const detached = metadata + bytes > maxInput;
    const length = metadata + (detached ? entries.length * 8 : bytes);
    if (length > maxInput) throw new EngineError("limit", "ZIP metadata size");
    const bodies = detached ? entries.map(pack) : undefined;
    const kind = detached ? "DOCH" : "DOCZ";
    return exchange(
        "zip",
        (id) => {
            const input = request(kind, length, id);
            input.writeUInt32LE(entries.length, 12);
            let offset = 16;
            for (const [index, { name, data }] of entries.entries()) {
                const size = input.write(name, offset + 6, "utf8");
                input.writeUInt16LE(size, offset);
                input.writeUInt32LE(data.length, offset + 2);
                offset += 6 + size;
                const body = bodies?.[index];
                if (body) {
                    input.writeUInt32LE(body.crc, offset);
                    input.writeUInt32LE(body.size, offset + 4);
                    offset += 8;
                } else {
                    input.set(data, offset);
                    offset += data.length;
                }
            }
            return input;
        },
        (output, id) => {
            const view = frameView(output, id, kind);
            let at = 12 + 4 * (bodies?.length ?? 0);
            if (output.length < at + 22) throw new EngineError("response", "Invalid ZIP response");
            if (!bodies)
                return Buffer.from(output.buffer, output.byteOffset + at, output.length - at);
            const parts: Uint8Array[] = [];
            for (const [i, body] of bodies.entries()) {
                const end = view.getUint32(12 + 4 * i, true);
                if (end <= at || end > output.length - 22)
                    throw new EngineError("response", "Invalid ZIP offset");
                parts.push(output.subarray(at, end), ...body.chunks);
                at = end;
            }
            parts.push(output.subarray(at));
            return Buffer.concat(parts);
        },
    );
}
