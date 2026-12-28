import { browserTest, injectedTests, root, start } from "./browser-fixture.mjs";
import {
    testGitConsole,
    testHeaderPullRequests,
    testInjectedMerge,
    testMergeElement,
    testMergeRefresh,
    testOriginPullRequests,
} from "./git-console.mjs";

browserTest(
    "Header pull requests open with one press and merge selected changes in the editor",
    (page) => testHeaderPullRequests(page, root, start),
);

browserTest("Origin PR merges stay inline across local and snapshot workspaces", (page) =>
    testOriginPullRequests(page, root, start),
);

browserTest("Injected PR merge applies reviewed decisions only through the host", (page) =>
    testInjectedMerge(page, root, start),
);

browserTest("Standalone PR merge confirms only the displayed revision once", testMergeElement);

for (const mode of ["hosted", "origin", "offline"]) {
    browserTest(`Refresh the merged target without reloading (${mode})`, (page) =>
        testMergeRefresh(page, root, start, mode),
    );
}

browserTest(
    "Git console commits the reviewed index and takes a document PR through review and merge",
    (page) => testGitConsole(page, root, start),
);

injectedTests({
    "ux-state": [
        "testGitProgress",
        "testFilesFocusAndLanguage",
        "testSearchRefreshAndTheme",
        "testGitLiveRefresh",
    ],
});
