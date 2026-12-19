import type {
    GitPullRequest,
    GitReviewEvent,
    GitReviewFiles,
    GitReviewTarget,
} from "../../workspace/src/git-types.js";
import { actionButton, button, disclosure, element, input } from "./git-controls.js";
import { showPatch } from "./git-patch.js";
import { t } from "./i18n.js";

export type ReadReviewFiles = (target: GitReviewTarget, page: number) => Promise<GitReviewFiles>;
type ReviewDraft = { event: GitReviewEvent; body: string; revision: string };
export type ReviewFilePages = Map<
    number,
    { revision: string; page: number; expanded: Set<string> }
>;

export const reviewFiles = (
    target: GitReviewTarget,
    opened: Set<string>,
    pages: ReviewFilePages,
    read: ReadReviewFiles,
) => {
    const revision = JSON.stringify(target);
    const previous = pages.get(target.number);
    const view =
        previous?.revision === revision
            ? previous
            : { revision, page: 1, expanded: new Set<string>() };
    pages.set(target.number, view);
    const section = disclosure(`pr-files:${target.number}`, opened);
    section.className = "git-pr-files";
    section.append(element("summary", "", t("Files changed")));
    const list = element("div", "git-review-files");
    const footer = element("div", "git-actions");
    const status = element("p", "git-hint");
    status.setAttribute("role", "status");
    section.append(list, status, footer);
    let started = false;
    const load = async (page: number) => {
        started = true;
        if (view.page !== page) view.expanded.clear();
        view.page = page;
        footer.replaceChildren();
        status.textContent = t("Loading diff…");
        try {
            const data = await read(target, page);
            list.replaceChildren();
            for (const file of data.files) {
                const row = element("details", "git-review-file");
                const summary = element("summary");
                summary.append(
                    element(
                        "span",
                        "git-filename",
                        file.previousPath ? `${file.previousPath} → ${file.path}` : file.path,
                    ),
                    element("span", "git-added", `+${file.additions}`),
                    element("span", "git-deleted", `−${file.deletions}`),
                );
                const patch = element("div", "git-patch");
                row.open = view.expanded.has(file.path);
                row.append(summary, patch);
                const show = () => {
                    if (patch.childElementCount) return;
                    if (file.patch) showPatch(patch, file.patch);
                    else
                        patch.append(
                            element(
                                "p",
                                "git-hint",
                                t("Open the provider review to inspect this file."),
                            ),
                        );
                };
                if (row.open) show();
                row.addEventListener("toggle", () => {
                    if (!row.isConnected) return;
                    if (!row.open) {
                        view.expanded.delete(file.path);
                        return;
                    }
                    view.expanded.add(file.path);
                    show();
                });
                list.append(row);
            }
            status.textContent = data.limited
                ? t("Open the provider review for the remaining files.")
                : !data.files.length
                  ? t("No changed files")
                  : page > 1 || data.nextPage
                    ? t("Page {number}", { number: page })
                    : "";
            if (page > 1) footer.append(button("Previous", () => void load(page - 1)));
            const next = data.nextPage;
            if (next) footer.append(button("Next", () => void load(next)));
        } catch (error) {
            list.replaceChildren();
            status.textContent = error instanceof Error ? error.message : String(error);
            footer.append(button("Retry", () => void load(page)));
        }
    };
    const open = () => {
        if (section.open && !started) void load(view.page);
    };
    section.addEventListener("toggle", open);
    open();
    return section;
};

export const reviewForm = (
    pr: GitPullRequest,
    target: GitReviewTarget,
    drafts: Map<number, ReviewDraft>,
    act: (input: Record<string, unknown>, saved?: () => void) => Promise<void>,
) => {
    const form = element("form", "git-form git-review-form");
    const revision = JSON.stringify(target);
    const draft = drafts.get(pr.number) ?? { event: "COMMENT", body: "", revision };
    const field = element("label", "git-field", t("Review decision"));
    const decision = element("select");
    decision.dataset.gitFocus = "Review decision";
    for (const [value, label] of [
        ["COMMENT", "Comment"],
        ["APPROVE", "Approve"],
        ["REQUEST_CHANGES", "Request changes"],
    ] as const) {
        const option = element("option", "", t(label));
        option.value = value;
        decision.append(option);
    }
    decision.value = draft.event;
    field.append(decision);
    const send = actionButton("Submit review");
    send.className += " git-primary";
    send.type = "submit";
    const validate = () => {
        send.disabled =
            draft.revision !== revision || (draft.event !== "APPROVE" && !draft.body.trim());
    };
    const change = () => {
        if (draft.body || draft.event !== "COMMENT") drafts.set(pr.number, draft);
        else drafts.delete(pr.number);
        validate();
    };
    decision.onchange = () => {
        draft.event = decision.value as GitReviewEvent;
        change();
    };
    form.append(
        field,
        input(
            "Review comment",
            draft.body,
            (value) => {
                draft.body = value;
                change();
            },
            true,
        ),
    );
    if (draft.revision !== revision) {
        const warning = element("div", "git-actions");
        warning.append(
            element(
                "p",
                "git-error",
                t("The pull request changed while you were writing this review."),
            ),
            button("Review latest revision", () => {
                draft.revision = revision;
                change();
                warning.hidden = true;
            }),
        );
        form.append(warning);
    }
    const actions = element("div", "git-actions");
    actions.append(
        send,
        element("span", "git-pr-route", `${t("PR head")} ${pr.headCommit.slice(0, 7)}`),
    );
    form.append(actions);
    validate();
    form.onsubmit = (event) => {
        event.preventDefault();
        if (!send.disabled)
            void act({ action: "reviewPr", ...target, event: draft.event, body: draft.body }, () =>
                drafts.delete(pr.number),
            );
    };
    return form;
};

export type GitReviewDrafts = Map<number, ReviewDraft>;
