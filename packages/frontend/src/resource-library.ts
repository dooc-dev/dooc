import { parseContentSource } from "../../engine/src/compiler/code-blocks.js";
import type { ResourceIndex, SourceLocation } from "../../engine/src/compiler/resource-index.js";
import type { TermEntry } from "../../engine/src/core/content-types.js";
import {
    fenceFormat,
    isReferenceLibrary,
    REFERENCE_LIBRARIES,
    type ReferenceLibrary,
} from "../../engine/src/core/formats.js";
import { blocksHtml, escapeHtml } from "../../engine/src/core/html.js";
import { libraryIcon, SEARCH_ICON_PATH } from "../../engine/src/core/icons.js";
import { termComparator } from "../../engine/src/core/language.js";
import { subformatChange } from "../../engine/src/core/subformats.js";

export * from "../../engine/src/compiler/resource-index.js";

export type ResourceView = "files" | "codeblocks" | ReferenceLibrary;
export const resourceTabs = (
    view: ResourceView,
    libraries: readonly string[] = REFERENCE_LIBRARIES,
): string =>
    view === "files" || view === "codeblocks"
        ? ""
        : `<nav class="resource-tabs" aria-label="Resource views" data-i18n-aria-label="Resource views">${(
              [
                  ["urls", "URLs"],
                  ["url-previews", "URL previews"],
                  ["skills", "Skills"],
                  ["toc", "Table of contents"],
                  ["link-graph", "Link graph"],
              ] as const
          )
              .filter(([key]) => libraries.includes(key))
              .map(
                  ([key, label]) =>
                      `<a href="/_library/${key}"${view === key ? ' aria-current="page"' : ""}>${libraryIcon(key) ?? ""}<span data-i18n="${label}">${label}</span></a>`,
              )
              .join("")}</nav>`;

const sourceLink = ({ file, line }: SourceLocation, edit = true): string =>
    `<a class="resource-source" href="/_files/file/${encodeURIComponent(file)}${edit ? `#L${line}` : ""}"${edit ? ` data-resource-source="${escapeHtml(file)}" data-resource-line="${line}"` : ""} title="${escapeHtml(file)}${edit ? `:L${line}` : ""}"><span class="resource-source-file">${escapeHtml(file)}</span>${edit ? `<span>L${line}</span>` : ""}</a>`;

const codeItems = (
    codeblocks: ResourceIndex["codeblocks"],
    page: boolean,
    native = page,
): string[] => {
    const terms = new Map<
        string,
        { entry: TermEntry; source: SourceLocation; references: Map<string, SourceLocation> }
    >();
    const references = new Map<string, SourceLocation[]>();
    for (const item of codeblocks) {
        if (!item.reference) continue;
        const key = JSON.stringify([item.reference, item.content]);
        const sources = references.get(key) ?? [];
        sources.push(item.source);
        references.set(key, sources);
    }
    const displayed = new Set<string>();
    const items = codeblocks.flatMap(
        ({ language, format, caption, content, source, reference, inline }) => {
            const location = reference ?? source;
            const parsed = native
                ? parseContentSource(language, content, `${location.file}#L${location.line}`)
                : undefined;
            const term = parsed?.blocks[0];
            if (term?.type === "term" && !parsed?.errors.length) {
                // Merge uses of the same definition, but keep distinct files and range contents.
                const key = JSON.stringify([location.file, location.line, content]);
                const item = terms.get(key) ?? {
                    entry: term.entry,
                    source: location,
                    references: new Map<string, SourceLocation>(),
                };
                if (source.file !== location.file || source.line !== location.line)
                    item.references.set(JSON.stringify(source), source);
                terms.set(key, item);
                return [];
            }
            const key = reference && JSON.stringify([reference, content]);
            if (key && displayed.has(key)) return [];
            if (key) displayed.add(key);
            const uses = key ? (references.get(key)?.slice(1) ?? []) : [];
            const name = page
                ? caption !== source.file && caption !== reference?.file
                    ? caption
                    : ""
                : caption || (reference ? reference.file + (reference.range ?? "") : "");
            const blocks =
                parsed && !parsed.errors.length && parsed.blocks.length
                    ? parsed.blocks
                    : [
                          {
                              type: "code" as const,
                              lang: language === "mermaid" ? "text" : language,
                              lines: content.split("\n"),
                          },
                      ];
            const errors = parsed?.errors.length
                ? `<ul class="resource-errors">${parsed.errors.map((error) => `<li>${escapeHtml(error.message)}</li>`).join("")}</ul>`
                : "";
            return [
                `<details class="resource-item resource-code"${page ? " open" : ""} data-resource-item${inline !== false ? " data-resource-inline" : ""} data-resource-group="${escapeHtml(format)}"><summary>${page ? "" : `${libraryIcon(format) ?? ""}<span class="resource-badge">${escapeHtml(format)}</span>`}${name ? `<span class="resource-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` : ""}${sourceLink(source)}</summary><div class="resource-body">${reference ? `<div class="resource-sources">${sourceLink(reference)}${uses.map((source) => sourceLink(source)).join("")}</div>` : ""}${errors}${blocksHtml(blocks)}</div></details>`,
            ];
        },
    );
    const compare = termComparator(undefined);
    return [
        ...[...terms.values()]
            .sort((a, b) => compare(a.entry, b.entry))
            .map(
                ({ entry, source, references }) =>
                    `<div class="resource-item resource-term" data-resource-item data-resource-group="termth">${blocksHtml([{ type: "term", entry }])}<div class="resource-term-sources">${sourceLink(source)}${references.size ? `<details><summary><span data-i18n="references">references</span> (${references.size})</summary><div class="resource-sources">${[...references.values()].map((source) => sourceLink(source)).join("")}</div></details>` : ""}</div></div>`,
            ),
        ...items,
    ];
};

export const resourceLibraryHtml = (
    index: ResourceIndex,
    view: Exclude<ResourceView, "files"> | "subformats",
    pageTitle?: string,
    /** Library page: use each format's preview without the format picker. */
    page = false,
    preview?: (file: string) => string,
): string => {
    const subformatsOnly = view === "subformats";
    const groupLabel = subformatsOnly ? "Subformats" : view === "codeblocks" ? "Format" : "Domain";
    const urls = view === "url-previews" ? index.urlPreviews : index.urls;
    const groups = [
        ...new Set(
            subformatsOnly
                ? index.subformats.map((item) => item.ext)
                : view === "codeblocks"
                  ? [
                        ...(index.formats ?? []),
                        ...(index.files ?? []).map((item) => item.format),
                        ...index.codeblocks.map((item) => item.format),
                        ...index.subformats.map((item) => item.ext),
                    ]
                  : view === "skills"
                    ? []
                    : urls.map((item) => item.host),
        ),
    ].sort();
    const items = subformatsOnly
        ? []
        : view === "codeblocks"
          ? [
                ...codeItems(index.codeblocks, page, page || !!preview),
                ...(index.files ?? [])
                    .filter(
                        ({ file }) =>
                            !index.codeblocks.some(
                                (item) =>
                                    item.inline === false &&
                                    (item.reference?.file ?? item.source.file) === file,
                            ),
                    )
                    .map(({ file, format, sources }) => {
                        const content = preview?.(file) ?? "";
                        return `<details class="resource-item resource-code"${page ? " open" : ""} data-resource-item data-resource-group="${escapeHtml(format)}"><summary>${page ? "" : `${libraryIcon(format) ?? ""}<span class="resource-badge">${escapeHtml(format)}</span>`}${sourceLink({ file, line: 1 }, false)}</summary><div class="resource-body">${content}<div class="resource-sources">${sources.map((source) => sourceLink(source)).join("")}</div></div></details>`;
                    }),
            ]
          : view === "skills"
            ? index.skills.map(
                  ({ file, name, description, content }) =>
                      `<details class="resource-item resource-skill"${page ? " open" : ""} data-resource-item><summary>${libraryIcon("skills")}<span class="resource-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>${sourceLink({ file, line: 1 })}</summary><div class="resource-body"><p>${escapeHtml(description)}</p>${blocksHtml([{ type: "code", lang: "markdown", lines: content.split("\n") }])}</div></details>`,
              )
            : urls.map(
                  ({ url, host, sources }) =>
                      `<details class="resource-item resource-url" data-resource-item data-resource-group="${escapeHtml(host)}"><summary><a class="resource-name" href="${escapeHtml(url)}" title="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a><span class="resource-usage" title="references" data-i18n-title="references">${sources.length}</span></summary><div class="resource-body resource-sources">${sources.map((source) => sourceLink(source)).join("")}</div></details>`,
              );
    const relations =
        subformatsOnly && pageTitle === undefined && index.relations?.edges.length
            ? index.relations
            : undefined;
    const filterGroups = subformatsOnly ? index.subformats.map((item) => item.ext) : groups;
    const selector =
        !page && (filterGroups.length || subformatsOnly)
            ? `<select data-resource-filter${subformatsOnly ? " data-subformat-filter hidden" : ""} aria-label="${groupLabel}" data-i18n-aria-label="${groupLabel}">${subformatsOnly ? (filterGroups.length ? "" : '<option value="" data-i18n="Subformats">Subformats</option>') : '<option value="" data-i18n="All">All</option>'}${filterGroups
                  .map((group) => {
                      const collection = index.subformats.find((item) => item.ext === group);
                      const change = collection && subformatChange(collection);
                      return `<option value="${escapeHtml(group)}"${change ? ` data-subformat-change="${change}"` : ""}>${escapeHtml(group)}</option>`;
                  })
                  .join(
                      "",
                  )}${relations ? '<option value="*" data-i18n="Relations">Relations</option>' : ""}</select>`
            : "";
    const selectedChange = index.subformats[0] && subformatChange(index.subformats[0]);
    const filter = subformatsOnly
        ? `<div class="subformat-picker">${selector}<button type="button" data-subformat-trigger aria-haspopup="menu" aria-expanded="false"${selectedChange ? ` data-subformat-change="${selectedChange}"` : ""}>${escapeHtml(filterGroups[0] ?? "Subformats")}</button><div class="subformat-picker-menu" data-subformat-options popover="auto" role="menu" aria-label="Subformats" data-i18n-aria-label="Subformats"></div></div>`
        : selector;
    const search = `<label class="resource-search"><svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="${SEARCH_ICON_PATH}"/></svg><input type="search" data-resource-search placeholder="Search resources" aria-label="Search resources" data-i18n-placeholder="Search resources" data-i18n-aria-label="Search resources"></label>`;
    const toolbar = `<div class="resource-toolbar">${subformatsOnly ? (filter ? `<div class="resource-query">${filter}</div>` : "") : `${page ? "" : '<span data-i18n="Name">Name</span>'}${search}${filter}`}${subformatsOnly ? "" : `<span class="resource-count" data-resource-count role="status" aria-live="polite">${items.length}</span>`}</div>`;
    const subformats =
        subformatsOnly || (view === "codeblocks" && index.subformats.length)
            ? `<template data-subformats>${escapeHtml(JSON.stringify(index.subformats))}</template><div data-subformat-board role="region" hidden></div>${relations ? `<div data-subformat-relations hidden>${blocksHtml([{ type: "schemaGraph", graph: relations }])}</div>` : ""}`
            : "";
    const emptyMessage =
        subformatsOnly && !index.subformats.length
            ? "No subformats configured. Add subformats to dooc.yaml."
            : "No matching resources";
    return `<section class="resource-results" data-resource-results${page ? " data-resource-page" : ""}${pageTitle !== undefined ? ` data-subformat-page="${escapeHtml(index.subformats[0]?.ext ?? "")}"` : ""}>${toolbar}${subformats}${index.errors.length && (!page || view === "skills") ? `<details class="resource-errors"><summary><span data-i18n="Files with errors">Files with errors</span> (${index.errors.length})</summary><ul>${index.errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul></details>` : ""}<div class="resource-items resource-${view}">${items.join("")}</div><p class="resource-empty" data-resource-empty${items.length ? " hidden" : ""} data-i18n="${emptyMessage}">${emptyMessage}</p></section>`;
};

/** Legacy callers can still request a content view through Library. */
export const libraryPageHtml = (index: ResourceIndex, view: string, title: string): string =>
    isReferenceLibrary(view)
        ? resourceLibraryHtml({ ...index, subformats: [] }, view, undefined, true)
        : formatPageHtml(index, view, title);

export const formatPageHtml = (
    index: ResourceIndex,
    view: string,
    _title: string,
    preview?: (file: string) => string,
): string => {
    const format = index.formats?.includes(view) ? view : fenceFormat(view);
    const collection = index.subformats.find((item) => item.ext === format);
    if (collection) {
        const inline = index.codeblocks.filter(
            (item) => item.format === format && item.inline !== false,
        );
        return (
            resourceLibraryHtml({ ...index, subformats: [collection] }, "subformats", _title) +
            (inline.length
                ? resourceLibraryHtml(
                      { ...index, subformats: [], files: [], codeblocks: inline },
                      "codeblocks",
                      undefined,
                      true,
                  )
                : "")
        );
    }
    return resourceLibraryHtml(
        {
            ...index,
            subformats: [],
            files: index.files?.filter((item) => item.format === format),
            codeblocks: index.codeblocks.filter((item) => item.format === format),
        },
        "codeblocks",
        undefined,
        true,
        preview,
    );
};
