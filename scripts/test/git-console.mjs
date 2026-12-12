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
