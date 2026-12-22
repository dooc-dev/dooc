import type { GitPullRequest } from "../../workspace/src/git-types.js";
import {
    checkMerge,
    type PullRequestMergeInput,
    type PullRequestMergeProvider,
} from "../../workspace/src/pull-request-merge.js";
import { showDialog } from "./edit-dialog.js";
import { element } from "./git-controls.js";
import { t } from "./i18n.js";

export type {
    BranchChange,
    BranchComparison,
    BranchConflicts,
} from "../../workspace/src/git-conflicts.js";
export type {
    PullRequestLocation,
    PullRequestOverview,
    PullRequestOverviewContext,
    PullRequestOverviewElement,
} from "../../workspace/src/pull-request-overview.js";
export type { GitPullRequest, PullRequestMergeInput, PullRequestMergeProvider };

export interface PullRequestMergeOptions {
    pullRequest: Readonly<GitPullRequest>;
    provider: PullRequestMergeProvider;
    skip?: readonly string[];
    resolutions?: PullRequestMergeInput["resolutions"];
}

declare global {
    interface HTMLElementTagNameMap {
        "dooc-pull-request-merge": HTMLElement & {
            options: PullRequestMergeOptions;
            confirm(): Promise<boolean>;
        };
    }
}

/** Register once in the editor document or in a host that uses the same confirmation. */
export function definePullRequestMerge() {
    if (customElements.get("dooc-pull-request-merge")) return;
    customElements.define(
        "dooc-pull-request-merge",
        class extends HTMLElement {
            options!: PullRequestMergeOptions;
            #busy = false;

            async confirm() {
                if (this.#busy) return false;
                const options = this.options;
                const { provider } = options;
                const pr = { ...options.pullRequest };
                const skip = [...(options.skip ?? [])];
                const resolutions = (options.resolutions ?? []).map((file) => ({ ...file }));
                if (pr.draft || (pr.state ?? "open") !== "open" || !provider.methods.length)
                    return false;
                const method = element("select");
                method.setAttribute("aria-label", t("Merge method"));
                for (const name of provider.methods) method.add(new Option(name, name));
                const question = element("p");
                const describe = () => {
                    question.textContent = t(
                        "Merge #{number} ({commit}) into {base} using {method}?",
                        {
                            number: pr.number,
                            commit: pr.headCommit.slice(0, 7),
                            base: pr.base,
                            method: method.value,
                        },
                    );
                };
                method.onchange = describe;
                describe();
                const route = element(
                    "code",
                    "git-pr-route",
                    `${pr.forkHead ?? pr.head} → ${pr.base}`,
                );
                route.title = pr.headCommit;
                this.className = "merge-request-confirm";
                this.replaceChildren(route, question);
                if (skip.length)
                    this.append(
                        element(
                            "p",
                            "",
                            t(
                                "Skipped files ({count}) keep the {target} version and will not merge later.",
                                {
                                    count: skip.length,
                                    target: pr.base,
                                },
                            ),
                        ),
                    );
                const field = element("label", "git-field", t("Merge method"));
                field.append(method);
                this.append(field);
                const message = element("input");
                if (provider.commitMessage) {
                    message.type = "text";
                    message.placeholder = `Merge pull request #${pr.number} from ${pr.head}`;
                    message.maxLength = 256;
                    message.autocomplete = "off";
                    message.setAttribute("aria-label", t("Commit message"));
                    this.append(message);
                }
                this.#busy = true;
                try {
                    const label = t("Merge pull request");
                    const answer = await showDialog(label, this, [
                        { value: "", label: t("Cancel") },
                        { value: "merge", label },
                    ]);
                    if (
                        answer !== "merge" ||
                        this.options !== options ||
                        options.provider !== provider
                    )
                        return false;
                    const input: PullRequestMergeInput = {
                        pullRequest: pr,
                        method: method.value,
                        skip,
                        resolutions,
                        ...(provider.commitMessage
                            ? { message: message.value.trim() || message.placeholder }
                            : {}),
                    };
                    checkMerge(provider, input);
                    await provider.merge(input);
                    return true;
                } finally {
                    this.#busy = false;
                }
            }
        },
    );
}

export function confirmPullRequestMerge(options: PullRequestMergeOptions) {
    definePullRequestMerge();
    const form = document.createElement("dooc-pull-request-merge");
    form.options = options;
    return form.confirm();
}
