import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { hasVariations } from "./font-variations.js";

it("distinguishes the variable WOFF2 sample from a static face", () => {
    const font = (name: string) =>
        new Uint8Array(readFileSync(new URL(name, import.meta.url))).buffer;
    expect(hasVariations(font("./model/dm-sans-latin-standard-normal.woff2"))).toBe(true);
    expect(hasVariations(font("../../../server/src/fonts/udev-gothic-regular.woff2"))).toBe(false);
});

it.each([
    [0x00010000, 4, 12],
    [0x4f54544f, 4, 12],
    [0x774f4646, 12, 44],
])("finds the fvar entry in directory format %i", (signature, count, offset) => {
    const data = new DataView(new ArrayBuffer(64));
    data.setUint32(0, signature);
    data.setUint16(count, 1);
    data.setUint32(offset, 0x66766172);
    expect(hasVariations(data.buffer)).toBe(true);
    expect(hasVariations(data.buffer.slice(0, offset + 2))).toBe(false);
});
