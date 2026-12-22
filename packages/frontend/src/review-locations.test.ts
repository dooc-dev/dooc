import { expect, it } from "vitest";
import { completeLocations } from "./review-locations.js";

const files = [
    { path: "docs/A.md", page: 1 },
    {
        path: "guide.md",
        page: 2,
        patch: "@@ -4,2 +4,3 @@\n before\n-old\n+new\n+more\n@@ -10 +11 @@\n end",
    },
];
it("limits completion to loaded files and the visible lines on one side", () => {
    const find = (token: string) => completeLocations(files, token, "guide.md");
    expect(find("/a.md")).toEqual([{ path: "docs/A.md", page: 1 }]);
    expect(find("@L5").map((r) => [r.side, r.text])).toEqual([
        ["LEFT", "old"],
        ["RIGHT", "new"],
    ]);
    expect(find("@L4-L6")).toEqual([
        { path: "guide.md", page: 2, line: 4, endLine: 6, side: "RIGHT", text: "before" },
    ]);
    for (const token of ["@L4-11", "@L6-4", "@L8", "@L0", "other"]) expect(find(token)).toEqual([]);
    expect(completeLocations(files, "@L", "unknown")).toEqual([]);
});
