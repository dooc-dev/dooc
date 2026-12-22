import { describe, expect, it } from "vitest";
import { rustMarkdownSupported } from "./markdown-support.js";

describe("Markdown compatibility", () => {
    it("accepts complete blocks, literal URL examples and separate command lines", () => {
        expect(rustMarkdownSupported("\uFEFF---\r\ntitle: One\r\n---\r\n- item")).toBe(true);
        expect(rustMarkdownSupported("1. Hello\n\n~~~js\nok\n~~~")).toBe(true);
        expect(rustMarkdownSupported("[site](https://www.example.org)")).toBe(true);
        expect(rustMarkdownSupported("See www.example.org")).toBe(true);
        expect(rustMarkdownSupported("Use `https://` in a URL.")).toBe(true);
        expect(rustMarkdownSupported("`<port>`\n\nTable a\\|b\n\nuser@site.test")).toBe(true);
        expect(rustMarkdownSupported("1. Start\n\n   ~~~js\n   ready\n   ~~~")).toBe(true);
    });

    it("checks mailto prefixes within the same word as the address", () => {
        const prefixes = "mailto:".repeat(4000);
        expect(rustMarkdownSupported(`${prefixes} user@site.test`)).toBe(true);
        expect(rustMarkdownSupported(`${prefixes}user@site.test`)).toBe(false);
    });

    it("defers formatted table rows without a leading pipe until the next blank line", () => {
        const table = "A | B\r\n---|---\r\nrow\r\n";
        expect(rustMarkdownSupported(`${table}\`code\` | x`)).toBe(false);
        expect(rustMarkdownSupported(`${table}**name**`)).toBe(false);
        expect(rustMarkdownSupported(`${table}| **name** | x`)).toBe(true);
        expect(rustMarkdownSupported(`${table}\r\n**Next**`)).toBe(true);
    });

    it("defers unassigned Unicode reference characters to the runtime case tables", () => {
        for (const label of ["日本語", "Ångström", "꟎", "\u0378"]) {
            const source = `[${label}]\n\n[${label}]: page.md`;
            expect(rustMarkdownSupported(source), label).toBe(!/\p{Cn}/u.test(label));
        }
    });
});
