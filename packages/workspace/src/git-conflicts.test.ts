import { expect, it } from "vitest";
import { conflictBlocks, conflictText } from "./git-conflicts.js";

it("keeps complete inline ranges for adjacent choices, empty sides and a missing final newline", () => {
    const first = "<<<<<<< main\nours\n=======\ntheirs\n>>>>>>> topic\n";
    const next = "<<<<<<< main\n=======\nnew\n>>>>>>> topic";
    const result = conflictBlocks(first + next);
    expect(result.incomplete).toBe(false);
    expect(result.blocks).toMatchObject([
        { from: 0, to: first.length, current: "ours\n", incoming: "theirs\n" },
        { from: first.length, to: first.length + next.length, current: "", incoming: "new\n" },
    ]);
});

it("rejects incomplete blocks and binary or undecodable results", () => {
    const block = "<<<<<<< ours\r\nA\r\n=======\r\nB\r\n>>>>>>> theirs\r\n";
    expect(conflictText(block, "main", "docs/$1")).toBe(
        "<<<<<<< main\r\nA\r\n=======\r\nB\r\n>>>>>>> docs/$1\r\n",
    );
    for (const tail of ["<<<<<<< other", ">>>>>>> branch", "=======", "\0", "\uFFFD"])
        expect(conflictText(block + tail, "main", "feature")).toBeNull();
});
