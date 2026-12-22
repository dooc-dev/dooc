import { EngineError, exchange, frameView, protocolVersion } from "../core/compute.js";
import "./host.js";

/** Keep the Wasm scratch space bounded even for large standalone applications. */
export function encodeApplicationArchive(bytes: Uint8Array): string {
    const block = 13 * 65536; // Every 13 input bytes produce 16 complete digits.
    const parts: string[] = [];
    for (let start = 0; start < bytes.length; start += block) {
        const data = bytes.subarray(start, start + block);
        const text = exchange(
            "applicationArchive",
            (id) => {
                const input = Buffer.allocUnsafe(12 + data.length);
                input.write("DOCA");
                input.writeUInt32LE(protocolVersion, 4);
                input.writeUInt32LE(id, 8);
                input.set(data, 12);
                return input;
            },
            (output, id) => {
                frameView(output, id, "DOCA");
                const encoded = output.subarray(12);
                if (encoded.length !== Math.ceil((data.length * 16) / 13) || encoded.includes(60))
                    throw new EngineError("response", "Invalid application archive");
                return Buffer.from(encoded.buffer, encoded.byteOffset, encoded.length).toString(
                    "latin1",
                );
            },
        );
        parts.push(text);
    }
    return parts.join("");
}

// Serialized into the offline bootstrap. This must work before any module loads.
export function decodeApplicationArchive(text: string): Uint8Array<ArrayBuffer> {
    const size = Math.floor((text.length * 13) / 16);
    if (Math.ceil((size * 16) / 13) !== text.length)
        throw new Error("Incomplete application archive");
    const bytes = new Uint8Array(size);
    // Invert the printable alphabet in rust/engine/src/application.rs.
    const digit = (index: number) => {
        const code = text.charCodeAt(index);
        if (code < 33 || code > 124 || code === 60) throw new Error("Invalid archive digit");
        return code - (code > 60 ? 34 : 33);
    };
    let bits = 0;
    let count = 0;
    let at = 0;
    for (let i = 0; i < text.length; i += 2) {
        const last = i + 1 === text.length;
        const value = digit(i) + (last ? 0 : digit(i + 1) * 91);
        if (value >= (last ? 64 : 8192)) throw new Error("Invalid archive group");
        bits |= value << count;
        count += last ? 6 : 13;
        while (count >= 8) {
            bytes[at++] = bits & 255;
            bits >>>= 8;
            count -= 8;
        }
    }
    if (bits !== 0 || at !== size) throw new Error("Invalid archive padding");
    return bytes;
}
