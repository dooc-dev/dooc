import type { readProviderReview } from "./branch-pull-requests.js";
import type { ReviewLocation } from "./edit-branch-pager.js";
import { button, element, gitIcon } from "./git-controls.js";
import { reviewForm } from "./git-pr-review.js";
import { reviewDraftsFor } from "./git-ui.js";
import { t } from "./i18n.js";

type Review = Awaited<ReturnType<typeof readProviderReview>>;

/** Metadata and review drafts belong to the request, independent of the merge implementation. */
export const requestDetails = (
    workspace: string,
    { pr, origin, version, target }: Review,
    act: (input: Record<string, unknown>, saved: () => void) => Promise<void>,
    customReview = false,
) => {
    const title = element("h3", "merge-pr-title", pr.title);
    title.title = pr.title;
    const head = element("button", "merge-pr-head");
    head.type = "button";
    const short = pr.headCommit.slice(0, 7);
    const reset = () => {
        head.title = `${t("Copy")} · ${t("PR head")} ${pr.headCommit}`;
        head.setAttribute("aria-label", head.title);
        head.replaceChildren(short, gitIcon("Copy"));
    };
    let timer: ReturnType<typeof setTimeout>;
    head.setAttribute("aria-live", "polite");
    head.onclick = async () => {
        try {
            await navigator.clipboard.writeText(pr.headCommit);
            head.textContent = t("Copied");
        } catch {
            head.textContent = t("Copy failed");
        }
        clearTimeout(timer);
        timer = setTimeout(reset, 1500);
    };
    const details = element("div", "git-pr-body");
    const review = element("details", "git-pr-review");
    let submitted = false;
    const render = () => {
        reset();
        details.replaceChildren();
        if (pr.body) details.append(element("p", "git-description", pr.body));
        if (pr.draft)
            details.append(
                element("p", "git-hint", t("Mark this draft ready in the review before merging.")),
            );
        if (customReview || !origin.capabilities.includes("reviewPr")) return;
        const drafts = reviewDraftsFor(workspace, pr.base);
        const form = reviewForm(pr, target, drafts, (input, saved) =>
            act({ ...input, version }, () => {
                saved?.();
                submitted = true;
                render();
            }),
        );
        review.replaceChildren(element("summary", "", t("Write a review")));
        if (submitted) {
            const notice = element("p", "git-hint", t("Review submitted"));
            notice.setAttribute("role", "status");
            review.append(notice);
        }
        review.append(form);
        details.append(review);
    };
    render();
    return { details, render, title, head };
};

/** Supply paged patches to the same decision bar and overview as a full comparison. */
export const reviewPatches = async ({ origin, pr, read }: Review, update: () => void) => {
    const files: Extract<ReviewLocation, { kind: "review" }>[] = [];
    const footer = element("div");
    let next = origin.canReadFiles ? 1 : undefined;
    let limited = !origin.canReadFiles;
    let loading = false;
    let failure = "";
    const load = async () => {
        if (!next || loading) return;
        loading = true;
        render();
        try {
            const page = next;
            const result = await read(page);
            for (const file of result.files) files.push({ ...file, kind: "review", page });
            next = result.nextPage;
            limited = !!result.limited;
            failure = "";
        } catch (error) {
            failure = error instanceof Error ? error.message : String(error);
        } finally {
            loading = false;
        }
    };
    const render = () => {
        if (loading) {
            footer.replaceChildren(element("p", "git-hint", t("Loading diff…")));
            return;
        }
        footer.replaceChildren();
        if (failure) footer.append(element("p", "git-error", t(failure)));
        if (next)
            footer.append(
                button(failure ? "Retry" : "Show more files", async () => {
                    await load();
                    render();
                    update();
                }),
            );
        else if (limited) {
            const hint = pr.url
                ? "Open the provider review for the remaining files."
                : "Preview unavailable";
            footer.append(element("p", "git-hint", t(hint)));
        } else if (!files.length) footer.append(element("p", "git-hint", t("No changed files")));
    };
    await load();
    render();
    return {
        files,
        footer,
        render,
        async find(path: string, signal: AbortSignal) {
            if (files.some((file) => file.path === path)) return true;
            while (!signal.aborted && next && !loading) {
                const page = next;
                await load();
                if (files.some((file) => file.path === path) || (next && next <= page) || failure)
                    break;
            }
            if (signal.aborted) return false;
            render();
            update();
            return files.some((file) => file.path === path);
        },
        get pending() {
            return !!next;
        },
        get more() {
            return !!next || limited;
        },
    };
};
