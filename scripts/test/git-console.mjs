import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function testGitConsole(page, root, start) {
    const repo = join(root, "field-guide");
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" });
    const remote = join(root, "origin.git");
    git("init", "-b", "main");
    git("config", "user.name", "Author");
    git("config", "user.email", "author@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(
        join(repo, "dooc.yaml"),
        "document: {title: Guide, url: guide.md, children: [{document: {title: Reference, url: reference.md}}]}\n",
    );
    writeFileSync(join(repo, "reference.md"), "Reference chapter.\n");
    const guide = join(repo, "guide.md");
    writeFileSync(guide, "# Guide\n\nOriginal.\n");
    const checklist = join(repo, "checklist.md");
    writeFileSync(checklist, "# Checklist\n");
    git("add", ".");
    git("commit", "-m", "Initial");
    git("init", "--bare", "-b", "main", remote);
    git("remote", "add", "origin", remote);
    git("push", "origin", "main");
    git("switch", "-c", "docs/release");
    writeFileSync(guide, "# Guide\n\nReviewed text.\n");
    writeFileSync(checklist, "# Checklist\n\nRead the release guide.\n");
    git("add", "guide.md", "checklist.md");
    writeFileSync(guide, "# Guide\n\nUnfinished text.\n");
    writeFileSync(join(repo, "notes.md"), "Personal notes\n");

    const prs = [];
    let offline = true,
        rejectPush = true,
        fetches = 0,
        reads = 0,
        review;
    globalThis.__doocConsoleOrigin = {
        name: "Test origin",
        capabilities: ["fetch", "push", "createPr", "updatePr", "mergePr", "reviewPr"],
        async read() {
            reads++;
            if (offline) throw new Error("Review service offline");
            return { url: "", defaultBranch: "main", pullRequests: prs };
        },
        async readFiles(_context, target, page) {
            assert.equal(target.headCommit, prs[0].headCommit);
            const path = page === 1 ? "checklist.md" : "guide.md";
            return {
                ...(page === 1 ? { nextPage: 2 } : {}),
                files: [
                    {
                        path,
                        additions: 1,
                        deletions: page === 1 ? 0 : 1,
                        patch: git("diff", `main...${target.headCommit}`, "--", path),
                    },
                ],
            };
        },
        async execute(context, input) {
            if (input.action === "fetch") {
                git("fetch", "origin");
                fetches++;
            } else if (input.action === "push") {
                if (rejectPush) throw new Error("Remote is offline");
                git("push", "-u", "origin", context.branch);
            } else if (input.action === "createPr") {
                assert.equal(git("rev-parse", "origin/docs/release").trim(), context.head);
                prs.unshift({
                    number: 7,
                    title: input.title,
                    body: input.body,
                    base: input.base,
                    baseCommit: git("rev-parse", "main").trim(),
                    head: context.branch,
                    headCommit: context.head,
                    draft: input.draft,
                    state: "open",
                    status: "REVIEW_REQUIRED",
                    url: "https://example.invalid/pull/7",
                });
            } else if (input.action === "reviewPr") {
                assert.equal(input.headCommit, prs[0].headCommit);
                review = input;
                prs[0].status = "APPROVED";
            } else if (input.action === "mergePr") {
                assert.equal(input.previous.headCommit, review.headCommit);
                assert.equal(input.method, "squash");
                const checkout = join(root, "reviewer");
                git("worktree", "add", "--detach", checkout, input.previous.baseCommit);
                git("-C", checkout, "merge", "--squash", input.previous.headCommit);
                git("-C", checkout, "commit", "-m", input.previous.title);
                git("-C", checkout, "push", "origin", "HEAD:refs/heads/main");
                prs[0].state = "merged";
            } else throw new Error("Unexpected provider operation");
        },
    };
    const plugin = join(root, "git-console-origin.mjs");
    writeFileSync(
        plugin,
        "export default {plugins: [], gitOrigin: globalThis.__doocConsoleOrigin};\n",
    );
    try {
        await page.goto(await start("editor", "node", repo, ["--reader-plugins", plugin]));
        await page.locator("#cm .cm-content").first().waitFor({ state: "attached" });
        await page.locator("#nav-git a").click();
        const host = page.locator(".preview-pane.active #git-manager");
        const editor = page.locator("#panel");
        await editor.waitFor({ state: "hidden" });
        assert.equal(
            await host.getByRole("button", { name: /Show editor|Hide editor|Reload/ }).count(),
            0,
        );
        const staged = host.locator('[data-group="staged"]');
        const unstaged = host.locator('[data-group="unstaged"]');
        await staged
            .getByRole("button", {
                name: "View diff for guide.md · Staged · Modified",
                exact: true,
            })
            .waitFor();
        await unstaged
            .getByRole("button", {
                name: "View diff for guide.md · Unstaged · Modified",
                exact: true,
            })
            .waitFor();
        const generate = host.getByRole("button", { name: "Generate diff viewer" });
        await generate.click();
        const viewer = page.getByRole("dialog", { name: "Diff viewer" });
        const frame = viewer.frameLocator("iframe");
        await viewer
            .locator(".git-report-branch")
            .getByText("docs/release", { exact: true })
            .waitFor();
        await frame.locator("body.only").waitFor();
        const preview = await frame.locator("main").innerText();
        assert.match(preview, /Original\./);
        assert.match(preview, /Unfinished text\./);
        assert.doesNotMatch(preview, /Reviewed text|Personal notes/);
        assert.equal(await frame.locator(".before .changed-block").innerText(), "Original.");
        assert.equal(await frame.locator(".after .changed-block").innerText(), "Unfinished text.");
        await frame.getByText("Native", { exact: true }).click();
        assert.match(await frame.locator(".before pre.native:visible").innerText(), /# Guide/);
        assert.equal(await frame.locator(".preview:visible").count(), 0);
        const download = viewer.getByRole("link", { name: "Download HTML" });
        assert.equal(
            await download.getAttribute("href"),
            await viewer.locator("iframe").getAttribute("src"),
        );
        const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
        assert.equal(file.suggestedFilename(), "diff.html");
        assert.match(readFileSync(await file.path(), "utf8"), /Unfinished text\./);
        await viewer.getByRole("button", { name: "Close" }).click();
        assert.ok(await generate.evaluate((button) => button === document.activeElement));
        await host.getByRole("combobox", { name: "Diff viewer layout" }).selectOption("all");
        await generate.click();
        await frame.locator("body.all").waitFor();
        await frame.getByText("Native", { exact: true }).click();
        assert.match(
            await frame.locator(".initial pre.native:visible").innerText(),
            /Unfinished text/,
        );
        await frame.getByText("Preview", { exact: true }).click();
        const reference = frame.getByRole("link", { name: "Reference", exact: true });
        assert.equal(await reference.locator("..").getAttribute("data-state"), "unchanged");
        await reference.click();
        await frame
            .locator("article.preview:visible")
            .getByText("Reference chapter.", { exact: true })
            .waitFor();
        assert.equal(await frame.locator(".page:visible").count(), 1);
        await frame.getByRole("link", { name: "Guide", exact: true }).click();
        await frame
            .locator("article.preview:visible")
            .getByText("Unfinished text.", { exact: true })
            .waitFor();
        await viewer.getByRole("button", { name: "Close" }).click();
        const show = (group) => group.getByRole("button", { name: "View diff for guide.md" });
        await show(staged).click();
        const patch = host.locator(".git-diff:visible");
        await patch.waitFor();
        assert.match(await patch.innerText(), /\+Reviewed text\./);
        assert.doesNotMatch(await patch.innerText(), /Unfinished/);
        await show(unstaged).click();
        await page.getByText("+Unfinished text.", { exact: true }).waitFor();
        assert.match(await patch.innerText(), /-Reviewed text\./);
        assert.doesNotMatch(await patch.innerText(), /-Original/);
        await unstaged.getByRole("button", { name: "Stage · notes.md", exact: true }).click();
        await staged.getByRole("button", { name: "Unstage · notes.md", exact: true }).click();
        await unstaged.getByRole("button", { name: "Stage · notes.md", exact: true }).waitFor();
        await host.getByLabel("Filter by path").fill("notes");
        assert.equal(await show(staged).count(), 0);
        const commit = host.getByRole("button", { name: "Commit and push" });
        await host.getByLabel("Commit message").fill("  ");
        assert.ok(await commit.isDisabled());
        await host.getByLabel("Commit message").fill("Update the release guide");
        await commit.click();
        await host
            .getByText("Committed locally. Push failed: Remote is offline", { exact: true })
            .waitFor();
        const committed = git("rev-parse", "HEAD").trim();
        assert.match(git("show", "HEAD:guide.md"), /Reviewed text/);
        assert.match(readFileSync(guide, "utf8"), /Unfinished text/);
        assert.equal(git("ls-tree", "HEAD", "notes.md"), "");
        assert.equal(reads, 0);
        rejectPush = false;
        await host.locator(".git-feedback").getByRole("button", { name: "Push" }).click();
        await host.getByText("Push complete", { exact: true }).waitFor();
        assert.equal(git("rev-parse", "HEAD").trim(), committed);
        assert.equal(git("--git-dir", remote, "rev-parse", "docs/release").trim(), committed);
        await host.locator(".git-feedback").getByRole("button", { name: "Pull requests" }).click();
        await host.getByText("Review service offline", { exact: true }).waitFor();
        offline = false;
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        const form = host.locator(".git-pr-create");
        await form.getByLabel("Title").fill("Update the release guide");
        await form.getByLabel("Description").fill("Clarifies the reviewed release steps.");
        assert.equal(await form.getByLabel("Base branch").inputValue(), "main");
        assert.equal(await form.getByLabel("Draft", { exact: true }).isChecked(), false);
        await form.getByRole("button", { name: "Create pull request" }).click();
        await host.getByText("Pull request created", { exact: true }).waitFor();
        const row = host.locator(".git-pr-row");
        await row.locator(".git-pr-open").click();
        await host.locator('[data-git-view="changes"]').click();
        prs[0].headCommit = prs[0].baseCommit;
        await host.locator(".git-sync").getByRole("button", { name: "Push" }).click();
        await host.locator(".git-feedback").getByRole("button", { name: "Pull requests" }).click();
        await row.locator('.git-pr-open[aria-expanded="true"]:focus').waitFor();
        const revision = row.locator(".git-pr-head > summary");
        const guideDiff = row
            .locator(".git-review-file summary")
            .getByText("guide.md", { exact: true });
        await revision.filter({ hasText: prs[0].headCommit.slice(0, 7) }).waitFor();
        assert.equal(await form.count(), 0);
        assert.equal(await host.getByRole("heading", { name: "Pull requests" }).count(), 0);
        await host.locator(".git-tabs").getByLabel("Pull request state").waitFor();
        prs[0].headCommit = committed;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await revision.filter({ hasText: committed.slice(0, 7) }).waitFor();
        await row.getByText("Files changed", { exact: true }).click();
        await row.getByRole("button", { name: "Next" }).click();
        await guideDiff.click();
        await row.getByText("+Reviewed text.", { exact: true }).waitFor();
        const previousPatch = await row.locator(".git-diff").elementHandle();
        writeFileSync(join(repo, "notes.md"), "Updated notes outside the editor\n");
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await previousPatch.waitForElementState("hidden");
        await row.getByText("Page 2", { exact: true }).waitFor();
        await row.getByText("+Reviewed text.", { exact: true }).waitFor();

        const original = prs[0].headCommit;
        const updated = git(
            "commit-tree",
            `${original}^{tree}`,
            "-p",
            original,
            "-m",
            "Confirm release notes",
        ).trim();
        const previousFetches = fetches;
        git("push", remote, `${updated}:refs/heads/docs/release`);
        prs[0].headCommit = updated;
        await page.clock.setFixedTime(new Date(Date.now() + 125_000));
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await row.getByText("Page 1", { exact: true }).waitFor();
        await host.locator(".git-tracking").getByText("1 behind", { exact: true }).waitFor();
        assert.ok(fetches > previousFetches);
        assert.equal(git("rev-parse", "origin/docs/release").trim(), updated);
        assert.equal(await row.locator(".git-review-file[open]").count(), 0);
        assert.equal(await revision.innerText(), `PR head ${updated.slice(0, 7)}`);
        await revision.focus();
        await revision.press("Enter");
        await row.getByText(updated, { exact: true }).waitFor();
        assert.notEqual(updated, git("rev-parse", "HEAD").trim());
        await row.getByRole("button", { name: "Next" }).click();
        await guideDiff.click();
        await row.getByText("+Reviewed text.", { exact: true }).waitFor();
        assert.equal(
            await host.locator(".git-review-link").getAttribute("href"),
            "https://example.invalid/pull/7",
        );
        await row.getByText("Write a review", { exact: true }).click();
        await row.getByLabel("Review decision").selectOption("APPROVE");
        await row.getByLabel("Review comment").fill("The release steps are clear.");
        await row.getByRole("button", { name: "Submit review" }).click();
        await host.getByText("Review submitted", { exact: true }).waitFor();
        assert.equal(review.event, "APPROVE");
        await row.getByLabel("Merge method").selectOption("squash");
        await row.getByRole("button", { name: "Merge pull request" }).click();
        const dialog = page.getByRole("dialog", { name: "Merge pull request" });
        assert.match(
            await dialog.innerText(),
            new RegExp(`${review.headCommit.slice(0, 7)}.*main.*squash`),
        );
        await dialog.getByRole("button", { name: "Cancel" }).click();
        assert.equal(prs[0].state, "open");
        assert.equal(git("--git-dir", remote, "rev-parse", "main").trim(), prs[0].baseCommit);
        await row.getByRole("button", { name: "Merge pull request" }).click();
        await dialog.getByRole("button", { name: "Merge pull request" }).click();
        await host.getByText("Pull request merged", { exact: true }).waitFor();
        await host.getByLabel("Pull request state").selectOption("merged");
        await row.locator(".git-pr-state").getByText("Merged", { exact: true }).waitFor();
        assert.equal(await row.getByRole("button", { name: "Merge pull request" }).count(), 0);
        assert.equal(
            git("--git-dir", remote, "show", "main:guide.md"),
            "# Guide\n\nReviewed text.\n",
        );
        assert.match(readFileSync(guide, "utf8"), /Unfinished text/);
    } finally {
        delete globalThis.__doocConsoleOrigin;
    }
}

export async function testBranchConflicts(page, root, start) {
    const repo = join(root, "branch-conflicts");
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(
        join(repo, "dooc.yaml"),
        "document:\n  title: Launch guide\n  url: guide.md\n  children:\n    - document: {title: Checklist, url: list.md, children: [{document: {title: Links, url: links.md}}]}\n",
    );
    writeFileSync(join(repo, "list.md"), "# Checklist\n");
    writeFileSync(join(repo, "links.md"), "# Links\n\n[Date](absent.md)\n\n![Chart](absent.svg)\n");
    const guide = join(repo, "guide.md");
    const revision = (opening, closing, note, date) => {
        writeFileSync(
            guide,
            `# Launch guide\n\n${opening}\n\n## Review\n\nConfirm the release date with the team.\nUse the checklist below.\n\n${closing}\n`,
        );
        writeFileSync(join(repo, "dates.txt"), `${note}\n`);
        git("add", ".");
        execFileSync("git", ["-C", repo, "commit", "-m", opening], {
            env: { ...process.env, GIT_COMMITTER_DATE: date },
            stdio: "pipe",
        });
    };
    revision("Plan the release.", "Review the changes.", "Draft", "2026-01-01T12:00:00Z");
    git("switch", "-c", "feature");
    revision(
        "Plan a Friday release.",
        "Review the illustrations.",
        "Friday",
        "2026-01-03T17:23:45-0800",
    );
    git("switch", "main");
    revision(
        "Plan a Monday release.",
        "Review the references.",
        "Monday",
        "2026-01-05T02:34:56+0900",
    );
    git("branch", "clean");
    const head = git("rev-parse", "HEAD");

    await page.goto(await start("editor", "node", repo));
    await page.locator("#cm .cm-content").first().waitFor();
    await page
        .locator("select[data-workspace-pane] option")
        .filter({ hasText: "Check branch conflicts" })
        .waitFor({ state: "attached" });
    const language = page.locator("#phead .fm-language input");
    assert.equal(await language.inputValue(), "eng");
    const gap = await language.evaluate((input) => {
        const globe = input.closest(".fm-language").querySelector("[data-language-open] svg");
        return (
            input.getBoundingClientRect().left +
            Number.parseFloat(getComputedStyle(input).paddingLeft) -
            globe.getBoundingClientRect().right
        );
    });
    assert(gap >= 0 && gap <= 3, "The globe sits beside the three-letter code");
    await language.click();
    await page.locator("#fm-lang-picker").getByText("English (eng)").first().waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await language.inputValue(), "eng");
    await page.locator(".workspace-picker-input").click();
    await page
        .locator(".workspace-picker button")
        .filter({ hasText: "Check branch conflicts" })
        .click();
    const panel = page.locator(".branch-conflicts");
    const comparison = page.locator("#editor-header-workspace .merge-comparison");
    const tools = comparison.locator(".merge-tools");
    const incoming = comparison.getByRole("combobox", { name: "Incoming branch" });
    const close = comparison.getByRole("button", { name: "Close" });
    const body = panel.locator(".cm-content");
    const action = (name) => page.locator("#panel").getByRole("button", { name, exact: true });
    const count = tools.locator(".merge-count");
    await panel.getByText("No conflicts between these branches.").waitFor();
    assert.equal(git("status", "--porcelain"), "");
    await incoming.click();
    await comparison.getByRole("option", { name: "feature" }).click();
    await tools.getByText("+3", { exact: true }).waitFor();
    assert.equal(await panel.locator(".merge-tools").count(), 0);
    assert.equal(await comparison.getByRole("button", { name: "Check conflicts" }).count(), 0);
    const gear = page.locator("#gear > button");
    await gear.click();
    await page.locator("#opt-llm").uncheck();
    await gear.click();
    assert.equal(await page.locator("#editor-llm").boundingBox(), null);
    const choices = panel.locator(".merge-choices").first();
    assert.deepEqual(await choices.locator(".merge-branch").allTextContents(), ["main", "feature"]);
    assert.deepEqual(await choices.locator("time").allTextContents(), [
        "2026-01-05 02:34:56",
        "2026-01-03 17:23:45",
    ]);
    assert.equal(await count.getAttribute("aria-label"), "3 unresolved");
    assert.equal(await tools.locator("select, input").count(), 0);
    assert.equal(await action("Merge and stage").count(), 0);
    assert.equal(await tools.getByRole("button").count(), 2);
    for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        assert.deepEqual(
            await choices
                .locator("button")
                .evaluateAll((buttons) =>
                    buttons.map((button) => button.getBoundingClientRect().height),
                ),
            [28, 28, 28],
            "Both branch choices match Keep both",
        );
        assert(
            await choices.locator("time").evaluateAll(
                (times) =>
                    times.length === 2 &&
                    times.every((time) => {
                        const branch = time.previousElementSibling;
                        const label = getComputedStyle(branch);
                        const caption = getComputedStyle(time);
                        return (
                            time.getBoundingClientRect().top >=
                                branch.getBoundingClientRect().bottom &&
                            Number.parseFloat(label.fontSize) >
                                Number.parseFloat(caption.fontSize) &&
                            label.fontWeight ===
                                getComputedStyle(time.closest(".merge-choices").lastElementChild)
                                    .fontWeight &&
                            time.parentElement.scrollHeight <= time.parentElement.clientHeight &&
                            time.parentElement.scrollWidth <= time.parentElement.clientWidth
                        );
                    }),
            ),
            "Branch names appear above full second-resolution timestamps",
        );
        assert(
            await tools.evaluate((controls) => {
                const head = controls.closest("#phead");
                const bounds = head.getBoundingClientRect();
                const branch = head
                    .querySelector(".workspace-picker-input")
                    .getBoundingClientRect();
                const next = controls.querySelector("button:last-child").getBoundingClientRect();
                const close = head
                    .querySelector(".merge-comparison > button")
                    .getBoundingClientRect();
                return (
                    head.scrollWidth <= head.clientWidth &&
                    Math.abs(branch.left + next.right - bounds.left - bounds.right) < 2 &&
                    [...controls.querySelectorAll("input, .merge-count, :scope > button")].every(
                        (el) => {
                            const box = el.getBoundingClientRect();
                            return (
                                box.width > 0 &&
                                Math.abs(box.top + box.height / 2 - close.top - close.height / 2) <
                                    1
                            );
                        },
                    )
                );
            }),
            "The branch pair and conflict navigation share one centered row",
        );
    }
    const rootIssue = page.locator("#sidebar-head .nav-issues:not(.nav-descendant-issues)");
    const rootChildren = page.locator("#sidebar-head .nav-descendant-issues");
    const sidebar = page.locator("#sidebar");
    const toggleSidebar = async () => {
        await page.locator("#sidebar-toggle").click();
        await sidebar.evaluate((node) =>
            Promise.all(node.getAnimations().map((animation) => animation.finished)),
        );
    };
    const checkPosition = async (indicator, branch = false) => {
        const { start, end, lineY, target, symbols, collapsed } = await indicator.evaluate(
            (badge) => {
                const row = badge.parentElement;
                const icon = row.querySelector(
                    "#site-icon-slot, .nav-doc-icon > :is(svg,.doc-icon-frame)",
                );
                const book = icon.querySelector(":scope > .nav-book-pages");
                const artwork = icon.getBoundingClientRect();
                // Measure the rendered page outline independently of the icon picker.
                const end = book
                    ? book.getBoundingClientRect().left -
                      (parseFloat(getComputedStyle(book).strokeWidth) * artwork.width) /
                          (2 * icon.viewBox.baseVal.width)
                    : artwork.left;
                const line = getComputedStyle(row, "::before");
                const box = row.getBoundingClientRect();
                return {
                    start: box.left + parseFloat(line.left) + parseFloat(line.borderLeftWidth),
                    end,
                    lineY:
                        box.top + parseFloat(line.height) - parseFloat(line.borderBottomWidth) / 2,
                    target: badge.getBoundingClientRect().toJSON(),
                    collapsed: document.body.classList.contains("sidebar-closed"),
                    symbols: [...badge.querySelectorAll("svg")].map((svg) =>
                        svg.getBoundingClientRect().toJSON(),
                    ),
                };
            },
        );
        assert.equal(symbols.length, 1, "A row has a single issue indicator");
        assert(target.height >= 24, "The compact symbol keeps its hover and focus target");
        if (branch) {
            assert(
                Math.abs(target.top + target.height / 2 - lineY) < 0.1,
                "The indicator is vertically centered on the connector stroke",
            );
        }
        for (const symbol of symbols) {
            assert.equal(symbol.width, collapsed ? 9 : 10);
            if (!branch) {
                assert(
                    symbol.left >= (collapsed ? 4 : 7),
                    "The outer marker leaves a clear inset from the sidebar edge",
                );
            }
            assert(
                symbol.width > 0 && symbol.left >= 0 && symbol.right <= end,
                "Every issue stays visible to the left of the page icon",
            );
            if (branch) {
                assert(
                    symbol.left - start >= 2 && end - symbol.right >= 2,
                    "The connector has space on both sides of the symbol",
                );
                assert(
                    Math.abs((symbol.left + symbol.right - start - end) / 2) < 0.1,
                    "The indicator bisects the visible line between the stem and page outline",
                );
            }
        }
    };
    await checkPosition(rootIssue);
    await rootIssue.hover();
    await rootIssue.locator('[data-issue="conflict"]').waitFor();
    await page.locator("#sidebar-tooltip").getByText("Conflicts · 2").waitFor();
    assert.equal(await page.locator("#nav-files .nav-issues").count(), 0);
    const parent = page.locator('[data-source-file="list.md"] > .nav-row');
    const child = page.locator('[data-source-file="links.md"] > .nav-row');
    const parentIssues = parent.locator(".nav-descendant-issues");
    const parentToggle = parent.locator(".nav-tree-toggle");
    await parentToggle.focus();
    const insideDisclosure = (badge) =>
        badge.evaluate((el) => {
            const row = el.parentElement;
            const toggle = row.querySelector(".nav-tree-toggle");
            const bounds = toggle.getBoundingClientRect();
            const icon = toggle.querySelector("svg").getBoundingClientRect();
            const marker = el.querySelector("svg").getBoundingClientRect();
            const edge =
                row.id === "sidebar-head"
                    ? row.querySelector("#sidebar-toggle").getBoundingClientRect().left - 7
                    : Math.min(
                          row.getBoundingClientRect().right,
                          document.querySelector("#sidebar-resize").getBoundingClientRect().left,
                      );
            // The SVG viewport grows during rotation. Measure the visible chevron instead.
            const arrow = toggle.querySelector(
                toggle.dataset.expansion === "all" ? ".nav-chevron-double" : ".nav-chevron-single",
            );
            return (
                bounds.left >= row.querySelector("a").getBoundingClientRect().right &&
                Math.abs(marker.right - edge) < 0.1 &&
                marker.right <= bounds.right &&
                marker.left >= arrow.getBoundingClientRect().right + 2 &&
                getComputedStyle(toggle).boxShadow === "none" &&
                Math.abs(marker.top + marker.height / 2 - icon.top - icon.height / 2) < 0.1
            );
        });
    assert(await insideDisclosure(parentIssues));
    assert(await insideDisclosure(rootChildren));
    await page
        .locator("#sidebar-tooltip")
        .getByText("Issues in subpages Reference errors · 2")
        .waitFor();
    const rootToggle = page.locator("[data-nav-root-toggle]");
    // First expand all branches, then fold the whole tree into the site title.
    await rootToggle.click();
    await rootToggle.click();
    await checkPosition(rootIssue);
    assert.equal(
        await rootChildren.getAttribute("aria-label"),
        "Issues in subpages\nReference errors · 2",
    );
    await toggleSidebar();
    await checkPosition(rootIssue);
    assert(
        await rootChildren.evaluate(
            (el) =>
                el.querySelector("svg").getBoundingClientRect().left >=
                el.parentElement.querySelector("#site-icon-slot").getBoundingClientRect().right,
        ),
    );
    await rootIssue.focus();
    await page.locator("#sidebar-toggle").focus();
    await page
        .locator("#sidebar-tooltip")
        .getByText("Launch guide Conflicts · 2 Issues in subpages Reference errors · 2")
        .waitFor();
    await toggleSidebar();
    await rootToggle.click();
    await rootIssue.locator('[data-issue="conflict"]').waitFor();
    const summaryPosition = { x: 27, y: 14 };
    await parentToggle.click({ position: summaryPosition });
    await child.locator('[data-issue="reference"]').waitFor();
    await checkPosition(child.locator(".nav-issues"), true);
    assert.equal(await parent.locator(".nav-issues").count(), 1);
    assert(await insideDisclosure(parentIssues));
    assert.equal(
        await parentIssues.getAttribute("aria-label"),
        await rootChildren.getAttribute("aria-label"),
    );
    assert.equal(await panel.locator(".cm-lineNumbers .cm-issue").count(), 6);
    assert.equal(await page.locator("#preview-panes .preview-pane").count(), 1);
    assert.equal(await page.locator("#cm").isVisible(), false);
    assert.match(await body.innerText(), /Monday release/);
    assert.match(await body.innerText(), /Friday release/);
    await action("Use feature 2026-01-03 17:23:45").first().click();
    await tools.getByText("+2", { exact: true }).waitFor();
    await page.locator('#sidebar-head [aria-label="Conflicts · 1"]').waitFor();
    assert.equal(await panel.locator(".cm-lineNumbers .cm-issue").count(), 3);
    await page.keyboard.press("Control+z");
    await tools.getByText("+3", { exact: true }).waitFor();
    await page.locator('#sidebar-head [aria-label="Conflicts · 2"]').waitFor();
    await action("Keep both").first().click();
    await action("Use main 2026-01-05 02:34:56").first().click();
    await action("Next conflict").click();
    assert.equal(await body.getAttribute("aria-label"), "dates.txt");
    await tools.getByText("+1", { exact: true }).waitFor();
    await rootIssue.waitFor({ state: "detached" });
    assert.equal(await page.locator("#nav-files .nav-issues").count(), 0);
    await body.press("Control+a");
    await page.keyboard.insertText("A custom resolution");
    await tools.getByText("✓", { exact: true }).waitFor();
    assert.equal(await count.getAttribute("aria-label"), "Resolved");
    await action("Previous conflict").click();
    assert.equal(await body.getAttribute("aria-label"), "guide.md");
    await action("Next conflict").click();
    assert.equal(await body.innerText(), "A custom resolution");
    await close.click();
    await page.locator(".app-dialog").getByRole("button", { name: "Cancel" }).click();
    assert.equal(await body.innerText(), "A custom resolution");
    assert.equal(git("status", "--porcelain"), "");
    await body.press("ControlOrMeta+s");
    await page.locator(".app-dialog").getByRole("button", { name: "Merge and stage" }).click();
    await panel.getByText("Merge staged. Review and commit in Git.").waitFor();
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("rev-parse", "MERGE_HEAD"), git("rev-parse", "feature"));
    assert.equal(git("ls-files", "-u"), "");
    assert.equal(git("show", ":dates.txt"), "A custom resolution");
    assert.equal(
        readFileSync(guide, "utf8"),
        "# Launch guide\n\nPlan a Monday release.\nPlan a Friday release.\n\n## Review\n\nConfirm the release date with the team.\nUse the checklist below.\n\nReview the references.\n",
    );
    await page.locator("#cm .cm-content").getByText("Plan a Friday release.").waitFor();
    await close.click();
    await page.locator("#nav-git a").click();
    const host = page.locator("#git-manager");
    await host.getByText(/Pending merge/).waitFor();
    await host.getByLabel("Commit message").fill("Review release plan");
    await host.locator(".git-primary").click();
    await host.getByText("Commit created").waitFor();
    assert.equal(git("log", "-1", "--format=%P"), `${head} ${git("rev-parse", "feature")}`);
    await child.locator("a").click();
    const lines = page.locator("#cm .cm-lineNumbers .cm-issue");
    await lines.nth(1).waitFor();
    assert.deepEqual(await lines.allTextContents(), ["3", "5"]);
    const arrowLeft = () =>
        parentToggle.locator("svg").evaluate((arrow) => arrow.getBoundingClientRect().left);
    const withSummary = await arrowLeft();
    const source = page.locator("#cm .cm-content").first();
    await source.press("Control+a");
    await page.keyboard.insertText("# Links\n\n[Guide](guide.md)\n");
    await lines.first().waitFor({ state: "detached" });
    await child.locator(".nav-issues").waitFor({ state: "detached" });
    await parentIssues.waitFor({ state: "detached" });
    await rootChildren.waitFor({ state: "detached" });
    assert.equal(await arrowLeft(), withSummary, "Clearing subpage issues keeps the arrow aligned");
    await source.press("Control+z");
    await lines.nth(1).waitFor();
    await toggleSidebar();
    await checkPosition(child.locator(".nav-issues"));
    await child.hover();
    await page.locator("#sidebar-tooltip").getByText("Links Reference errors · 2").waitFor();
    await source.press("Control+End");
    await page.keyboard.insertText("\n<<<<<<< main\nfirst\n=======\nother\n>>>>>>> feature\n");
    for (const row of [child, parentIssues, rootChildren]) {
        const dot = row.locator('[data-issue="mixed"] path');
        await dot.waitFor();
        assert(
            await dot.evaluate((path) => {
                const style = getComputedStyle(path);
                return style.fill === style.color && path.getBoundingClientRect().width <= 5;
            }),
        );
    }
    await toggleSidebar();
    await parentToggle.hover({ position: summaryPosition });
    await page
        .locator("#sidebar-tooltip")
        .getByText("Issues in subpages Conflicts · 1 Reference errors · 2")
        .waitFor();
}
