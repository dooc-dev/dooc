import { browserTest, root, start } from "./browser-fixture.mjs";
import {
    testBranchConflicts,
    testBranchMenu,
    testConflictPager,
    testDirectMerge,
    testHeaderCommit,
} from "./git-console.mjs";

browserTest(
    "Branch menu fetches and deletes locally and merges into the selected worktree",
    (page) => testBranchMenu(page, root, start),
);

browserTest("Header commit keeps the editor open and respects staged changes", (page) =>
    testHeaderCommit(page, root, start),
);

for (const origin of [true, false]) {
    browserTest(`The open branch merges directly and stays local (origin: ${origin})`, (page) =>
        testDirectMerge(page, root, start, origin),
    );
}

browserTest("Conflict pager stays fixed across digit boundaries and accepts direct jumps", (page) =>
    testConflictPager(page, root, start),
);

browserTest("Branch conflicts resolve inline in a single editor pane", (page) =>
    testBranchConflicts(page, root, start),
);
