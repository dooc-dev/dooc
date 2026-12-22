import type { DiffSnapshot, DocumentDiff } from "../../engine/src/compiler/document-diff.js";
import { manifestAssets } from "../../engine/src/core/content-metadata.js";
import { escapeHtml as esc } from "../../engine/src/core/escape-html.js";
import {
    type ReviewLocation,
    reviewLocations,
} from "../../workspace/src/document-diff-locations.js";
import type { ReviewPage, ReviewRow } from "../../workspace/src/document-diff-tree.js";
import {
    breadcrumb,
    type ReviewSide,
    readerEmbed,
    readerPath,
    type Translate,
} from "./document-diff-reader.js";
import { readerIcon } from "./reader-parts.js";

type Change = DocumentDiff["changes"][number];

export const fileIcon = readerIcon('<path d="M5 2h6l4 4v12H5zM11 2v5h4M8 10h4m-4 3h4"/>');

const filePage = (file: string | null, snapshot: DiffSnapshot): ReviewPage | undefined =>
    file
        ? {
              title: file,
              file,
              reference: file,
              field: "url",
              hash: snapshot.files.get(file)?.hash,
              children: [],
          }
        : undefined;

const locationList = (
    list: ReviewLocation[],
    file: string,
    { snapshot, other, placements, pages }: ReviewSide,
) => {
    // Keep all document addresses, but only render an identical embed once per snapshot.
    const groups = new Map<
        string,
        { headings: string[]; preview: string; previous?: ReviewPage }
    >();
    for (const { page, use } of list) {
        const url = use?.file === file ? use.url : undefined;
        const link = use?.kind === "link";
        const key = link
            ? "link"
            : page.icon === file && !use
              ? "icon"
              : `embed:${url?.replace(/^(\.\/)+/, "") ?? file}`;
        let group = groups.get(key);
        if (!group) {
            const preview =
                link || key === "icon" ? "" : readerEmbed(snapshot, file, url, file, other);
            group = { headings: [], preview };
            groups.set(key, group);
        }
        const previous = group.previous;
        const repeated = page === previous && !!use?.line;
        const path = repeated ? `L${use.line}` : readerPath(page, snapshot);
        const target = (use && placements.get(use)) ?? pages.get(page);
        const title = target ? `<a href="#${target}">${path}</a>` : path;
        const address = !repeated && use ? `${use.owner}${use.line ? ` · L${use.line}` : ""}` : "";
        const via = use && use.file !== file ? ` → ${use.file}` : "";
        const label = use?.label;
        const caption =
            label && label !== file && label !== page.title
                ? `<span class="caption">${esc(label)}</span>`
                : "";
        const heading = `<header class="usage"><h3 class="path" title="${esc(breadcrumb(page))}">${title}</h3>${caption}<small>${esc(address + via)}</small></header>`;
        group.previous = page;
        group.headings.push(heading);
    }
    return [...groups.values()]
        .map(
            ({ headings, preview }) =>
                `<section class="usage-group">${headings.join("")}${preview ? `<article>${preview}</article>` : ""}</section>`,
        )
        .join("");
};

const declaredAssets = ({ manifest }: DiffSnapshot) =>
    new Set([...manifestAssets(manifest), ...(manifest.includedManifests ?? [])]);

/** Pages already have their own comparison. Group remaining files by the manifest on either side. */
export const reviewFiles = (
    changes: Change[],
    rows: ReviewRow[],
    before: ReviewSide,
    after: ReviewSide,
    t: Translate,
) => {
    const pages = rows.filter((row) => !row.previousLocation);
    const oldAssets = declaredAssets(before.snapshot);
    const newAssets = declaredAssets(after.snapshot);
    const previous = reviewLocations(
        before.snapshot,
        pages.flatMap((row) => row.old ?? []),
    );
    const next = reviewLocations(
        after.snapshot,
        pages.flatMap((row) => row.current ?? []),
    );
    return changes
        .map((change, i) => {
            const old = filePage(change.fromPath, before.snapshot);
            const current = filePage(change.toPath, after.snapshot);
            const page = current ?? old;
            if (!page) throw new Error("Missing comparison file");
            const id = `file-${i + 1}`;
            const left = previous(change.fromPath);
            const right = next(change.toPath);
            const uses = Math.max(left.length, right.length);
            // Page anchors are available once the document cards have been rendered.
            const references = (prior: boolean) => {
                if (!uses) return "";
                const list = prior ? left : right;
                const file = prior ? old : current;
                const heading = `${t("File references")} <b>${list.length}</b>`;
                const toggle = list.length
                    ? `<label for="expand-${id}">${heading}${readerIcon('<path d="m5 8 5 5 5-5"/>', 14)}</label>`
                    : `<span>${heading}</span>`;
                const locations =
                    file && list.length
                        ? `<div class="locations" data-context>${locationList(list, file.reference, prior ? before : after)}</div>`
                        : "";
                return `<div class="references">${toggle}${locations}</div>`;
            };
            const icon = [...left, ...right].some(
                (location) =>
                    location.page.icon &&
                    (location.page.icon === current?.file || location.page.icon === old?.file),
            );
            const direct =
                (change.fromPath !== null && oldAssets.has(change.fromPath)) ||
                (change.toPath !== null && newAssets.has(change.toPath));
            return { change, old, current, page, id, references, uses, icon, direct };
        })
        .sort((a, b) => b.uses - a.uses);
};
