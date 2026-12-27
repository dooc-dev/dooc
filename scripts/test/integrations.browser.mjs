import { buildBundle } from "../../dist/server/build.js";
import { browserTest, open, root, start, urls } from "./browser-fixture.mjs";
import { testCatalogViewers } from "./catalog-viewers.mjs";
import { testEditorButtons } from "./editor-buttons.mjs";
import { testEditorPresence, testWebPresence } from "./editor-presence.mjs";
import { testFileViewers, testViewerTabs } from "./file-viewers.mjs";
import {
    testBranchConflicts,
    testBranchMenu,
    testConflictPager,
    testDirectMerge,
    testGitConsole,
    testHeaderCommit,
    testHeaderPullRequests,
    testInjectedMerge,
    testMergeElement,
    testMergeRefresh,
    testOriginPullRequests,
} from "./git-console.mjs";
import { testInlineRules } from "./inline-rules.mjs";
import { testInteractivePreview, testLiveImageTabs } from "./interactive-preview.mjs";

import { testViewerLoading } from "./viewer-loading.mjs";

browserTest(
    "Viewer loading keeps the pane colors and Lottie frame while the file arrives",
    (page) => testViewerLoading(page, root, start, open),
);

browserTest("Catalog separates source drafts from binary previews and opens offline", (page) =>
    testCatalogViewers(page, root, start, open, buildBundle),
);

browserTest("File viewers preserve layout, install, update, hot swap and publish offline", (page) =>
    testFileViewers(page, root, start, open, buildBundle),
);

browserTest("Inline rules and URL domains switch views only where they match", (page) =>
    testInlineRules(page, root, start, open),
);

browserTest("Viewer tabs reload every bundled file viewer after a save", (page) =>
    testViewerTabs(page, root, start, open),
);

browserTest("Embedded editor buttons call the host and expand within one sidebar row", (page) =>
    testEditorButtons(page, urls),
);

browserTest(
    "Editor presence supports manual and injected connections across independent workspaces",
    (page) => testEditorPresence(page, root, start, open),
);

browserTest(
    "Editor presence prefills partial hosting settings and leaves on browser workspace switch",
    (page) => testWebPresence(page, urls.web),
);

browserTest(
    "Expanded interactive figures retain input, focus and running scripts across reader surfaces",
    (page) => testInteractivePreview(page, root, start, open, buildBundle),
    { hasTouch: true },
);

browserTest("Image tabs follow the original file across workspace changes", (page) =>
    testLiveImageTabs(page, root, start, open),
);

browserTest(
    "Branch menu fetches and deletes locally and merges into the selected worktree",
    (page) => testBranchMenu(page, root, start),
);

browserTest("Header commit keeps the editor open and respects staged changes", (page) =>
    testHeaderCommit(page, root, start),
);

browserTest(
    "Header pull requests open with one press and merge selected changes in the editor",
    (page) => testHeaderPullRequests(page, root, start),
);

browserTest("Origin PR merges stay inline across local and snapshot workspaces", (page) =>
    testOriginPullRequests(page, root, start),
);

for (const origin of [true, false]) {
    browserTest(`The open branch merges directly and stays local (origin: ${origin})`, (page) =>
        testDirectMerge(page, root, start, origin),
    );
}

browserTest("Injected PR merge applies reviewed decisions only through the host", (page) =>
    testInjectedMerge(page, root, start),
);

browserTest("Standalone PR merge confirms only the displayed revision once", testMergeElement);

for (const mode of ["hosted", "origin", "offline"]) {
    browserTest(`Refresh the merged target without reloading (${mode})`, (page) =>
        testMergeRefresh(page, root, start, mode),
    );
}

browserTest("Conflict pager stays fixed across digit boundaries and accepts direct jumps", (page) =>
    testConflictPager(page, root, start),
);

browserTest("Branch conflicts resolve inline in a single editor pane", (page) =>
    testBranchConflicts(page, root, start),
);

browserTest(
    "Git console commits the reviewed index and takes a document PR through review and merge",
    (page) => testGitConsole(page, root, start),
);
