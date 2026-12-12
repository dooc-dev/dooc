import { expect, it } from "vitest";
import { readingLayout } from "./reading-layout.js";

it("lays out the Markdown around embedded resources without opening them", () => {
    const layout = readingLayout(
        [
            "---",
            "private: metadata",
            "---",
            "# Route",
            "",
            "First **stop**.",
            "",
            "![Map](map.svg)",
            "",
            "1. Next bend",
            "",
            "| Stop | Time |",
            "| --- | --- |",
            "| Pier | Noon |",
            "",
            "```mermaid",
            ...Array(13).fill("A --> B"),
            "```",
            "",
            "```js",
            "const text = '<script>';",
            "```",
        ].join("\n"),
    );
    expect(layout).toContain("<h1>Route</h1><p>First <strong>stop</strong>.</p>");
    expect(layout.match(/class="reading-placeholder"/g)).toHaveLength(2);
    expect(layout).toContain("--reading-rows:13");
    expect(layout).toContain("<ol><li>");
    expect(layout).toContain("<td>Noon</td>");
    expect(layout).toContain("&lt;script&gt;");
    expect(layout).not.toMatch(/metadata|map\.svg|<script>|A --&gt; B/);
});
