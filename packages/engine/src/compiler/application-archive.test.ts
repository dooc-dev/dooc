import { expect, it } from "vitest";
import { decodeApplicationArchive, encodeApplicationArchive } from "./application-archive.js";

it("keeps gzip bytes intact without allowing archive data to start an HTML tag", () => {
    const page = Buffer.from("</script><!--\n🦀\r\n");
    const all = Buffer.alloc(256 * 4);
    for (let i = 0; i < 256; ++i) all.writeUInt32BE(i, i * 4);
    const data = Buffer.concat([all, page, Buffer.alloc(1 << 20, 255)]);
    // Cover all tail lengths and cross a chunk boundary with every byte value.
    for (const size of [...Array.from({ length: 40 }, (_, i) => i), data.length, data.length - 1]) {
        const input = data.subarray(0, size);
        const text = encodeApplicationArchive(input);
        expect(text.length).toBe(Math.ceil((size * 16) / 13));
        expect(text.includes("<")).toBe(false);
        expect(input.equals(decodeApplicationArchive(text))).toBe(true);
    }
});

it("rejects truncated groups, invalid digits and word overflows", () => {
    for (const text of ["!", "!!!!!!", "!!<!!", "!!!!!\n!", "!!~!!", "||", "!!|", "!$"])
        expect(() => decodeApplicationArchive(text)).toThrow(/archive/);
});
