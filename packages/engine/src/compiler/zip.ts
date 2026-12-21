// Minimal zip writer (deflate, UTF-8 file names). Hand-rolled to avoid adding an external
// dependency.
// shortcut: no ZIP64 support = can't handle more than 4GB / 65535 entries; switch to a library if
// the docs root outgrows that.
import {
    EngineError,
    engineEnabled,
    exchange,
    maxInput,
    protocolVersion,
} from "../core/compute.js";
import { crc32, deflateRawSync } from "./host.js";

export interface ZipEntry {
    /** Path inside the zip (`/`-separated). */
    name: string;
    data: Buffer;
}

// Fixed date (1980-01-01 00:00) = the same input yields the same zip (reproducible).
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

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
    if (engineEnabled("zip")) {
        const archive = exchange(
            "zip",
            (id) => zipRequest(entries, id),
            (output, id) => {
                const bytes = Buffer.from(output.buffer, output.byteOffset, output.length);
                if (
                    bytes.length < 34 ||
                    bytes.toString("ascii", 0, 4) !== "DOCZ" ||
                    bytes.readUInt32LE(4) !== protocolVersion ||
                    bytes.readUInt32LE(8) !== id
                )
                    throw new EngineError("response", "Invalid ZIP response");
                return bytes.subarray(12);
            },
        );
        if (archive) return archive;
    }
    const locals: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const { name, data } of entries) {
        const nameBuf = Buffer.from(name, "utf8");
        const body = deflateRawSync(data);
        const crc = crc32(data);
        // The "version … name length" part shared by the local and central headers.
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0); // version needed
        common.writeUInt16LE(0x0800, 2); // flag: UTF-8 file names
        common.writeUInt16LE(8, 4); // method: deflate
        common.writeUInt16LE(0, 6); // time
        common.writeUInt16LE(DOS_DATE, 8);
        common.writeUInt32LE(crc, 10);
        common.writeUInt32LE(body.length, 14);
        common.writeUInt32LE(data.length, 18);
        common.writeUInt16LE(nameBuf.length, 22);
        common.writeUInt16LE(0, 24); // extra length
        const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), common, nameBuf]);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(0x031e, 4); // version made by = Unix / 3.0 (unzip keeps UTF-8 names)
        common.copy(central, 6);
        // 32: comment length / 34: disk / 36: internal attr = 0; 38: external attr = Unix mode 0644
        central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
        central.writeUInt32LE(offset, 42);
        locals.push(local, body);
        centrals.push(central, nameBuf);
        offset += local.length + body.length;
    }
    const dir = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, dir, end]);
};
