import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import { build } from "esbuild";
import { terminal } from "../../dist/server/terminal.js";

async function expectGitWarning(run) {
    const warn = mock.method(terminal, "warn", () => {});
    try {
        await run();
        assert.deepEqual(
            warn.mock.calls.map((call) => call.arguments),
            [["git operation failed"]],
        );
    } finally {
        warn.mock.restore();
    }
}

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
        fileReads = 0,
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
            fileReads++;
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
        // Keep the header badge in one cache window until the explicit refresh below.
        const startedAt = Date.now();
        await page.clock.setFixedTime(new Date(startedAt));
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
        const textPage = frame.locator(".page-group .page").first();
        assert.equal(
            await frame.locator(".inventory summary [data-state]").innerText(),
            "Updated 1",
        );
        assert.equal(await frame.locator(".report-tools .switch").count(), 0);
        const rules = (blocks) =>
            blocks.map((block) => getComputedStyle(block).borderInlineStartStyle);
        assert.deepEqual(await textPage.locator(".changed-block").evaluateAll(rules), [
            "solid",
            "solid",
        ]);
        const position = () => textPage.evaluate((card) => card.getBoundingClientRect().top);
        const height = () => textPage.evaluate((card) => card.getBoundingClientRect().height);
        const readerHeight = await height();
        await textPage.getByText("Editor", { exact: true }).click();
        assert.match(await frame.locator(".before pre.native:visible").innerText(), /# Guide/);
        assert.equal(await frame.locator(".preview:visible").count(), 0);
        assert.equal(await height(), readerHeight);
        const lines = () =>
            textPage
                .locator(".after .native [data-line]:visible")
                .evaluateAll((rows) => rows.map((row) => Number(row.dataset.line)));
        assert.deepEqual(await lines(), [1, 3]);
        const cardTop = await position();
        await textPage.locator(".expand").click();
        assert.deepEqual(await lines(), [1, 2, 3]);
        assert.deepEqual(await textPage.locator(".after .native [data-line]").evaluateAll(rules), [
            "none",
            "none",
            "solid",
        ]);
        assert.equal(await position(), cardTop);
        await textPage.locator(".expand").click();
        assert.deepEqual(await lines(), [1, 3]);
        assert.equal(await position(), cardTop);
        const download = viewer.getByRole("link", { name: "Download HTML" });
        assert.equal(
            await download.getAttribute("href"),
            await viewer.locator("iframe").getAttribute("src"),
        );
        const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
        assert.equal(file.suggestedFilename(), "diff.html");
        // Character highlights split the saved sentence into multiple text nodes.
        const downloaded = await page.evaluate(
            (source) => {
                const doc = new DOMParser().parseFromString(source, "text/html");
                const passage = doc.querySelector(".after .preview .changed-block");
                return { text: passage?.textContent, marked: !!passage?.querySelector(".edit") };
            },
            readFileSync(await file.path(), "utf8"),
        );
        assert.deepEqual(downloaded, { text: "Unfinished text.", marked: true });
        await viewer.getByRole("button", { name: "Close" }).click();
        // The dialog loses its accessible role before the close handler restores focus.
        await page.locator(".git-report-preview").waitFor({ state: "detached" });
        assert.ok(await generate.evaluate((button) => button === document.activeElement));
        await host.getByRole("combobox", { name: "Diff viewer layout" }).selectOption("all");
        await generate.click();
        await frame.locator("body.all").waitFor();
        const visiblePage = frame.locator(".page:visible");
        await visiblePage.getByText("Editor", { exact: true }).click();
        assert.match(
            await frame.locator(".initial pre.native:visible").innerText(),
            /Unfinished text/,
        );
        await visiblePage.getByText("Reader", { exact: true }).click();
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
        const visiblePatch = await patch.elementHandle();
        await host.getByLabel("Filter by path").fill("guide");
        await host.getByLabel("Filter by path").fill("");
        assert.ok(await visiblePatch.evaluate((node) => node.isConnected));
        const headerTop = () => host.locator(".git-header").evaluate((node) => node.offsetTop);
        const top = await headerTop();
        await unstaged.getByRole("button", { name: "Stage · notes.md", exact: true }).click();
        await staged.getByRole("button", { name: "Unstage · notes.md", exact: true }).waitFor();
        assert.equal(await headerTop(), top);
        await staged.getByRole("button", { name: "Unstage · notes.md", exact: true }).click();
        await unstaged.getByRole("button", { name: "Stage · notes.md", exact: true }).waitFor();
        await host.getByLabel("Filter by path").fill("notes");
        assert.equal(await show(staged).count(), 0);
        await host.locator(".git-commit-options summary").click();
        const commit = host.getByRole("button", { name: "Commit and push" });
        await host.getByLabel("Commit message").fill("  ");
        assert.ok(await commit.isEnabled());
        await host.getByLabel("Commit message").fill("Update the release guide");
        await expectGitWarning(async () => {
            await commit.click();
            await host
                .getByText("Committed locally. Push failed: Remote is offline", { exact: true })
                .waitFor();
        });
        const committed = git("rev-parse", "HEAD").trim();
        assert.match(git("show", "HEAD:guide.md"), /Reviewed text/);
        assert.match(readFileSync(guide, "utf8"), /Unfinished text/);
        assert.equal(git("ls-tree", "HEAD", "notes.md"), "");
        // Only the header's request badge asks the provider. The Changes view never does.
        assert.ok(reads <= 1);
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
        const beforeEdit = fileReads;
        writeFileSync(join(repo, "notes.md"), "Updated notes outside the editor\n");
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await previousPatch.waitForElementState("hidden");
        await row.getByText("Page 2", { exact: true }).waitFor();
        await row.getByText("+Reviewed text.", { exact: true }).waitFor();
        assert.equal(fileReads, beforeEdit);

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
        await page.clock.setFixedTime(new Date(startedAt + 125_000));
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
        await row.getByRole("button", { name: "Merge pull request" }).click();
        const dialog = page.getByRole("dialog", { name: "Merge pull request" });
        await dialog
            .locator("dooc-pull-request-merge")
            .getByLabel("Merge method")
            .selectOption("squash");
        assert.match(
            await dialog.innerText(),
            new RegExp(`${review.headCommit.slice(0, 7)}.*main.*squash`),
        );
        await dialog.getByRole("button", { name: "Cancel" }).click();
        assert.equal(prs[0].state, "open");
        assert.equal(git("--git-dir", remote, "rev-parse", "main").trim(), prs[0].baseCommit);
        await row.getByRole("button", { name: "Merge pull request" }).click();
        await dialog.getByLabel("Merge method").selectOption("squash");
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

export async function testConflictPager(page, root, start) {
    const repo = join(root, "conflict-pager");
    mkdirSync(repo);
    const git = (...args) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repo, "dooc.yaml"), "document: { title: Guide, url: guide.md }\n");
    const revision = (name) => {
        const sections = Array.from(
            { length: 103 },
            (_, index) =>
                `## Section ${index + 1}\n\n${name} ${index + 1}\n\nUnchanged details for ${index + 1}.\n\n`,
        );
        writeFileSync(join(repo, "guide.md"), sections.join(""));
        writeFileSync(
            join(repo, "updated.txt"),
            name === "Incoming" ? "Updated text\n" : "Old text\n",
        );
        if (name === "Base") writeFileSync(join(repo, "removed.txt"), "Removed text\n");
        if (name === "Incoming") {
            git("rm", "removed.txt");
            writeFileSync(join(repo, "added.txt"), "New text\n");
        }
        git("add", ".");
        git("commit", "-m", name);
    };
    revision("Base");
    git("switch", "-c", "review");
    revision("Incoming");
    git("switch", "main");
    revision("Current");
    await page.goto(await start("editor", "node", repo));
    await page
        .locator("select[data-workspace-pane] option[data-merge-target]")
        .first()
        .waitFor({ state: "attached" });
    await page.locator(".workspace-picker-input").click();
    await page.getByRole("button", { name: "Merge", exact: true }).click();
    const pager = page.locator(".merge-pager");
    const field = pager.getByRole("combobox", { name: "Change position" });
    const previous = pager.getByRole("button", { name: "Previous change" });
    const next = pager.getByRole("button", { name: "Next change" });
    const list = pager.getByRole("listbox");
    await field.waitFor();
    const checkbox = (name) => page.getByRole("checkbox", { name, exact: true });
    const denominator = pager.locator(".merge-position > span");
    const heading = page.locator(".merge-file-heading");
    const decisionPath = page.locator("#phead .merge-path");
    const summary = page.locator(".merge-diff");
    const totals = await summary.innerText();
    assert.equal(await denominator.innerText(), "/106");
    // The filters open with the list of the position number.
    assert.equal(await page.getByRole("button", { name: "Filter changes" }).count(), 0);
    await field.click();
    for (const name of ["New", "Conflict", "Updated", "Deleted"]) {
        assert(await checkbox(name).isChecked());
    }
    await checkbox("Conflict").uncheck();
    assert.equal(await denominator.innerText(), "/3");
    assert.equal(await decisionPath.innerText(), "added.txt");
    // A change reads like its file: no Git headers, hunk headers or line markers.
    assert.doesNotMatch(await page.locator(".merge-file-patch").innerText(), /diff --git|@@|^\+/m);
    assert.equal(
        await page
            .locator(".merge-file-patch .git-line.add")
            .innerText()
            .then((line) => line.trim()),
        "New text",
    );
    await checkbox("New").uncheck();
    assert.equal(await decisionPath.innerText(), "removed.txt");
    assert.match(await page.locator(".merge-file-patch").innerText(), /Removed text/);
    await checkbox("Deleted").uncheck();
    assert.equal(await decisionPath.innerText(), "updated.txt");
    assert.match(await page.locator(".merge-file-patch").innerText(), /Updated text/);
    assert.equal(await denominator.innerText(), "/1");
    await checkbox("Updated").uncheck();
    assert.equal(await denominator.innerText(), "/0");
    assert.equal(await field.inputValue(), "0");
    assert.equal(await heading.innerText(), "No results");
    assert((await next.isDisabled()) && (await previous.isDisabled()));
    assert.equal(await summary.innerText(), totals);
    assert.equal(await page.getByRole("button", { name: "Merge and stage" }).count(), 0);
    await checkbox("Conflict").check();
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    assert.equal(await field.inputValue(), "1");
    assert.equal(await pager.locator(".merge-position > span").innerText(), "/103");
    const arrows = () =>
        pager
            .locator(":scope > button")
            .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().x));
    for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const start = await arrows();
        await field.click();
        await list.waitFor();
        assert.equal(await list.getByRole("option").count(), 103);
        assert(
            await list.evaluate(
                (el) =>
                    el.clientHeight === 10 * el.firstElementChild.offsetHeight &&
                    el.scrollHeight > el.clientHeight,
            ),
        );
        await field.pressSequentially("100");
        assert.deepEqual(await arrows(), start);
        await field.press("Enter");
        assert.equal(await field.inputValue(), "100");
        assert.deepEqual(await arrows(), start);
        await next.click();
        assert.equal(await field.inputValue(), "101");
        const box = await denominator.boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await list.locator('[data-value="1"]').click();
        assert.equal(await field.inputValue(), "1");
        await previous.click();
        assert.equal(await field.inputValue(), "103");
        await next.click();
        assert.equal(await field.inputValue(), "1");
        assert.deepEqual(await arrows(), start);
        assert(await page.locator("#phead").evaluate((el) => el.scrollWidth <= el.clientWidth));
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
        .locator("select[data-workspace-pane] option[data-merge-target]")
        .first()
        .waitFor({ state: "attached" });
    assert.equal(await page.locator("#phead .fm-language, #phead [data-language-open]").count(), 0);
    const language = page.locator("#sidebar-display .pane-language");
    await language.click();
    const translations = page.locator("#fm-lang-picker");
    await translations.locator('[data-value="eng"]').waitFor();
    await translations.getByRole("combobox").fill("jpn");
    assert.equal(
        await translations.locator('[data-value="jpn"] .language-toggle').textContent(),
        "+",
    );
    await page.keyboard.press("Escape");
    assert.equal(await language.getAttribute("aria-expanded"), "false");
    const toolsCard = page.locator("#nav-tools");
    await toolsCard.locator(".git-branch-caption").click();
    const chooser = page.getByRole("dialog", { name: "Open project" });
    await chooser.waitFor();
    assert.equal(await toolsCard.evaluate((card) => card.open), true);
    await page.keyboard.press("Escape");
    await chooser.waitFor({ state: "hidden" });
    const arrow = toolsCard.locator(".workspace-location > .nav-icon").last();
    await arrow.click();
    assert.equal(await toolsCard.evaluate((card) => card.open), false);
    assert(await arrow.locator(".nav-chevron-right").isVisible());
    await arrow.click();
    assert(await arrow.locator(".nav-chevron-down").isVisible());
    assert.equal(await arrow.evaluate((icon) => getComputedStyle(icon).transform), "none");
    await page.locator(".workspace-picker-input").click();
    await page.getByRole("button", { name: "Merge", exact: true }).click();
    const panel = page.locator(".branch-conflicts");
    const comparison = page.locator("#editor-header-workspace .merge-comparison");
    const tools = comparison.locator(".merge-tools");
    const incoming = comparison.getByRole("combobox", { name: "Incoming branch" });
    const close = () => comparison.getByRole("button", { name: "Remove comparison" }).click();
    const body = panel.locator(".cm-content");
    const action = (name) => page.locator("#panel").getByRole("button", { name, exact: true });
    const position = tools.getByRole("combobox", { name: "Change position" });
    await tools.getByText("✓", { exact: true }).waitFor();
    assert.equal(await incoming.inputValue(), "clean");
    assert.equal(await comparison.locator(".merge-diff").isVisible(), false);
    await incoming.click();
    assert.equal(await comparison.locator(".branch-default").count(), 0);
    // The comparison ends with its own button, not with a row of the branch list.
    assert.equal(await comparison.getByRole("option", { name: "Remove comparison" }).count(), 0);
    assert.equal(await comparison.getByRole("button", { name: "Remove comparison" }).count(), 1);
    await incoming.press("Escape");
    await tools.getByText("✓", { exact: true }).waitFor();
    assert.equal(await tools.getByRole("button").count(), 0);
    assert.equal(await position.isVisible(), false);
    assert.ok(
        await incoming.evaluate((input) => input.clientWidth >= input.scrollWidth),
        "The incoming branch fits beside the check mark",
    );
    assert.equal(await panel.count(), 0);
    assert.equal(git("status", "--porcelain"), "");
    await incoming.click();
    await comparison.getByRole("option", { name: "feature" }).click();
    await comparison.locator('.merge-tools[aria-label="3 unresolved"]').waitFor();
    const summary = comparison.getByRole("button", { name: "Branch diff" });
    await summary.click();
    const preview = page.locator(".branch-diff-preview");
    assert.match(await preview.innerText(), /Friday release/);
    assert.equal(await preview.locator(".git-line.add").count(), 3);
    const history = preview.locator(".merge-history");
    const revisionRow = history.locator(".merge-commit > summary");
    await revisionRow.waitFor();
    assert.equal(await revisionRow.locator("bdi").innerText(), "Plan a Friday release.");
    assert.equal(await revisionRow.locator("time").innerText(), "2026-01-03");
    assert.equal(await history.locator(".git-diff").count(), 0);
    await revisionRow.click();
    const files = history.locator(".merge-commit-files");
    await files.locator(".git-diff").first().waitFor();
    assert.deepEqual(await files.locator(".git-filename").allInnerTexts(), [
        "dates.txt",
        "guide.md",
    ]);
    assert.equal((await files.locator(".git-line.del").innerText()).trim(), "Draft");
    assert.doesNotMatch(await files.innerText(), /Monday|diff --git|@@/);
    await files.getByText("guide.md", { exact: true }).click();
    await files.getByText("Plan a Friday release.", { exact: true }).waitFor();
    assert.equal(git("status", "--porcelain"), "");
    await page.locator(".app-dialog").getByRole("button", { name: "Close" }).click();
    assert.equal(await panel.locator(".merge-tools").count(), 0);
    assert.equal(await comparison.getByRole("button", { name: "Check conflicts" }).count(), 0);
    const gear = page.locator("#gear > button");
    await gear.click();
    // Keep the sidebar nodes stable while hovering diagnostics in a draft.
    await page.locator("#opt-autosave").uncheck();
    await page.locator("#opt-llm").uncheck();
    await gear.click();
    assert.equal(await page.locator("#editor-llm").boundingBox(), null);
    const choices = panel.locator(".merge-choices").first();
    const uiLanguage = page.locator("#ui-language");
    await uiLanguage.selectOption("jpn", { force: true });
    assert.notEqual(await choices.locator("button").last().textContent(), "Keep both");
    await uiLanguage.selectOption("eng", { force: true });
    assert.equal(await choices.locator("button").last().textContent(), "Keep both");
    assert.equal(await tools.getAttribute("aria-label"), "3 unresolved");
    assert.equal(await incoming.getAttribute("placeholder"), "Incoming branch");
    assert.deepEqual(await choices.locator(".merge-branch").allTextContents(), ["main", "feature"]);
    // The buttons name the branches; the time of each latest commit is in the tooltip.
    assert.equal(await choices.locator("time").count(), 0);
    assert.deepEqual(
        await choices
            .locator("button[data-branch]")
            .evaluateAll((buttons) => buttons.map((button) => button.title)),
        ["Use main · 2026-01-05 02:34:56", "Use feature · 2026-01-03 17:23:45"],
    );
    assert.equal(await position.inputValue(), "1");
    assert.equal(await tools.locator(".merge-position > span").innerText(), "/3");
    assert.equal(await summary.locator(".added").innerText(), "+3");
    assert.equal(await tools.innerText().then((text) => text.includes("+3")), false);
    assert.equal(await action("Merge and stage").isVisible(), false);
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
            await tools.evaluate((controls) => {
                const head = controls.closest("#phead");
                const branch = head
                    .querySelector(".workspace-picker-input")
                    .getBoundingClientRect();
                const next = controls.querySelector(".merge-pager").getBoundingClientRect();
                const center = head
                    .querySelector("#editor-header-workspace")
                    .getBoundingClientRect();
                return (
                    head.scrollWidth <= head.clientWidth &&
                    Math.abs(branch.left + next.right - center.left - center.right) < 2 &&
                    [
                        ...controls.querySelectorAll(
                            ".merge-pager .language-select-input, .merge-pager > button",
                        ),
                    ].every((el) => {
                        const box = el.getBoundingClientRect();
                        return (
                            box.width > 0 &&
                            Math.abs(box.top + box.height / 2 - center.top - center.height / 2) < 1
                        );
                    })
                );
            }),
            "The branch pair and conflict navigation share one centered row",
        );
    }
    const rootIssue = page.locator("#sidebar-head .nav-issues:not(.nav-descendant-issues)");
    const rootChildren = page.locator("#sidebar-head .nav-descendant-issues");
    const sidebar = page.locator("#sidebar");
    // Returning to the wide viewport reopens the sidebar; measure it once it has settled.
    await page.waitForFunction(() =>
        ["sidebar", "sidebar-slot"].every((id) => {
            const node = document.getElementById(id);
            return (
                node.getAnimations().length === 0 &&
                node.getBoundingClientRect().width ===
                    document.getElementById("sidebar").getBoundingClientRect().width
            );
        }),
    );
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
    const conflictArrow = await rootIssue.locator('[data-issue="conflict"] path').getAttribute("d");
    assert.ok(conflictArrow);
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
            const arrow = [...toggle.querySelectorAll("path")].find(
                (path) => path.getBoundingClientRect().width > 0,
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
    await action("Use feature").first().click();
    await comparison.locator('.merge-tools[aria-label="2 unresolved"]').waitFor();
    await page.locator('#sidebar-head [aria-label="Conflicts · 1"]').waitFor();
    assert.equal(await panel.locator(".cm-lineNumbers .cm-issue").count(), 3);
    await page.keyboard.press("Control+z");
    await comparison.locator('.merge-tools[aria-label="3 unresolved"]').waitFor();
    await page.locator('#sidebar-head [aria-label="Conflicts · 2"]').waitFor();
    await action("Keep both").first().click();
    await action("Use main").first().click();
    // Resolving the last conflict of a file continues with the next file.
    await panel.locator('.cm-content[aria-label="dates.txt"]').waitFor();
    // Back in the resolved file, the editor's own undo restores its last conflict.
    await action("Previous change").click();
    await panel.locator('.cm-content[aria-label="guide.md"]').waitFor();
    await body.press("Control+z");
    await comparison.locator('.merge-tools[aria-label="2 unresolved"]').waitFor();
    await action("Use main").first().click();
    assert.equal(await body.getAttribute("aria-label"), "dates.txt");
    await comparison.locator('.merge-tools[aria-label="1 unresolved"]').waitFor();
    await rootIssue.waitFor({ state: "detached" });
    assert.equal(await page.locator("#nav-files .nav-issues").count(), 0);
    await body.press("Control+a");
    await page.keyboard.insertText("A custom resolution");
    await position.click();
    const conflict = comparison.getByRole("checkbox", { name: "Conflict" });
    await conflict.uncheck();
    assert.equal(await panel.locator(".merge-file-heading").innerText(), "No results");
    await conflict.check();
    await page.keyboard.press("Escape");
    await action("Next change").click();
    assert.equal(await body.innerText(), "A custom resolution");
    const merge = tools.getByRole("button", { name: "Merge and stage" });
    assert.equal(await merge.locator("svg path").getAttribute("d"), conflictArrow);
    assert.equal(await tools.getAttribute("aria-label"), "Resolved");
    assert.equal(await position.inputValue(), "2");
    await action("Previous change").click();
    assert.equal(await position.inputValue(), "1");
    assert.equal(await body.getAttribute("aria-label"), "guide.md");
    await action("Next change").click();
    assert.equal(await body.innerText(), "A custom resolution");
    await close();
    await page.locator(".app-dialog").getByRole("button", { name: "Cancel" }).click();
    assert.equal(await body.innerText(), "A custom resolution");
    assert.equal(git("status", "--porcelain"), "");
    await body.press("ControlOrMeta+s");
    await page.locator(".app-dialog").getByRole("button", { name: "Merge and stage" }).click();
    await comparison.waitFor({ state: "detached" });
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("rev-parse", "MERGE_HEAD"), git("rev-parse", "feature"));
    assert.equal(git("ls-files", "-u"), "");
    assert.equal(git("show", ":dates.txt"), "A custom resolution");
    assert.equal(
        readFileSync(guide, "utf8"),
        "# Launch guide\n\nPlan a Monday release.\nPlan a Friday release.\n\n## Review\n\nConfirm the release date with the team.\nUse the checklist below.\n\nReview the references.\n",
    );
    await page.locator("#cm .cm-content").getByText("Plan a Friday release.").waitFor();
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

export async function testBranchMenu(page, root, start) {
    const repo = join(root, "branch-menu");
    const remote = join(root, "branch-menu.git");
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repo, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    const guide = join(repo, "guide.md");
    writeFileSync(guide, "# Guide\n");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    git("branch", "review");
    for (let i = 0; i < 8; i++) git("branch", `sample/${i}`);
    writeFileSync(guide, "# Guide\n\nNew text.\n");
    git("commit", "-am", "new");
    const incoming = git("rev-parse", "HEAD");
    git("init", "--bare", "--initial-branch=main", remote);
    git(
        "push",
        remote,
        "HEAD:refs/heads/topic/new",
        "HEAD:refs/heads/sample/6",
        "HEAD:refs/heads/sample/7",
    );
    git("remote", "add", "origin", remote);

    await page.goto(await start("editor", "node", repo));
    const trigger = page.locator(".workspace-picker-input");
    const option = (name) =>
        page.locator(".workspace-picker").getByRole("option", { name, exact: true });
    const dialog = page.getByRole("dialog");
    await trigger.click();
    await page.getByRole("button", { name: "Merge", exact: true }).click();
    const comparison = page.locator(".merge-comparison");
    const sources = comparison.locator("select");
    await sources.locator('option[value="review"]').waitFor({ state: "attached" });
    await trigger.click();
    await option("Fetch from origin").locator(".git-icon svg").click();
    assert.equal(await dialog.locator("select").inputValue(), "topic/new");
    await dialog.getByRole("button", { name: "Get branch" }).click();
    await trigger.click();
    await option("topic/new").waitFor();
    await sources.locator('option[value="topic/new"]').waitFor({ state: "attached" });
    assert.equal(git("rev-parse", "topic/new"), incoming);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const select = dialog.locator("select");
    await select.selectOption("topic/new");
    await dialog.getByRole("button", { name: "Delete local branch" }).click();
    await trigger.click();
    await option("topic/new").waitFor({ state: "detached" });
    await sources.locator('option[value="topic/new"]').waitFor({ state: "detached" });
    await trigger.click();
    await comparison.getByRole("button", { name: "Remove comparison" }).click();
    await trigger.click();
    assert.equal(git("branch", "--list", "topic/new"), "");
    assert.equal(git("--git-dir", remote, "rev-parse", "topic/new"), incoming);
    const popup = page.locator(".workspace-picker:popover-open");
    const footer = popup.locator(".workspace-branch-actions");
    const buttons = footer.getByRole("button");
    await footer.waitFor();
    assert.equal(await popup.locator(".branch-default, .workspace-pull").count(), 0);
    const preference = (name, setting) =>
        popup.getByRole("checkbox", { name: `${name} · ${setting}`, exact: true });
    const gitDiff = page.locator("#opt-git-diff");
    assert.equal(await preference("main", "Auto commit").isChecked(), false);
    assert.equal(await preference("main", "Auto push").isChecked(), false);
    const shortcuts = page.locator("#editor-header-workspace .workspace-select > button:visible");
    const names = () => shortcuts.evaluateAll((buttons) => buttons.map((button) => button.title));
    assert.deepEqual(await names(), ["Commit", "Push"]);
    assert.equal(await shortcuts.locator("svg").count(), 2);
    // Icons by default; the text labels of the buttons are an editor setting.
    assert.deepEqual(await shortcuts.allInnerTexts(), ["", ""]);
    const beforeToggle = await popup.boundingBox();
    await preference("main", "Auto commit").check();
    assert.equal(await gitDiff.isDisabled(), true);
    assert.equal(await gitDiff.isChecked(), false);
    assert.deepEqual(await names(), ["Push"]);
    await preference("main", "Auto push").check();
    assert.deepEqual(await names(), []);
    await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    assert.deepEqual(await popup.boundingBox(), beforeToggle);
    await preference("main", "Auto commit").uncheck();
    assert.equal(await gitDiff.isEnabled(), true);
    assert.equal(await gitDiff.isChecked(), true);
    assert.deepEqual(await names(), ["Commit"]);
    await preference("main", "Auto push").uncheck();
    assert.deepEqual(await names(), ["Commit", "Push"]);
    await preference("review", "Auto commit").check();
    assert.equal(await gitDiff.isChecked(), true);
    assert.equal(await preference("main", "Auto commit").isChecked(), false);
    assert.equal(await preference("review", "Auto push").isChecked(), false);
    await trigger.press("Escape");
    await trigger.click();
    assert.equal(await preference("review", "Auto commit").isChecked(), true);
    await preference("review", "Auto commit").uncheck();
    assert.equal(await trigger.inputValue(), "main");
    assert.ok(
        await popup.locator(".workspace-branch-row").evaluateAll(
            (rows) =>
                rows.length > 0 &&
                rows.every((row) => {
                    const name = row.querySelector('[role="option"]');
                    const settings = row.querySelector(".branch-settings");
                    return (
                        name &&
                        settings &&
                        settings.querySelectorAll('input[type="checkbox"]').length === 2 &&
                        name.getBoundingClientRect().right === settings.getBoundingClientRect().left
                    );
                }),
        ),
    );
    assert.deepEqual(await buttons.allTextContents(), ["Create", "Merge", "Delete", ""]);
    await footer.getByRole("button", { name: "Branch settings" }).click();
    const autoPull = dialog.getByLabel("Auto pull");
    assert.equal(await autoPull.isChecked(), false);
    await autoPull.check();
    await dialog.getByLabel("Auto commit").check();
    await dialog.getByRole("button", { name: "Save" }).click();
    assert.equal(await gitDiff.isDisabled(), true);
    await trigger.click();
    await footer.getByRole("button", { name: "Branch settings" }).click();
    assert.equal(await autoPull.isChecked(), true);
    assert.equal(await dialog.getByLabel("Auto commit").isChecked(), true);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await trigger.click();
    const layout = await popup.evaluate((picker) => {
        const list = picker.querySelector(".language-options");
        const footer = picker.querySelector(".workspace-branch-actions");
        const top = footer.getBoundingClientRect().top;
        const buttons = [...footer.children];
        const compact = buttons.every((button) => {
            const style = getComputedStyle(button);
            return (
                style.borderWidth === "0px" &&
                button.offsetHeight === 24 &&
                style.backgroundColor === "rgba(0, 0, 0, 0)" &&
                button.offsetTop === buttons[0].offsetTop
            );
        });
        const colors = ["--c-ok", "--c-fg-muted", "--c-danger"].every((color, index) => {
            footer.style.color = `var(${color})`;
            return getComputedStyle(footer).color === getComputedStyle(buttons[index]).color;
        });
        footer.style.removeProperty("color");
        list.scrollTop = list.scrollHeight;
        return {
            compact,
            colors,
            seven: list.clientHeight === 7 * list.firstElementChild.offsetHeight,
            fixed: list.scrollTop > 0 && top === footer.getBoundingClientRect().top,
        };
    });
    assert.deepEqual(layout, { compact: true, colors: true, seven: true, fixed: true });
    const merge = footer.getByRole("button", { name: "Merge", exact: true });
    await trigger.press("Home");
    await trigger.press("ArrowDown");
    assert.equal(await merge.getAttribute("title"), "Merge into review");
    await merge.click();
    await comparison.locator(".merge-diff").waitFor();
    assert.equal(await trigger.getAttribute("title"), "review");
    assert.equal(await gitDiff.isChecked(), true);
    const stage = comparison.getByRole("button", { name: "Merge and stage" });
    await stage.waitFor();
    assert(await stage.locator('.git-icon[aria-hidden="true"] svg').isVisible());
    const branchInput = comparison.getByRole("combobox", { name: "Incoming branch" });
    assert.equal(await branchInput.inputValue(), "main");
    await branchInput.click();
    assert.equal(await comparison.locator(".branch-default").innerText(), "(default)");
    await branchInput.press("Escape");
    assert.ok(
        await branchInput.evaluate((input) => input.clientWidth >= input.scrollWidth),
        "The incoming main label is not truncated",
    );
    await page.locator(".branch-conflicts .merge-file-diff .git-line.add").first().waitFor();
    await stage.click();
    assert.match(await dialog.innerText(), /Merge main into review/);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const checkout = git("worktree", "list", "--porcelain")
        .split("\n\n")
        .find((block) => block.includes("branch refs/heads/review"))
        .split("\n")[0]
        .slice("worktree ".length);
    assert.equal(git("-C", checkout, "status", "--porcelain"), "");
    await stage.click();
    await dialog.getByRole("button", { name: "Merge and stage" }).click();
    await comparison.waitFor({ state: "detached" });
    assert.equal(git("-C", checkout, "rev-parse", "HEAD"), base);
    assert.equal(git("-C", checkout, "rev-parse", "MERGE_HEAD"), incoming);
    assert.match(git("-C", checkout, "show", ":guide.md"), /New text/);
    assert.equal(git("branch", "--show-current"), "main");
    assert.equal(git("status", "--porcelain"), "");

    assert.equal(await trigger.getAttribute("title"), "review");
    assert.equal(git("rev-parse", "sample/7"), base);
    assert.equal(git("rev-parse", "sample/6"), base);

    await trigger.click();
    await option("sample/6").click();
    await page
        .locator('.workspace-picker-input[title="sample/6"][aria-disabled="false"]')
        .waitFor();
    // Opening a branch keeps the list open. Reopen it to check its initial position.
    await popup.waitFor();
    await trigger.press("Escape");
    await trigger.click();
    assert.equal(await popup.getByRole("option").first().textContent(), "main");
    assert.equal(await popup.locator(".language-options").evaluate((list) => list.scrollTop), 0);
    await footer.getByRole("button", { name: "Branch settings" }).click();
    assert.equal(await autoPull.isChecked(), true);
    assert.equal(await dialog.getByLabel("Auto commit").isChecked(), false);
    await dialog.getByLabel("Auto commit").check();
    await dialog.getByRole("button", { name: "Save" }).click();
    const editor = page.locator("#cm .cm-content").first();
    await editor.getByText("New text.").waitFor();
    assert.equal(git("rev-parse", "sample/6"), incoming);
    await editor.click();
    await editor.press("Control+End");
    const background = (line) => getComputedStyle(line).backgroundColor;
    const cursorColor = await editor.locator(".cm-activeLine").evaluate(background);
    await editor.press("Enter");
    await page.keyboard.insertText("Local note.");
    assert.equal(await editor.locator(".cm-activeLine").evaluate(background), cursorColor);
    assert.equal(
        await page
            .locator("#cm .cm-lineNumbers .cm-git-added")
            .last()
            .evaluate((line) => getComputedStyle(line).boxShadow),
        "none",
    );
    await editor.press("Control+s");
    const deadline = Date.now() + 10_000;
    while (git("rev-parse", "sample/6") === incoming && Date.now() < deadline)
        await page.waitForTimeout(100);
    assert.match(git("show", "sample/6:guide.md"), /Local note\./);
    assert.equal(git("rev-parse", "origin/sample/6"), incoming);
}

const gitIconMotion = (node) => ({
    icon: getComputedStyle(node).animationName,
    svg: getComputedStyle(node.querySelector("svg")).animationName,
    path: getComputedStyle(node.querySelector("path")).animationName,
    ring: getComputedStyle(node, "::after").animationName,
});
const spinningRing = { icon: "none", svg: "none", path: "none", ring: "merge-spin" };
const stillIcon = { ...spinningRing, ring: "none" };

export async function testHeaderCommit(page, root, start) {
    const repo = join(root, "header-commit");
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repo, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    const guide = join(repo, "guide.md");
    writeFileSync(guide, "Original text.\n");
    git("add", ".");
    git("commit", "-m", "Initial");
    const remote = join(root, "header-commit.git");
    git("init", "--bare", "--initial-branch=main", remote);
    git("remote", "add", "origin", remote);
    git("push", "-u", "origin", "main");
    writeFileSync(guide, "Staged text.\n");
    git("add", "guide.md");
    writeFileSync(join(repo, "notes.md"), "New notes.\n");

    await page.goto(await start("editor", "node", repo));
    const url = page.url();
    const source = page.locator("#cm .cm-content").first();
    await source.getByText("Staged text.").waitFor();
    const gutter = page.locator("#cm .cm-lineNumbers").first();
    const marks = gutter.locator(".cm-gutterElement[class*='cm-git-']");
    const modified = gutter.locator(".cm-git-modified").first();
    await modified.waitFor();
    const commit = page.locator(".workspace-commit");
    await commit.waitFor();
    const changedLine = source.locator(".cm-line.cm-git-modified").first();
    const background = (line) => getComputedStyle(line).backgroundColor;
    const tint = await changedLine.evaluate(background);
    assert.notEqual(tint, "rgba(0, 0, 0, 0)");
    const shadow = (line) => getComputedStyle(line).boxShadow;
    assert.match(await modified.evaluate(shadow), /inset/);
    const gitDiff = page.locator("#opt-git-diff");
    const picker = page.locator(".workspace-picker-input");
    const autoCommit = page.getByRole("checkbox", { name: "main · Auto commit", exact: true });
    await picker.click();
    await autoCommit.check();
    assert.equal(await modified.evaluate(shadow), "none");
    assert.equal(await changedLine.evaluate(background), await modified.evaluate(background));
    await autoCommit.uncheck();
    await picker.press("Escape");
    assert.match(await modified.evaluate(shadow), /inset/);
    assert.equal(await changedLine.evaluate(background), tint);
    const toggle = (input) => input.click();
    await gitDiff.evaluate(toggle);
    await picker.click();
    await autoCommit.check();
    await autoCommit.uncheck();
    await picker.press("Escape");
    assert.equal(await gitDiff.isChecked(), false);
    assert.equal(await modified.evaluate(shadow), "none");
    assert.equal(await changedLine.evaluate(background), await modified.evaluate(background));
    await gitDiff.evaluate(toggle);
    assert.match(await modified.evaluate(shadow), /inset/);
    assert.equal(await changedLine.evaluate(background), tint);
    const push = page.locator(".workspace-push");
    const color = async (node) => {
        await Promise.all(node.getAnimations().map((animation) => animation.finished));
        return getComputedStyle(node).color;
    };
    const pushAppearance = async () => ({
        title: await push.getAttribute("title"),
        text: await push.textContent(),
        color: await push.evaluate(color),
    });
    const initialPush = await pushAppearance();
    assert.equal(initialPush.title, "Push");
    assert.equal(await picker.evaluate(color), initialPush.color);
    assert.notEqual(await commit.evaluate(color), initialPush.color);
    const dialog = page.getByRole("dialog", { name: "Commit message" });
    const message = dialog.getByRole("textbox", { name: "Commit message" });
    const submit = dialog.getByRole("button", { name: "Commit", exact: true });
    const staged = dialog.getByText("main · Staged changes only (1)", { exact: true });

    // Hold the save until the user has already typed into the dialog.
    await page.evaluate(() => {
        const connection = window.__doocConnections.items.get(window.__doocConnections.active);
        const fetch = connection.fetch;
        const save = Promise.withResolvers();
        window.resumeHeaderSave = save.resolve;
        connection.fetch = async (input, init) => {
            if (new URL(input, location.href).pathname.endsWith("/api/save")) {
                connection.fetch = fetch;
                await save.promise;
            }
            return fetch(input, init);
        };
    });
    await source.fill("Later text.");
    await commit.click();
    await message.waitFor();
    assert.equal(page.url(), url);
    assert.ok(await submit.isDisabled());
    assert.ok(await message.evaluate((field) => field === document.activeElement));
    await page.keyboard.insertText("Draft during save");
    await message.press("Enter");
    assert.ok(await dialog.isVisible());
    assert.equal(readFileSync(guide, "utf8"), "Staged text.\n");
    await page.evaluate(() => window.resumeHeaderSave());
    await staged.waitFor();
    assert.ok(await submit.isEnabled());
    assert.equal(await message.inputValue(), "Draft during save");
    assert.equal(await message.getAttribute("placeholder"), "Update guide.md");
    await message.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(git("log", "-1", "--format=%s"), "Initial");
    assert.equal(git("show", ":guide.md"), "Staged text.");
    assert.match(readFileSync(guide, "utf8"), /Later text/);

    await commit.click();
    await staged.waitFor();
    assert.equal(await message.inputValue(), "Update guide.md");
    await page.keyboard.insertText("Publish staged text");
    await message.press("Enter");
    await page.locator('#status[data-i18n="Commit created"]').waitFor();
    assert.equal(git("log", "-1", "--format=%s"), "Publish staged text");
    assert.equal(git("show", "HEAD:guide.md"), "Staged text.");
    assert.equal(git("ls-files", "notes.md"), "");
    await marks.first().waitFor();
    await changedLine.waitFor();
    await page.locator('.workspace-push[data-pending="true"]:enabled').waitFor();
    for (const colorScheme of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme });
        const colors = await Promise.all(
            [picker, commit, push].map((node) => node.evaluate(color)),
        );
        assert.equal(
            new Set(colors).size,
            3,
            `Distinct Commit and Push colors in ${colorScheme} mode`,
        );
    }
    const pendingPush = await pushAppearance();
    assert.notEqual(pendingPush.color, initialPush.color);
    assert.deepEqual({ ...pendingPush, color: initialPush.color }, initialPush);

    // Pause the real local commands after Git has captured the commit or push target.
    const hooks = join(repo, ".git/hooks");
    mkdirSync(hooks, { recursive: true });
    git("config", "core.hooksPath", hooks);
    const pause = async (name, button, startAction, during) => {
        writeFileSync(
            join(hooks, name),
            `#!/bin/sh
touch .git/${name}.started
attempts=0
while [ ! -f .git/${name}.done ]; do
    attempts=$((attempts+1))
    [ "$attempts" -lt 300 ] || exit 1
    sleep 0.05
done
`,
            { mode: 0o755 },
        );
        try {
            await startAction();
            const deadline = Date.now() + 8000;
            while (!existsSync(join(repo, ".git", `${name}.started`))) {
                assert.ok(Date.now() < deadline, `${name} did not start`);
                await new Promise((resolve) => setTimeout(resolve, 40));
            }
            assert.equal(await button.getAttribute("aria-busy"), "true");
            assert.ok(await button.isDisabled());
            assert.notEqual(await button.evaluate((node) => getComputedStyle(node).cursor), "wait");
            const icon = button.locator(".git-icon");
            assert.ok(await icon.isVisible());
            assert.deepEqual(await icon.evaluate(gitIconMotion), spinningRing);
            await page.emulateMedia({ reducedMotion: "reduce" });
            assert.deepEqual(await icon.evaluate(gitIconMotion), stillIcon);
            await page.emulateMedia({ reducedMotion: "no-preference" });
            const picker = page.locator(".workspace-picker-input");
            assert.equal(await picker.getAttribute("aria-disabled"), "false");
            await picker.click();
            await page.locator(".workspace-picker:popover-open").waitFor();
            await picker.press("Escape");
            await during?.();
        } finally {
            writeFileSync(join(repo, ".git", `${name}.done`), "");
        }
    };

    await commit.click();
    await dialog.getByText("main · All changes (2)", { exact: true }).waitFor();
    const suggestion = await message.inputValue();
    assert.equal(suggestion, "Update guide.md and 1 more");
    await message.fill("");
    await pause("pre-commit", commit, () => submit.click());
    await page.locator('.workspace-commit[data-pending="false"]:enabled').waitFor();
    assert.deepEqual(await commit.locator(".git-icon").evaluate(gitIconMotion), stillIcon);
    await marks.first().waitFor({ state: "detached" });
    await changedLine.waitFor({ state: "detached" });
    assert.equal(await commit.evaluate(color), initialPush.color);
    assert.deepEqual(await pushAppearance(), pendingPush);
    assert.equal(
        await source.locator(".cm-activeLine").evaluate(background),
        await gutter.locator(".cm-activeLineGutter").evaluate(background),
    );
    assert.equal(git("log", "-1", "--format=%s"), suggestion);
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("show", "HEAD:notes.md"), "New notes.");
    assert.match(git("show", "HEAD:guide.md"), /Later text/);
    assert.equal(page.url(), url);
    await source.getByText("Later text.").waitFor();
    await commit.click();
    await page.locator('#status[data-i18n="No changes to commit"]').waitFor();
    assert.equal(await dialog.count(), 0);

    await page.locator(".workspace-push:enabled").waitFor();
    await page.locator("#opt-git-labels").evaluate(toggle);
    assert.ok(await push.locator(".git-label").isVisible());
    assert.equal(await push.locator(".git-label").evaluate(color), pendingPush.color);
    await pause(
        "pre-push",
        push,
        () => push.click(),
        async () => {
            assert.equal(await push.locator(".git-label").isVisible(), false);
            await source.fill("Edited during push.");
            await source.press("Control+s");
            await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
            assert.match(readFileSync(guide, "utf8"), /Edited during push/);
            await marks.first().waitFor();
        },
    );
    await page
        .locator('.workspace-push[data-pending="false"][aria-busy="false"]:enabled')
        .waitFor();
    assert.ok(await push.locator(".git-label").isVisible());
    assert.deepEqual(await pushAppearance(), initialPush);
    await page.locator('.workspace-commit[data-pending="true"]:enabled').waitFor();
    assert.notEqual(await commit.locator(".git-label").evaluate(color), initialPush.color);
    assert.equal(git("rev-parse", "origin/main"), git("rev-parse", "HEAD"));
    assert.match(git("show", "HEAD:guide.md"), /Later text/);
    await marks.first().waitFor();
}

export async function testHeaderPullRequests(page, root, start) {
    const repo = join(root, "header-requests");
    const remote = join(root, "header-requests.git");
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repo, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    writeFileSync(join(repo, "guide.md"), "# Guide\n");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    git("branch", "topic");
    git("init", "--bare", "--initial-branch=main", remote);
    git("remote", "add", "origin", remote);
    git("push", "origin", "main");

    const prs = [];
    const publish = Promise.withResolvers();
    globalThis.__doocHeaderOrigin = {
        name: "Test origin",
        capabilities: ["fetch", "push", "createPr"],
        read: async () => ({ url: "", defaultBranch: "main", pullRequests: prs }),
        async execute(context, input) {
            const run = (...args) =>
                execFileSync("git", ["-C", context.root, ...args], { stdio: "pipe" });
            if (input.action === "fetch") run("fetch", "origin");
            else if (input.action === "push")
                run("push", "origin", `${context.head}:refs/heads/${context.branch}`);
            else if (input.action === "createPr") {
                await publish.promise;
                prs.push({
                    number: 3,
                    title: input.title,
                    body: input.body,
                    url: "https://example.invalid/pulls/3",
                    head: context.branch,
                    headCommit: context.head,
                    base: input.base,
                    draft: input.draft,
                    status: "Open",
                    state: "open",
                });
            } else throw new Error("Unexpected provider operation");
        },
    };
    const plugin = join(root, "header-requests-origin.mjs");
    writeFileSync(
        plugin,
        "export default {plugins: [], gitOrigin: globalThis.__doocHeaderOrigin};\n",
    );
    try {
        await page.goto(await start("editor", "node", repo, ["--reader-plugins", plugin]));
        const trigger = page.locator(".workspace-picker-input");
        const popup = page.locator(".workspace-picker:popover-open");
        const option = (name) => popup.getByRole("option", { name, exact: true });
        const opened = (branch) =>
            page
                .locator(`.workspace-picker-input[title="${branch}"][aria-disabled="false"]`)
                .waitFor();
        const targets = page.locator("#editor-header-workspace select option[data-request-target]");
        await trigger.click();
        await option("topic").click();
        await opened("topic");
        // The list stays open across a branch switch.
        await popup.waitFor();
        await trigger.press("Escape");
        const checkout = git("worktree", "list", "--porcelain")
            .split("\n\n")
            .find((block) => block.includes("branch refs/heads/topic"))
            .split("\n")[0]
            .slice("worktree ".length);
        writeFileSync(join(checkout, "guide.md"), "# Guide\n\nRequested text.\n");
        writeFileSync(join(checkout, "extra.md"), "Extra file.\n");

        // One press: commit without a message, push, and open the request into the row.
        await targets.first().waitFor({ state: "attached" });
        await trigger.click();
        await trigger.press("Home");
        const request = popup.getByRole("button", { name: "PR", exact: true });
        assert.equal(await request.getAttribute("title"), "Open a pull request into main");
        const buttonColor = (button) => getComputedStyle(button).color;
        assert.equal(
            await request.evaluate(buttonColor),
            await popup.locator(".workspace-merge").evaluate(buttonColor),
        );
        const outgoing = page.locator("#editor-header-workspace .workspace-open-request");
        const icon = outgoing.locator(".git-icon");
        const arrow = await icon.locator("svg path").getAttribute("d");
        assert.deepEqual(await icon.evaluate(gitIconMotion), stillIcon);
        await request.click();
        await page.locator('.workspace-open-request[aria-busy="true"]').waitFor();
        assert.ok(await outgoing.isDisabled());
        assert.deepEqual(await icon.evaluate(gitIconMotion), spinningRing);
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.deepEqual(await icon.evaluate(gitIconMotion), stillIcon);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        publish.resolve();
        await page.getByText("Pull request opened: topic → main", { exact: true }).waitFor();
        assert.deepEqual(await icon.evaluate(gitIconMotion), stillIcon);
        assert.equal(await outgoing.getAttribute("aria-busy"), "false");
        const head = git("rev-parse", "topic");
        assert.equal(git("log", "-1", "--format=%s", "topic"), "Update guide.md and 1 more");
        assert.equal(git("-C", checkout, "status", "--porcelain"), "");
        assert.equal(git("--git-dir", remote, "rev-parse", "topic"), head);
        assert.deepEqual(
            prs.map(({ title, head, base, headCommit }) => ({ title, head, base, headCommit })),
            [{ title: "topic", head: "topic", base: "main", headCommit: head }],
        );

        // A long branch name widens the selector instead of being shortened.
        const long = "docs/release-notes-for-the-spring-edition";
        git("branch", long);
        await trigger.click();
        await option(long).click();
        await opened(long);
        await trigger.press("Escape");
        assert.equal(await trigger.inputValue(), long);
        await trigger.click();
        await option("topic").click();
        await opened("topic");
        await trigger.press("Escape");

        // The button beside the branch name repeats the request for the default branch.
        // It lists the branches to request into, the default branch first, and shows the
        // request that the open branch already has.
        assert.equal(await outgoing.getAttribute("title"), "Pull request from topic");
        assert.equal(
            await outgoing.evaluate(buttonColor),
            await page.locator("#editor-open-workspace").evaluate(buttonColor),
        );
        await outgoing.click();
        const targetMenu = page.getByRole("menu", { name: "Pull request from topic" });
        const targetRows = targetMenu.getByRole("menuitem");
        assert.match(await targetRows.first().innerText(), /#3\s*→ main\s*topic/);
        assert.equal(
            await targetRows.first().getAttribute("title"),
            "Update pull request #3 into main",
        );
        assert.equal(
            await targetMenu.locator(`[title="Open a pull request into ${long}"]`).count(),
            1,
        );
        await targetRows.first().click();
        // With several commits to request, a second list chooses where the request ends.
        // Its first row is the latest state.
        if (Number(git("rev-list", "--count", "main..topic")) > 1) {
            const commitMenu = page.getByRole("menu", { name: "Commit to request into main" });
            assert.match(await commitMenu.getByRole("menuitem").first().innerText(), /^Latest/);
            await commitMenu.getByRole("menuitem").first().click();
        }
        await page.getByText("Pull request #3 updated: topic → main", { exact: true }).waitFor();
        assert.equal(prs.length, 1);

        // The target branch lists the request in the pulldown and beside its name.
        const badge = page.locator('#editor-header-workspace select option[data-requests="1"]');
        await badge.waitFor({ state: "attached" });
        await trigger.click();
        // The count has its own last column, on the row of the target branch.
        assert.equal(
            await popup.locator(".workspace-branch-header").innerText(),
            "Branch\nAuto commit\nAuto push\nPR",
        );
        assert.deepEqual(
            (
                await popup.locator(".workspace-branch-row > .branch-requests").allInnerTexts()
            ).filter(Boolean),
            ["+1"],
        );
        // The count lists those requests in a menu of its own, behind which the list stays open.
        await popup.locator("button.branch-requests").click();
        const menu = page.getByRole("menu", { name: "Pull requests into main" });
        assert.deepEqual(await menu.getByRole("menuitem").allInnerTexts(), ["#3\ntopic\ntopic"]);
        await page.keyboard.press("Escape");
        await menu.waitFor({ state: "detached" });
        await popup.waitFor();
        // Switching branches on the same page replaces only what differs.
        await page.evaluate(() => {
            window.__heading = document.querySelector("main article h1");
        });
        await page.getByText("Requested text.", { exact: true }).first().waitFor();
        await option("main").click();
        await opened("main");
        await page
            .locator("main article")
            .getByText("Requested text.")
            .waitFor({ state: "detached" });
        assert.equal(await page.evaluate(() => window.__heading.isConnected), true);
        assert.equal(await outgoing.isVisible(), false);
        await popup.waitFor();
        await trigger.press("Escape");
        const chip = page.locator(".workspace-requests");
        await chip.waitFor();
        assert.equal(await chip.innerText(), "+1");
        await page.evaluate(() => {
            const { items, active } = window.__doocConnections;
            items.get(active).openReview = () => {
                throw new Error("The host PR viewer must stay hidden");
            };
        });
        await chip.click();
        await menu.getByRole("menuitem", { name: /#3/ }).click();
        const comparison = page.locator(".merge-comparison");
        assert.equal(await comparison.locator(".merge-request").innerText(), "#3");
        assert.equal(
            await comparison.getByRole("combobox", { name: "Incoming branch" }).inputValue(),
            "topic",
        );

        // Skip one file, accept the rest, and let dooc merge, commit and push.
        const headerMerge = comparison.getByRole("button", { name: "Merge pull request" });
        await headerMerge.locator(".git-icon svg").waitFor();
        assert.equal(await headerMerge.locator("svg path").getAttribute("d"), arrow);
        const panel = page.locator(".branch-conflicts");
        const choice = (name, path) =>
            panel.getByRole("button", { name: `${name} this change · ${path}`, exact: true });
        // The branch shortcuts make way for the review.
        assert.equal(
            await page
                .locator("#editor-header-workspace .workspace-select > .pbtn:visible")
                .count(),
            0,
        );
        // Nothing is decided in advance. Each choice, at the top left, continues with the next
        // open one, and the merge takes their place once every file is decided.
        const bar = panel.locator(".merge-decision");
        assert.equal(await choice("Take", "extra.md").getAttribute("aria-pressed"), "false");
        assert.equal(await choice("Skip", "extra.md").getAttribute("aria-pressed"), "false");
        assert.equal(await bar.getByRole("button", { name: "Merge pull request" }).count(), 0);
        const first = await bar.locator("button").first().boundingBox();
        await choice("Skip", "extra.md").click();
        assert.equal(await choice("Take", "guide.md").getAttribute("aria-pressed"), "false");
        // The arrow beside the choices takes the decision of the change on display back.
        const revert = (path) => bar.getByRole("button", { name: `Undo · ${path}` });
        assert.equal(await revert("guide.md").isDisabled(), true);
        await page.getByRole("button", { name: "Previous change" }).click();
        assert.equal(await choice("Skip", "extra.md").getAttribute("aria-pressed"), "true");
        await revert("extra.md").click();
        assert.equal(await choice("Skip", "extra.md").getAttribute("aria-pressed"), "false");
        assert.equal(await revert("extra.md").isDisabled(), true);
        assert.equal(await comparison.getByRole("button", { name: "Undo" }).count(), 0);
        await choice("Skip", "extra.md").click();
        await choice("Take", "guide.md").click();
        // The last decision opens the overview: every change with what was decided for it.
        const overview = panel.locator(".merge-overview");
        assert.deepEqual(await overview.locator("li").allInnerTexts(), [
            "Skip\nextra.md",
            "Take\nguide.md",
        ]);
        const commitList = overview.locator(".merge-history");
        const commitRow = commitList.locator(".merge-commit > summary").first();
        assert.equal(await commitRow.locator("code").innerText(), head.slice(0, 7));
        await commitRow.click();
        await commitList.locator(".git-line.add").first().waitFor();
        assert.match(await commitList.innerText(), /Extra file/);
        assert.equal(await overview.evaluate((node) => node.scrollWidth <= node.clientWidth), true);
        assert.equal(git("rev-parse", "HEAD"), base);
        await commitRow.click();
        // The button at the right of a row takes its decision back without leaving the overview.
        await overview.getByRole("button", { name: "Undo · guide.md" }).click();
        assert.deepEqual(await overview.locator("li").allInnerTexts(), [
            "Skip\nextra.md",
            "Undecided\nguide.md",
        ]);
        assert.equal(await overview.getByRole("button", { name: "Undo · guide.md" }).count(), 0);
        // The merge stays on the overview but waits for the open change, and the overview
        // does not offer itself.
        assert.equal(
            await bar.getByRole("button", { name: "Merge pull request" }).isDisabled(),
            true,
        );
        assert.equal(
            await bar.getByRole("button", { name: "Merge pull request" }).getAttribute("title"),
            "Merge pull request · Resolved · Undecided · 1",
        );
        assert.equal(await bar.getByRole("button", { name: "Overview" }).isVisible(), false);
        await overview.getByRole("button", { name: "Undecided · guide.md" }).click();
        await choice("Take", "guide.md").click();
        // A row returns to its change, and deciding again comes back to the overview.
        await overview.getByRole("button", { name: "Take · guide.md" }).click();
        assert.equal(await choice("Take", "guide.md").getAttribute("aria-pressed"), "true");
        assert.equal(await overview.isVisible(), false);
        await choice("Skip", "guide.md").click();
        assert.deepEqual(await overview.locator("li").allInnerTexts(), [
            "Skip\nextra.md",
            "Skip\nguide.md",
        ]);
        await overview.getByRole("button", { name: "Skip · guide.md" }).click();
        await choice("Take", "guide.md").click();
        await overview.waitFor();
        // Pressing the chosen button again keeps the choice and moves on; on the last change it
        // ends on the overview. The button at the right end of the bar opens the overview too.
        await overview.getByRole("button", { name: "Skip · extra.md" }).click();
        assert.equal(await bar.getByRole("button", { name: "Merge pull request" }).count(), 0);
        await choice("Skip", "extra.md").click();
        assert.equal(await choice("Take", "guide.md").getAttribute("aria-pressed"), "true");
        const openOverview = bar.getByRole("button", { name: "Overview" });
        const barBox = await bar.boundingBox();
        const openBox = await openOverview.boundingBox();
        assert(barBox.x + barBox.width - (openBox.x + openBox.width) < 12);
        await openOverview.click();
        await overview.waitFor();
        await overview.getByRole("button", { name: "Take · guide.md" }).click();
        await choice("Take", "guide.md").click();
        await overview.waitFor();
        assert.deepEqual(await overview.locator("li").allInnerTexts(), [
            "Skip\nextra.md",
            "Take\nguide.md",
        ]);
        const merge = bar.getByRole("button", { name: "Merge pull request" });
        assert.deepEqual(await merge.boundingBox().then(({ x, y }) => [x, y]), [first.x, first.y]);
        await merge.click();
        const dialog = page.getByRole("dialog", { name: "Merge pull request" });
        const confirmation = dialog.locator("dooc-pull-request-merge");
        assert.equal(await confirmation.getByLabel("Merge method").inputValue(), "merge");
        assert.match(await confirmation.innerText(), /Skipped files \(1\)/);
        assert.equal(git("rev-parse", "HEAD"), base);
        await dialog.getByRole("button", { name: "Merge pull request" }).click();
        await comparison.waitFor({ state: "detached" });
        assert.equal(
            git("log", "-1", "--format=%P %s"),
            `${base} ${head} Merge pull request #3 from topic`,
        );
        assert.match(git("show", "HEAD:guide.md"), /Requested text/);
        assert.equal(git("ls-tree", "HEAD", "extra.md"), "");
        assert.equal(git("status", "--porcelain"), "");
        assert.equal(git("--git-dir", remote, "rev-parse", "main"), git("rev-parse", "HEAD"));
    } finally {
        publish.resolve();
        delete globalThis.__doocHeaderOrigin;
    }
}

export async function testMergeElement(page) {
    const bundle = await build({
        entryPoints: ["@dooc-dev/dooc/pull-request-merge"],
        bundle: true,
        write: false,
        format: "iife",
        globalName: "doocMerge",
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const results = await page.evaluate(async () => {
        doocMerge.definePullRequestMerge();
        const form = document.createElement("dooc-pull-request-merge");
        const calls = [];
        const provider = {
            methods: ["merge"],
            async merge(input) {
                calls.push(input.pullRequest.headCommit);
            },
        };
        const pullRequest = { number: 4, head: "topic", base: "main", headCommit: "reviewed" };
        form.options = { provider, pullRequest };
        const submit = () => document.querySelector("dialog button:last-child").click();
        const pending = form.confirm();
        const duplicate = await form.confirm();
        form.options = { provider, pullRequest };
        submit();
        const replaced = await pending;
        const confirmed = form.confirm();
        pullRequest.headCommit = "newer";
        submit();
        const merged = await confirmed;
        provider.methods = [];
        const disabled = await form.confirm();
        return { duplicate, replaced, merged, disabled, calls };
    });
    assert.deepEqual(results, {
        duplicate: false,
        replaced: false,
        merged: true,
        disabled: false,
        calls: ["reviewed"],
    });
    assert.equal(await page.locator("dialog").count(), 0);
}

function mergeWorkspace(root, name) {
    const repo = join(root, name);
    mkdirSync(repo);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
    git("init", "-b", "main");
    git("config", "user.name", "Editor");
    git("config", "user.email", "editor@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repo, "dooc.yaml"), "document: {title: Guide, url: guide.md}\n");
    writeFileSync(join(repo, "guide.md"), "# Guide\n");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    const pr = {
        number: 19,
        title: "Proposed changes",
        body: "",
        head: "topic",
        headCommit: "b".repeat(40),
        base: "main",
        baseCommit: base,
        state: "open",
        status: "Open",
        draft: false,
        url: "",
    };
    return { repo, git, base, pr };
}

export async function testMergeRefresh(page, root, start, mode) {
    const { repo, git, pr } = mergeWorkspace(root, `merge-refresh-${mode}`);
    const remote = join(root, `merge-refresh-${mode}.git`);
    git("init", "--bare", "-b", "main", remote);
    git("remote", "add", "origin", remote);
    git("push", "-u", "origin", "main");
    git("switch", "-c", pr.head);
    writeFileSync(join(repo, "guide.md"), "# Guide\n\nMerged text.\n");
    writeFileSync(join(repo, "new.md"), "New chapter.\n");
    writeFileSync(
        join(repo, "dooc.yaml"),
        "document: {title: Guide, url: guide.md, children: [{document: {title: New chapter, url: new.md}}]}\n",
    );
    git("add", ".");
    git("commit", "-m", "Add chapter");
    pr.headCommit = git("rev-parse", "HEAD");
    git("switch", "main");
    const calls = [];
    globalThis.__doocRefreshOrigin = {
        name: "Origin",
        capabilities: ["pull", "mergePr"],
        read: async () => ({
            url: "",
            defaultBranch: "main",
            pullRequests: calls.includes("mergePr") ? [] : [pr],
            mergeMethods: ["merge"],
        }),
        async execute(context, input) {
            assert.equal(context.branch, pr.base);
            calls.push(input.action);
            if (input.action === "mergePr") git("push", "origin", "topic:main");
            else if (input.action === "pull") {
                if (mode === "offline") throw new Error("Offline");
                git("merge", "--ff-only", "origin/main");
            } else throw new Error("Unexpected operation");
        },
    };
    const plugin = join(root, `refresh-${mode}.mjs`);
    writeFileSync(
        plugin,
        "export default {plugins: [], gitOrigin: globalThis.__doocRefreshOrigin};\n",
    );
    try {
        await page.goto(await start("editor", "node", repo, ["--reader-plugins", plugin]));
        const chip = page.locator(".workspace-requests");
        await chip.waitFor();
        await page.evaluate((hosted) => {
            // Snapshot checkouts do not send a list of changed paths.
            window.__docsHmr.onContent = () => {};
            window.originalDocument = document;
            if (!hosted) return;
            const { items, active } = window.__doocConnections;
            const connection = items.get(active);
            const { client } = connection;
            connection.pullRequestMerge = {
                methods: ["merge"],
                async merge({ pullRequest, method }) {
                    const { version } = await client.request("git", { action: "branches" });
                    await client.request("git", {
                        action: "mergePr",
                        number: pullRequest.number,
                        revision: JSON.stringify(pullRequest),
                        method,
                        version,
                    });
                },
            };
        }, mode === "hosted");
        const button = { name: "Merge pull request", exact: true };
        if (mode === "console") {
            await page.locator("#nav-git a").click();
            const host = page.locator("#git-manager");
            await host.locator('[data-git-view="pull-requests"]').click();
            await host.locator(".git-pr-open").click();
            await host.getByRole("button", button).click();
        } else {
            await chip.click();
            await page.getByRole("menuitem", { name: /#19/ }).click();
            await page.locator(".merge-comparison").getByRole("button", button).click();
        }
        const confirmMerge = async () => {
            await page.getByRole("dialog").getByRole("button", button).click();
            await chip.waitFor({ state: "hidden" });
        };
        if (mode === "offline") {
            await expectGitWarning(async () => {
                await confirmMerge();
                await page
                    .getByText(/Pull request merged.*Offline/)
                    .first()
                    .waitFor();
            });
            assert.equal(git("rev-parse", "HEAD"), pr.baseCommit);
        } else {
            await confirmMerge();
            await page
                .locator("#sidebar")
                .getByText("New chapter", { exact: true })
                .first()
                .waitFor();
            if (mode === "console") await page.locator("#site-title").click();
            await page.locator("#cm .cm-content").getByText("Merged text.").first().waitFor();
            await page.locator("main article").getByText("Merged text.").first().waitFor();
            assert.equal(git("rev-parse", "HEAD"), pr.headCommit);
            // The next edit must save against the pulled source, without a conflict dialog.
            const source = page.locator("#cm .cm-content").first();
            await source.press("Control+End");
            await source.press("Enter");
            await page.keyboard.type("Later edit.");
            await source.press("Control+s");
            await page.locator('#save[data-state="saved"]').waitFor({ state: "attached" });
            assert.match(
                readFileSync(join(repo, "guide.md"), "utf8"),
                /Merged text.\s+Later edit\./,
            );
        }
        assert.deepEqual(calls, ["mergePr", "pull"]);
        assert.equal(await page.evaluate(() => window.originalDocument === document), true);
    } finally {
        delete globalThis.__doocRefreshOrigin;
    }
}

export async function testOriginPullRequests(page, root, start) {
    const { repo, git, base, pr } = mergeWorkspace(root, "origin-merge");
    git("branch", pr.head);
    pr.draft = true;
    pr.url = "https://example.invalid/pulls/19";
    const providerActions = [];
    let filesOffline = false;
    let merged = false;
    globalThis.__doocReviewOrigin = {
        name: "Test origin",
        capabilities: ["pull", "push", "reviewPr", "mergePr"],
        read: async () => ({
            url: "",
            defaultBranch: "main",
            pullRequests: merged ? [] : [pr],
            mergeMethods: ["squash"],
        }),
        async readFiles(_context, target, page) {
            if (filesOffline) throw new Error("Provider is offline");
            assert.equal(target.headCommit, pr.headCommit);
            assert.equal(target.baseCommit, pr.baseCommit);
            if (page === 2) return { files: [{ path: "image.png", additions: 0, deletions: 0 }] };
            return {
                files: [
                    {
                        path: "guide.md",
                        additions: 1,
                        deletions: 1,
                        patch: "@@ -1 +1 @@\n-Old text\n+Proposed text",
                    },
                ],
                nextPage: 2,
            };
        },
        async execute(_context, input) {
            providerActions.push(input);
            if (input.action === "mergePr") merged = true;
        },
    };
    const plugin = join(root, "review-origin.mjs");
    writeFileSync(
        plugin,
        "export default {plugins: [], gitOrigin: globalThis.__doocReviewOrigin};\n",
    );
    try {
        await page.goto(await start("editor", "node", repo, ["--reader-plugins", plugin]));
        const trigger = page.locator(".workspace-picker-input");
        const popup = page.locator(".workspace-picker:popover-open");
        const chip = page.locator(".workspace-requests");
        await chip.waitFor();
        const menu = page.getByRole("menu", { name: "Pull requests into main" });
        const comparison = page.locator(".merge-comparison");
        const headerMerge = comparison.getByRole("button", { name: "Merge pull request" });
        const panel = page.locator(".branch-conflicts");
        const choice = (name, path) =>
            panel.getByRole("button", { name: `${name} this change · ${path}`, exact: true });
        const bar = panel.locator(".merge-decision");
        const overview = panel.locator(".merge-overview");
        const openOverview = bar.getByRole("button", { name: "Overview" });
        const merge = bar.getByRole("button", { name: "Merge pull request" });
        const dialog = page.getByRole("dialog", { name: "Merge pull request" });
        const confirmation = dialog.locator("dooc-pull-request-merge");

        // The origin merge API takes precedence even with a local clone.
        const url = page.url();
        const source = page.locator("#cm .cm-content").first();
        await page.locator("#opt-autosave").evaluate((input) => {
            input.checked = false;
            input.dispatchEvent(new Event("change"));
        });
        await source.fill("Unsaved source draft");
        await chip.click();
        await menu.getByRole("menuitem", { name: /#19/ }).click();
        const patch = panel.locator(".merge-file-patch");
        await patch.getByText("Proposed text", { exact: true }).waitFor();
        assert.equal(await headerMerge.isDisabled(), true);
        await comparison.getByRole("button", { name: "Remove comparison" }).click();

        // A snapshot origin provides the same patches and merge workflow.
        await page.evaluate(() => {
            const { items, active } = window.__doocConnections;
            const { client } = items.get(active);
            const request = client.request;
            client.request = async (op, input, signal) => {
                if (
                    op === "git" &&
                    [
                        "checkConflicts",
                        "resolveConflicts",
                        "mergeHistory",
                        "commit",
                        "push",
                    ].includes(input.action)
                )
                    throw new Error("Local merge unavailable");
                const result = await request(op, input, signal);
                if (op === "git" && ["branches", "read"].includes(input.action))
                    result.localCapabilities = [];
                return result;
            };
            document.dispatchEvent(
                new CustomEvent("dooc:branch-status", {
                    detail: { workspace: active, action: "reviews" },
                }),
            );
        });
        await page.locator("#editor-header-workspace option[data-merge-target]").first().waitFor({
            state: "detached",
        });
        await trigger.click();
        await popup.locator("button.branch-requests").click();
        await menu.getByRole("menuitem", { name: /#19/ }).click();
        await patch.getByText("Proposed text", { exact: true }).waitFor();
        assert.equal(page.url(), url);
        assert.equal(await page.locator("#git-manager").count(), 0);
        assert.equal(await comparison.locator(".merge-request").innerText(), "#19");
        assert.equal(await headerMerge.isDisabled(), true);
        assert.equal(await choice("Take", "guide.md").isEnabled(), true);
        assert.equal(await choice("Skip", "guide.md").count(), 0);
        await openOverview.click();
        assert.equal(await merge.isDisabled(), true);
        await comparison.getByRole("button", { name: "Remove comparison" }).click();
        await source.getByText("Unsaved source draft").waitFor();

        pr.draft = false;
        filesOffline = true;
        await chip.click();
        await menu.getByRole("menuitem", { name: /#19/ }).click();
        await overview.getByText("Provider is offline").waitFor();
        filesOffline = false;
        await overview.getByRole("button", { name: "Retry" }).click();
        await overview.getByRole("button", { name: /guide.md/ }).click();
        assert.equal(await headerMerge.isEnabled(), true);
        await choice("Take", "guide.md").click();
        assert.equal(await merge.isDisabled(), true);
        await overview.getByRole("button", { name: "Show more files" }).click();
        await overview.getByRole("button", { name: /image.png/ }).click();
        await patch.getByText("Open the provider review to inspect this file.").waitFor();
        await comparison.getByRole("button", { name: "Previous change" }).click();
        await patch.getByText("Proposed text", { exact: true }).waitFor();
        await openOverview.click();
        await overview.getByText("Write a review").click();
        await overview.getByLabel("Review comment").fill("Reviewed in the editor");
        await overview.getByRole("button", { name: "Submit review" }).click();
        await overview.getByText("Review submitted").waitFor();
        assert.equal(providerActions[0].body, "Reviewed in the editor");
        assert.equal(providerActions[0].headCommit, pr.headCommit);
        await headerMerge.click();
        assert.deepEqual(
            await confirmation.getByLabel("Merge method").locator("option").allTextContents(),
            ["squash"],
        );
        assert.match(await dialog.innerText(), /Merge #19 .* into main using squash/);
        await dialog.getByRole("button", { name: "Cancel" }).click();
        assert.equal(providerActions.length, 1);

        // A concurrent push must invalidate the confirmation without replacing the editor.
        await headerMerge.click();
        await dialog.waitFor();
        pr.headCommit = "a".repeat(40);
        const notice = page.getByRole("dialog", { name: "Notice" });
        await expectGitWarning(async () => {
            await dialog.getByRole("button", { name: "Merge pull request" }).click();
            assert.match(await notice.innerText(), /Pull request changed/);
        });
        await notice.getByRole("button", { name: "OK" }).click();
        assert.equal(providerActions.length, 1);
        await comparison.getByRole("button", { name: "Remove comparison" }).click();
        await chip.click();
        await menu.getByRole("menuitem", { name: /#19/ }).click();
        await choice("Take", "guide.md").click();
        await overview.getByRole("button", { name: "Show more files" }).click();
        await overview.getByRole("button", { name: "Undecided · image.png" }).click();
        await choice("Take", "image.png").click();
        assert.equal(
            await overview.getByRole("button", { name: "Undo · guide.md" }).isVisible(),
            true,
        );
        await merge.click();
        assert.match(await dialog.innerText(), /aaaaaaa/);
        await dialog.getByRole("button", { name: "Merge pull request" }).click();
        await comparison.waitFor({ state: "detached" });
        await chip.waitFor({ state: "hidden" });
        await source.getByText("Unsaved source draft").waitFor();
        assert.match(await page.locator("#status").innerText(), /Pull request merged.*Use Pull/);
        assert.equal(page.url(), url);
        assert.deepEqual(
            providerActions.map(({ action }) => action),
            ["reviewPr", "mergePr"],
        );
        assert.equal(providerActions[1].method, "squash");
        assert.equal(providerActions[1].previous.headCommit, "a".repeat(40));
        assert.equal(await page.locator("dialog[open]").count(), 0);
        assert.equal(git("rev-parse", "HEAD"), base);
    } finally {
        delete globalThis.__doocReviewOrigin;
    }
}

export async function testInjectedMerge(page, root, start) {
    const { repo, git, base, pr } = mergeWorkspace(root, "injected-merge");
    const originCalls = [];
    globalThis.__doocInjectedOrigin = {
        name: "Origin",
        capabilities: ["push", "mergePr"],
        read: async () => ({
            url: "",
            defaultBranch: "main",
            pullRequests: [pr],
            mergeMethods: ["merge"],
        }),
        execute: async (_, input) => {
            originCalls.push(input.action);
            throw new Error("The injected provider owns the merge");
        },
    };
    const plugin = join(root, "injected-origin.mjs");
    writeFileSync(
        plugin,
        "export default {plugins: [], gitOrigin: globalThis.__doocInjectedOrigin};\n",
    );
    try {
        await page.goto(await start("editor", "node", repo, ["--reader-plugins", plugin]));
        const chip = page.locator(".workspace-requests");
        await chip.waitFor();
        const url = page.url();
        await page.evaluate(() => {
            const { items, active } = window.__doocConnections;
            window.mergeCalls = [];
            window.overviewMounts = 0;
            customElements.define(
                "test-pr-checklist",
                class extends HTMLElement {
                    connectedCallback() {
                        window.overviewMounts++;
                    }
                },
            );
            items.get(active).pullRequestOverview = (context) => {
                window.reviewContext = context;
                const action = document.createElement("button");
                action.textContent = "Host action";
                action.onclick = () => context.setStatus({ blockMerge: "Waiting for the host" });
                context.header.append(action);
                const approve = document.createElement("button");
                approve.textContent = "Host approval";
                approve.onclick = () => context.setStatus({});
                context.changesHeader.append(approve);
                const checklist = document.createElement("test-pr-checklist");
                const root = checklist.attachShadow({ mode: "open" });
                const item = document.createElement("button");
                item.textContent = `Check copy #${context.pullRequest.number}`;
                item.onclick = () => context.setStatus({});
                root.append(item);
                context.setStatus({ blockMerge: "Check the copy first" });
                return checklist;
            };
            items.get(active).pullRequestMerge = {
                methods: ["squash", "queue"],
                allowSkip: true,
                async compare(pr) {
                    return {
                        incoming: pr.headCommit,
                        files: [
                            {
                                path: "guide.md",
                                text: "<<<<<<< main\nOld\n=======\nNew\n>>>>>>> topic\n",
                            },
                        ],
                        diff: {
                            additions: 1,
                            deletions: 0,
                            files: 1,
                            changes: [{ path: "extra.md", kind: "new", start: 0, end: 20 }],
                            patch: "@@ -0,0 +1 @@\n+Extra",
                        },
                    };
                },
                async merge(input) {
                    window.mergeCalls.push(input);
                    if (window.mergeCalls.length === 1) throw new Error("Approval required");
                },
            };
        });
        await chip.click();
        await page.getByRole("menuitem", { name: /#19/ }).click();
        const panel = page.locator(".branch-conflicts");
        const comparison = page.locator(".merge-comparison");
        const action = (name) => panel.getByRole("button", { name, exact: true });
        await action("Use topic").click();
        await action("Skip this change · extra.md").click();
        const headerMerge = comparison.getByRole("button", { name: "Merge pull request" });
        assert.equal(await action("Merge pull request").isDisabled(), true);
        assert.equal(await headerMerge.isDisabled(), true);
        assert.match(
            await action("Merge pull request").getAttribute("title"),
            /Check the copy first/,
        );
        const bar = panel.locator(".merge-decision");
        assert.equal(await bar.locator(".merge-pr-title").textContent(), pr.title);
        assert.equal(await panel.locator(".merge-overview .git-pr-route").count(), 0);
        const copy = bar.locator(".merge-pr-head");
        assert.equal(await copy.innerText(), pr.headCommit.slice(0, 7));
        await page.evaluate(() => {
            Object.defineProperty(navigator, "clipboard", {
                configurable: true,
                value: {
                    writeText: async (value) => {
                        window.copiedHead = value;
                    },
                },
            });
        });
        await copy.click();
        assert.equal(await page.evaluate(() => window.copiedHead), pr.headCommit);
        const hostAction = bar.getByRole("button", { name: "Host action" });
        const slot = bar.locator(".merge-pr-title + .merge-pr-actions");
        assert.equal(await slot.innerText(), "Host action");
        const approval = panel.locator(".git-group-title .git-count + .merge-changes-actions");
        assert.equal(await approval.innerText(), "Host approval");
        assert.equal(
            await approval.evaluate((slot) => slot === window.reviewContext.changesHeader),
            true,
        );
        await hostAction.click();
        assert.equal(
            await hostAction.evaluate((button) => button === document.activeElement),
            true,
        );
        const checklist = panel.locator("test-pr-checklist");
        assert.equal(await checklist.count(), 1);
        assert.deepEqual(await page.evaluate(() => window.reviewContext.pullRequest), pr);
        await page.evaluate(() => window.reviewContext.showFile({ path: "extra.md" }));
        assert.equal(await hostAction.count(), 0);
        await action("Overview").click();
        assert.equal(await hostAction.isVisible(), true);
        assert.equal(await page.evaluate(() => window.overviewMounts), 1);
        assert.equal(
            await approval.evaluate((slot) => slot === window.reviewContext.changesHeader),
            true,
        );
        await approval.getByRole("button", { name: "Host approval" }).click();
        assert.equal(await headerMerge.isEnabled(), true);
        await hostAction.click();
        assert.equal(await headerMerge.isEnabled(), false);
        await checklist.getByRole("button", { name: "Check copy #19" }).click();
        assert.equal(await headerMerge.isDisabled(), false);
        assert.deepEqual(await page.evaluate(() => window.mergeCalls), []);
        await action("Merge pull request").click();
        const dialog = page.getByRole("dialog", { name: "Merge pull request" });
        const method = dialog.locator("dooc-pull-request-merge").getByLabel("Merge method");
        assert.deepEqual(await method.locator("option").allTextContents(), ["squash", "queue"]);
        await method.selectOption("queue");
        const submit = dialog.getByRole("button", { name: "Merge pull request" });
        await submit.click();
        const notice = page.getByRole("dialog", { name: "Notice" });
        assert.match(await notice.innerText(), /Approval required/);
        await notice.getByRole("button", { name: "OK" }).click();
        await panel.getByRole("button", { name: "Skip · extra.md", exact: true }).waitFor();
        await comparison.getByRole("button", { name: "Merge pull request" }).click();
        await method.selectOption("queue");
        await submit.click();
        await comparison.waitFor({ state: "detached" });
        assert.equal(
            await page.evaluate(() => {
                const context = window.reviewContext;
                context.setStatus({ blockMerge: "Stale callback" });
                context.showOverview();
                return (
                    context.signal.aborted &&
                    !context.isCurrent() &&
                    !context.header.isConnected &&
                    !context.changesHeader.isConnected
                );
            }),
            true,
        );
        assert.equal(await checklist.count(), 0);
        const expected = {
            pullRequest: pr,
            method: "queue",
            skip: ["extra.md"],
            resolutions: [{ path: "guide.md", text: "New\n" }],
        };
        assert.deepEqual(await page.evaluate(() => window.mergeCalls), [expected, expected]);
        assert.deepEqual(originCalls, []);
        assert.equal(git("rev-parse", "HEAD"), base);
        assert.equal(git("status", "--porcelain"), "");
        assert.equal(page.url(), url);
    } finally {
        delete globalThis.__doocInjectedOrigin;
    }
}
