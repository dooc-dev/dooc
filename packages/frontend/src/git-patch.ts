import { type BranchChange, patchLimit } from "../../workspace/src/git-conflicts.js";
import { element } from "./git-controls.js";
import { t } from "./i18n.js";

/**
 * Show a patch. `plain` leaves out what only Git needs: file headers, hunk headers and the
 * leading marker of each line, so a change reads like the file it belongs to.
 */
export const showPatch = (
    preview: HTMLElement,
    patch: string,
    truncated = false,
    plain = false,
) => {
    if (!patch || patch === "Binary file" || patch === "File too large to preview") {
        preview.replaceChildren(element("p", "git-hint", t(patch || "No text changes")));
        return;
    }
    const pre = element("pre", "git-diff");
    pre.tabIndex = 0;
    pre.setAttribute("aria-label", t("File diff"));
    const lines = patch.slice(0, patchLimit).split("\n", 401);
    const unified = /^(diff |Index: |@@|={4,}\n)/.test(patch);
    let inHunk = false;
    for (const line of lines.slice(0, 400)) {
        if (line.startsWith("diff --git ") || line.startsWith("Index: ")) inHunk = false;
        if (line.startsWith("@@")) inHunk = unified;
        const kind = !unified
            ? ""
            : line.startsWith("@@")
              ? "hunk"
              : !inHunk
                ? "meta"
                : line.startsWith("+")
                  ? "add"
                  : line.startsWith("-")
                    ? "del"
                    : "";
        if (plain && unified) {
            if (kind === "meta" || line.startsWith("\\ ")) continue;
            if (kind === "hunk") {
                // Later hunks are separated; the first one starts the view.
                if (pre.childElementCount) pre.append(element("span", "git-line gap", "\n"));
                continue;
            }
            pre.append(element("span", `git-line ${kind}`, `${line.slice(1)}\n`));
            continue;
        }
        pre.append(element("span", `git-line ${kind}`, `${line}\n`));
    }
    preview.replaceChildren(pre);
    if (truncated || lines.length > 400 || patch.length > patchLimit)
        preview.append(element("p", "git-hint", t("Showing the beginning of this diff.")));
};

export const showBranchChange = (preview: HTMLElement, patch: string, change: BranchChange) => {
    const file = change.start === undefined ? undefined : patch.slice(change.start, change.end);
    if (change.binary || (file && /^Binary files /m.test(file))) showPatch(preview, "Binary file");
    else if (file === undefined) showPatch(preview, "File too large to preview");
    else
        showPatch(
            preview,
            file.includes("\n@@ ") || change.truncated ? file : "",
            change.truncated,
            true,
        );
};
