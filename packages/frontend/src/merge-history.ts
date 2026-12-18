import type { WorkspaceClient } from "../../workspace/src/client.js";
import type { BranchComparison, MergeHistory } from "../../workspace/src/git-conflicts.js";
import type { GitBranchCommit } from "../../workspace/src/git-types.js";
import { element } from "./git-controls.js";
import { showBranchChange } from "./git-patch.js";
import { t } from "./i18n.js";

const commitFiles = (diff: BranchComparison) => {
    const files = element("div", "merge-commit-files");
    if (!diff.files) files.append(element("p", "git-hint", t("No text changes")));
    for (const change of diff.changes) {
        const file = element("details", "git-review-file");
        const summary = element("summary");
        summary.append(element("bdi", "git-filename", change.path));
        if (change.kind !== "updated") {
            const added = change.kind === "new";
            const status = element("span", "git-file-status", t(added ? "Added" : "Deleted"));
            status.dataset.status = added ? "A" : "D";
            summary.append(status);
        }
        const patch = element("div", "merge-file-patch");
        file.ontoggle = () => {
            if (!file.open || patch.childElementCount) return;
            showBranchChange(patch, diff.patch, change);
        };
        file.append(summary, patch);
        file.open = !files.childElementCount;
        files.append(file);
    }
    return files;
};

function loadInto(container: HTMLElement, load: () => Promise<void>) {
    const status = element("span", "git-hint", t("Loading…"));
    status.setAttribute("role", "status");
    container.replaceChildren(status);
    void load().catch((error) => {
        status.textContent = t(error instanceof Error ? error.message : String(error));
        const retry = element("button", "git-more", t("Retry"));
        retry.type = "button";
        retry.onclick = () => loadInto(container, load);
        container.append(retry);
    });
}

export const mergeCommitList = (
    client: WorkspaceClient,
    review: { target: string; branch: string; version: string; incoming: string },
    source: (branch: string) => Promise<unknown>,
) => {
    const read = async <T>(offset: number, commit?: string) =>
        client.request<T>("git", {
            action: "mergeHistory",
            ...review,
            source: await source(review.branch),
            offset,
            commit,
        });
    const section = element("section", "git-group merge-history");
    const title = element("h3", "git-group-title", t("Incoming commits"));
    const count = element("span", "git-count");
    const footer = element("div");
    section.append(title, footer);
    const row = ({ oid, date, subject }: GitBranchCommit, index: number) => {
        const item = element("details", "merge-commit git-review-file");
        const summary = element("summary");
        summary.title = `${oid} · ${date.replace("T", " ").slice(0, 19)} · ${subject}`;
        summary.append(
            element("bdi", "merge-commit-subject", subject || t("Commit")),
            element("code", "", oid.slice(0, 7)),
            element("time", "", date.slice(0, 10)),
        );
        const body = element("div");
        item.ontoggle = () => {
            if (!item.open || body.childElementCount) return;
            loadInto(body, async () => {
                const diff = await read<BranchComparison>(index, oid);
                body.replaceChildren(commitFiles(diff));
            });
        };
        item.append(summary, body);
        return item;
    };
    const page = (offset: number) =>
        loadInto(footer, async () => {
            const { commits, more } = await read<MergeHistory>(offset);
            const total = offset + commits.length;
            count.textContent = String(total) + (more ? "+" : "");
            title.append(count);
            footer.before(...commits.map((commit, index) => row(commit, offset + index)));
            footer.replaceChildren();
            if (!total) footer.append(element("span", "git-hint", t("No incoming commits")));
            if (more) {
                const next = element("button", "git-more", t("Show more commits"));
                next.type = "button";
                next.onclick = () => page(total);
                footer.append(next);
            }
        });
    page(0);
    return section;
};
