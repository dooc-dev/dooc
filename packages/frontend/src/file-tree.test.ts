import { expect, it } from "vitest";
import { indexFiles } from "./file-tree.js";

it("keeps folder totals and expansion state independent of the current search", () => {
    const index = indexFiles([
        { path: "docs/drafts/item10.MD", size: 10, extension: "md" },
        { path: "docs/item.txt", size: 3, extension: "txt" },
        { path: "docs/drafts/item2.md", size: 2, extension: "md" },
        { path: "README", size: 4, extension: "" },
    ]);
    const opened = new Set(["docs"]);
    const paths = (query: string) => index.rows(opened, query).map((row) => row.path);
    expect(paths("drafts")).toEqual([
        "docs",
        "docs/drafts",
        "docs/drafts/item2.md",
        "docs/drafts/item10.MD",
    ]);
    expect(paths("10.md")).toEqual(["docs", "docs/drafts", "docs/drafts/item10.MD"]);
    expect(paths("missing")).toEqual([]);
    expect(paths("")).toEqual(["docs", "docs/drafts", "docs/item.txt", "README"]);
    expect(index.sizes.get("docs")).toBe(15);
    expect(index.sizes.get("docs/drafts")).toBe(12);
    expect(index.extensions).toEqual(["md", "txt"]);
});
