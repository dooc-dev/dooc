// Read only the font directory. The browser handles outline parsing and decompression.
export function hasVariations(bytes: ArrayBuffer): boolean {
    if (bytes.byteLength < 14) return false;
    const data = new DataView(bytes);
    const signature = data.getUint32(0);
    const fvar = 0x66766172;
    const woff = signature === 0x774f4646;
    if (signature !== 0x774f4632) {
        const count = data.getUint16(woff ? 12 : 4);
        let offset = woff ? 44 : 12;
        for (let i = 0; i < count && offset + 4 <= bytes.byteLength; i++) {
            if (data.getUint32(offset) === fvar) return true;
            offset += woff ? 20 : 16;
        }
        return false;
    }

    // WOFF2 section 4.1 encodes standard tags by index and lengths as UIntBase128.
    if (bytes.byteLength < 48) return false;
    const count = data.getUint16(12);
    let offset = 48;
    for (let i = 0; i < count && offset < data.byteLength; i++) {
        const flags = data.getUint8(offset++);
        const tag = flags & 63;
        const transform = flags >> 6;
        if (tag === 47) return true;
        let outline = tag === 10 || tag === 11;
        if (tag === 63) {
            if (offset + 4 > data.byteLength) return false;
            const name = data.getUint32(offset);
            if (name === fvar) return true;
            outline = name === 0x676c7966 || name === 0x6c6f6361; // glyf or loca
            offset += 4;
        }
        const transformed = outline ? transform !== 3 : transform !== 0;
        for (let n = transformed ? 2 : 1; n > 0; n--) {
            for (let j = 0; j < 5 && offset < data.byteLength; j++) {
                if (data.getUint8(offset++) < 128) break;
            }
        }
    }
    return false;
}
