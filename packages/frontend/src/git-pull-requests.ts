import type { WorkspaceConnection } from "../../workspace/src/connection.js";
import type { GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import { confirmDialog } from "./edit-dialog.js";
import { actionButton, button, disclosure, element, input } from "./git-controls.js";
import {
    type GitReviewDrafts,
    type ReadReviewFiles,
    type ReviewFilePages,
    reviewFiles,
    reviewForm,
} from "./git-pr-review.js";
import { t } from "./i18n.js";

export interface PullRequestView {
    pullRequests: Map<
        number,
        { title: string; body: string; base: string; draft: boolean; revision: string }
    >;
    prFilter: string;
    prBranch?: string;
    reviews: GitReviewDrafts;
    reviewPages: ReviewFilePages;
    opened: Set<string>;
}

const reviewLink = (pr: GitPullRequest, provider: string) => {
    try {
        const url = new URL(pr.url);
        if (url.protocol === "https:" && !url.username && !url.password) {
            const link = element("a", "git-review-link", t("Open in {provider}", { provider }));
            link.href = url.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.setAttribute(
                "aria-label",
                t("Open #{number} in {provider}", { number: pr.number, provider }),
            );
            return link;
        }
    } catch {
        // Providers can return a pull request without a usable review URL.
    }
};

const stateNames = { open: "Open", closed: "Closed", merged: "Merged" };
const reviewNames: Record<string, string> = {
    REVIEW_REQUIRED: "Review required",
    APPROVED: "Approved",
    CHANGES_REQUESTED: "Changes requested",
    REVIEW_UNAVAILABLE: "Review status unavailable",
};

export const fromBranch = (pr: GitPullRequest, branch: string) =>
    !pr.forkHead && pr.head === branch;

export const showPullRequests = (
    panel: HTMLElement,
    tabs: HTMLElement,
    state: GitState,
    view: PullRequestView,
    act: (input: Record<string, unknown>, saved?: () => void) => Promise<void>,
    render: () => void,
    reload: () => void,
    readFiles: ReadReviewFiles,
    connection?: Pick<WorkspaceConnection, "openReview" | "allowDraftPr">,
) => {
    const { origin } = state;
    if (state.originError) {
        panel.append(
            element("p", "git-error", t("Pull requests could not be loaded.")),
            element("p", "git-hint", state.originError),
        );
        return;
    }
    if (state.pullRequestsLoaded === false) {
        const loading = element("p", "git-hint", t("Loading pull requests…"));
        loading.setAttribute("role", "status");
        panel.append(loading);
        return;
    }
    if (
        !origin ||
        (!origin.pullRequests.length &&
            !origin.capabilities.some((action) => action.endsWith("Pr")))
    ) {
        panel.append(element("p", "git-hint", t("This workspace has no pull request provider.")));
        return;
    }
    const formFor = (pr?: GitPullRequest) => {
        const id = pr?.number ?? 0;
        const revision = pr ? JSON.stringify(pr) : "";
        const draft = view.pullRequests.get(id) ?? {
            title: pr?.title ?? "",
            body: pr?.body ?? "",
            base: pr?.base ?? (origin.defaultBranch === state.branch ? "" : origin.defaultBranch),
            draft: false,
            revision,
        };
        const stale = draft.revision !== revision;
        const form = element("form", "git-form");
        const save = actionButton(pr ? "Save" : "Create pull request");
        save.className += " git-primary";
        save.type = "submit";
        const reset = button("Reset edits", async () => {
            if (await confirmDialog(t("Discard these pull request edits?"), t("Reset edits"))) {
                view.pullRequests.delete(id);
                render();
            }
        });
        const validate = () => {
            save.disabled =
                !draft.title.trim() ||
                stale ||
                (pr
                    ? !view.pullRequests.has(id)
                    : !state.head ||
                      !state.branch ||
                      !draft.base.trim() ||
                      draft.base.trim() === state.branch);
            reset.hidden = !view.pullRequests.has(id);
        };
        const edit = () => {
            view.pullRequests.set(id, draft);
            validate();
        };
        if (!pr)
            form.append(
                element(
                    "p",
                    "git-pr-route",
                    t("Source branch: {branch}", { branch: state.branch || t("Detached HEAD") }),
                ),
            );
        form.append(
            input("Title", draft.title, (value) => {
                draft.title = value;
                edit();
            }),
        );
        if (!pr) {
            form.append(
                input("Base branch", draft.base, (value) => {
                    draft.base = value;
                    edit();
                }),
            );
            form.append(
                element(
                    "p",
                    "git-hint",
                    t("Push the source branch and choose a different base branch."),
                ),
            );
        }
        form.append(
            input(
                "Description",
                draft.body,
                (value) => {
                    draft.body = value;
                    edit();
                },
                true,
            ),
        );
        if (!pr && connection?.allowDraftPr !== false) {
            const label = element("label", "git-checkbox");
            const checkbox = element("input");
            checkbox.type = "checkbox";
            checkbox.checked = draft.draft;
            checkbox.dataset.gitFocus = "Draft";
            checkbox.onchange = () => {
                draft.draft = checkbox.checked;
                edit();
            };
            label.append(checkbox, document.createTextNode(t("Draft")));
            form.append(label);
        }
        if (stale)
            form.append(
                element(
                    "p",
                    "git-error",
                    t("This pull request changed. Reset edits to load the latest version."),
                ),
            );
        const actions = element("div", "git-actions");
        actions.append(save, reset);
        form.append(actions);
        validate();
        form.onsubmit = (event) => {
            event.preventDefault();
            if (save.disabled) return;
            void act(
                pr
                    ? {
                          action: "updatePr",
                          number: id,
                          title: draft.title,
                          body: draft.body,
                          revision: draft.revision,
                      }
                    : {
                          action: "createPr",
                          title: draft.title,
                          body: draft.body,
                          base: draft.base.trim(),
                          draft: draft.draft,
                      },
                () => {
                    view.pullRequests.delete(id);
                    view.opened.delete(pr ? `edit-pr:${id}` : "new-pr");
                    if (!pr) view.prFilter = "open";
                },
            );
        };
        return form;
    };
    if (origin.capabilities.includes("createPr") && view.opened.has("new-pr")) {
        const create = element("section", "git-pr-create");
        create.dataset.gitKey = "new-pr";
        const title = element("div", "git-section-head");
        title.append(
            element("h3", "", t("New pull request")),
            button("Close", () => {
                view.opened.delete("new-pr");
                render();
            }),
        );
        create.append(title, formFor());
        if (!state.branch || !state.head)
            create.append(
                element(
                    "p",
                    "git-hint",
                    t("Create a commit on a branch before opening a pull request."),
                ),
            );
        panel.append(create);
    }
    const filter = element("select");
    filter.dataset.gitFocus = "Pull request state";
    filter.setAttribute("aria-label", t("Pull request state"));
    for (const [value, label] of Object.entries({ all: "All states", ...stateNames })) {
        const option = element("option", "", t(label));
        option.value = value;
        filter.append(option);
    }
    filter.value = view.prFilter;
    filter.onchange = () => {
        view.prFilter = filter.value;
        if (state.openPullRequestsOnly && view.prFilter !== "open") {
            state.pullRequestsLoaded = false;
            reload();
        }
        render();
    };
    const filters = element("div", "git-actions git-pr-filters");
    if (view.prBranch) {
        const clear = button("Clear filter", () => {
            view.prBranch = undefined;
            render();
        });
        clear.textContent = `${view.prBranch} ×`;
        clear.title = `${t("Clear filter")} · ${view.prBranch}`;
        clear.setAttribute("aria-label", clear.title);
        filters.append(clear);
    }
    filters.append(filter);
    tabs.append(filters);
    const visible = origin.pullRequests.filter(
        (pr) =>
            (!view.prBranch || fromBranch(pr, view.prBranch)) &&
            (view.prFilter === "all" || (pr.state ?? "open") === view.prFilter),
    );
    if (!visible.length) {
        panel.append(
            element(
                "p",
                "git-hint",
                t(
                    origin.pullRequests.length && !view.prBranch
                        ? "No pull requests match this state."
                        : "No pull requests",
                ),
            ),
        );
        return;
    }
    for (const pr of visible) {
        const key = `pr:${pr.number}`;
        const row = element("div", "git-pr-row");
        row.dataset.gitKey = key;
        const summary = element("button", "git-pr-open");
        summary.type = "button";
        summary.dataset.gitFocus = key;
        const lifecycle = stateNames[pr.state ?? "open"];
        const title = element("span", "git-pr-title", pr.title);
        const status = element(
            "span",
            "git-pr-state",
            pr.draft && lifecycle === "Open" ? t("Draft") : t(lifecycle),
        );
        status.dataset.state = pr.draft && lifecycle === "Open" ? "draft" : (pr.state ?? "open");
        const route = element("span", "git-pr-route", `${pr.forkHead ?? pr.head} → ${pr.base}`);
        const checks = pr.status
            .split(" · ")
            .filter((part) => part && part.toLowerCase() !== lifecycle.toLowerCase())
            .map((part) => (Object.hasOwn(reviewNames, part) ? t(reviewNames[part] ?? part) : part))
            .join(" · ");
        summary.append(element("span", "git-pr-number", `#${pr.number}`), title, status);
        const metadata = element("div", "git-pr-meta");
        const revision = disclosure(`pr-head:${pr.number}`, view.opened);
        revision.className = "git-pr-head";
        const ref = element("summary", "", `${t("PR head")} ${pr.headCommit.slice(0, 7)}`);
        revision.append(ref, element("code", "git-full-sha", pr.headCommit));
        metadata.append(route, revision);
        const openReview = connection?.openReview;
        if (openReview) {
            const review = button("Review changes", () => openReview(pr.number));
            review.setAttribute("aria-haspopup", "dialog");
            review.setAttribute("aria-label", `${review.title} #${pr.number}`);
            metadata.append(review);
        }
        if (checks) metadata.append(element("span", "git-pr-checks", checks));
        row.append(summary, metadata);
        const link = reviewLink(pr, origin.name);
        if (link) row.append(link);
        const body = element("div", "git-pr-body");
        body.id = `${panel.id}-pr-${pr.number}`;
        summary.setAttribute("aria-controls", body.id);
        const showBody = () => {
            body.hidden = !view.opened.has(key);
            summary.setAttribute("aria-expanded", String(!body.hidden));
            if (body.hidden || body.childElementCount) return;
            body.append(element("p", "git-description", pr.body || t("No description")));
            const target = {
                number: pr.number,
                headCommit: pr.headCommit,
                base: pr.base,
                baseCommit: pr.baseCommit,
            };
            if (origin.canReadFiles)
                body.append(reviewFiles(target, view.opened, view.reviewPages, readFiles));
            if (lifecycle !== "Open" || openReview) return;
            if (origin.capabilities.includes("reviewPr")) {
                const review = disclosure(`review:${pr.number}`, view.opened);
                review.className = "git-pr-review";
                review.append(
                    element("summary", "", t("Write a review")),
                    reviewForm(pr, target, view.reviews, act),
                );
                body.append(review);
            }
            if (origin.capabilities.includes("updatePr")) {
                const edit = disclosure(`edit-pr:${pr.number}`, view.opened);
                edit.className = "git-pr-edit";
                edit.append(element("summary", "", t("Edit details")), formFor(pr));
                body.append(edit);
            }
            if (!origin.capabilities.includes("mergePr")) return;
            const merge = element("div", "git-actions git-merge");
            const method = element("select");
            method.setAttribute("aria-label", t("Merge method"));
            method.dataset.gitFocus = "Merge method";
            for (const value of ["merge", "squash", "rebase"]) {
                const option = element("option", "", value);
                option.value = value;
                method.append(option);
            }
            const submit = button(
                "Merge pull request",
                async () => {
                    const selected = method.value;
                    if (
                        await confirmDialog(
                            t("Merge #{number} ({commit}) into {base} using {method}?", {
                                number: pr.number,
                                commit: pr.headCommit.slice(0, 7),
                                base: pr.base,
                                method: selected,
                            }),
                            t("Merge pull request"),
                        )
                    )
                        await act({
                            action: "mergePr",
                            number: pr.number,
                            revision: JSON.stringify(pr),
                            method: selected,
                        });
                },
                pr.draft,
            );
            merge.append(method, submit);
            if (pr.draft)
                merge.append(
                    element(
                        "p",
                        "git-hint",
                        t("Mark this draft ready in the review before merging."),
                    ),
                );
            body.append(merge);
        };
        row.append(body);
        summary.onclick = () => {
            if (body.hidden) view.opened.add(key);
            else view.opened.delete(key);
            showBody();
        };
        showBody();
        panel.append(row);
    }
};
