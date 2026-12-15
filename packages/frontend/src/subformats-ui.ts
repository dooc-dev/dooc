import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { fileViewHtml } from "../../engine/src/core/file-view.js";
import { isDocumentFileName, localFile } from "../../engine/src/core/files.js";
import { inFormatFolder } from "../../engine/src/core/format-collections.js";
import { resourceDownloadHtml, subformatTableHtml } from "../../engine/src/core/html.js";
import { CHECK_ICON, FOLDER_ICON_PATH, SUBFORMATS_ICON } from "../../engine/src/core/icons.js";
import { subformatSchemaPath } from "../../engine/src/core/routing.js";
import {
    matchesSubformatRecord,
    SUBFORMAT_FILTER_OPERATORS,
    SUBFORMAT_SCHEMA_TEMPLATE,
    type Subformat,
    type SubformatCollection,
    type SubformatEmbedOptions,
    type SubformatFilter,
    type SubformatFilterOperator,
    type SubformatRecord,
    sortSubformatRecords,
    subformatChange,
    subformatFilterOperators,
    subformatSourcePath,
    validateSubformatOptions,
} from "../../engine/src/core/subformats.js";
import { applicationHref, clientPath, workspacePage } from "../../workspace/src/client-path.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import { confirmDialog, showDialog } from "./edit-dialog.js";
import { t } from "./i18n.js";
import { bindSubformatDraft, readSubformatDraft, subformatDraftKey } from "./subformat-drafts.js";

interface State {
    id: number;
    workspace: string;
    fetch: (url: string, init?: RequestInit) => Promise<Response>;
    registrationForm?: HTMLFormElement;
    recordForm?: HTMLFormElement;
    iconForm?: HTMLFormElement;
    collections: SubformatCollection[];
    views: Map<
        string,
        Omit<Required<NonNullable<Subformat["layouts"]>>, "view"> & {
            view: NonNullable<SubformatEmbedOptions["view"]>;
            columns?: number;
            rows?: number;
            folder?: string;
            page?: number;
        }
    >;
    parameterOrders: Map<string, string[]>;
    hiddenFields: Map<string, Set<string>>;
    filters: Map<string, SubformatFilter[]>;
    expanded: Set<string>;
    previews: Map<string, HTMLElement>;
    openSource?: (file: string, line: number) => void;
    dialogOpen: boolean;
    dragging?: string;
    stopDrag?: () => void;
    busy: boolean;
    selected?: string;
    openSetting?: string;
    displayOpen?: boolean;
}
const formatIcon = (paths: string): string =>
    `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const formatGridHtml = (columns: number, rows: number, grip = false): string => {
    const condensed = Math.max(columns, rows) > 6;
    const side = condensed ? 96 : Math.max(columns, rows) * 16;
    const boxes = condensed
        ? '<rect x="8" y="8" width="24" height="24"/><path class="format-grid-ellipsis" d="M40 50c8-12 12 12 20 0"/><rect x="64" y="64" width="24" height="24"/>'
        : Array.from(
              { length: columns * rows },
              (_, index) =>
                  `<rect x="${(side - columns * 16) / 2 + (index % columns) * 16 + 2}" y="${(side - rows * 16) / 2 + Math.floor(index / columns) * 16 + 2}" width="12" height="12"/>`,
          ).join("");
    const right = condensed ? 88 : (side + columns * 16) / 2 - 2;
    const bottom = condensed ? 88 : (side + rows * 16) / 2 - 2;
    const handle = grip
        ? `<path class="format-grid-grip" transform="translate(${right} ${bottom})" d="M-9 -1l8 -8m-5 8 5-5m-2 5 2-2"/>`
        : "";
    return `<svg class="format-grid-boxes" viewBox="0 0 ${side} ${side}" aria-hidden="true">${boxes}${handle}</svg>`;
};
const FORMAT_VIEWS = [
    ["expand", "Expand", '<path d="M10 2v16M6 6l4-4 4 4M6 14l4 4 4-4"/>'],
    [
        "grid",
        "Grid",
        '<rect x="3" y="3" width="5" height="5" rx=".5"/><rect x="12" y="3" width="5" height="5" rx=".5"/><rect x="3" y="12" width="5" height="5" rx=".5"/><rect x="12" y="12" width="5" height="5" rx=".5"/>',
    ],
    ["list", "List", '<path d="M7 4h10M7 10h10M7 16h10M3 4h.1M3 10h.1M3 16h.1"/>'],
    [
        "table",
        "Table",
        '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M3 8h14M3 12h14M8 3v14"/>',
    ],
] as const;
const states = new WeakMap<HTMLElement, State>();
let nextId = 0;
const cardPositions = (board: HTMLElement): Map<HTMLElement, DOMRect> =>
    new Map(
        [...board.querySelectorAll<HTMLElement>("[data-record-file]")].map((card) => [
            card,
            card.getBoundingClientRect(),
        ]),
    );
const settleCards = (positions: Map<HTMLElement, DOMRect>): Promise<unknown[]> => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve([]);
    const animations: Promise<unknown>[] = [];
    for (const [card, before] of positions) {
        if (!card.isConnected) continue;
        const after = card.getBoundingClientRect();
        const x = before.left - after.left;
        const y = before.top - after.top;
        if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
        animations.push(
            card
                .animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], {
                    duration: 180,
                    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
                })
                .finished.catch(() => {}),
        );
    }
    return Promise.all(animations);
};
const forms = new Set<HTMLFormElement>();
export const hasSubformatDraft = (): boolean =>
    [...forms].some((form) => form.dataset.dirty === "true" && !form.dataset.cached);

export const showSubformatError = (error: unknown): void => {
    document.querySelector(".subformat-toast")?.remove();
    const toast = document.createElement("div");
    toast.className = "subformat-toast";
    toast.setAttribute("role", "alert");
    toast.textContent = error instanceof Error ? error.message : String(error);
    document.body.append(toast);
    setTimeout(() => toast.remove(), 6000);
};

export const mountSubformatPageActions = (): void => {
    document.addEventListener("docs:rename-sidebar-entry", async (event) => {
        const item = (event as CustomEvent<HTMLElement>).detail;
        const link = item.querySelector<HTMLAnchorElement>(":scope > .nav-row > a");
        if (!link || !item.dataset.docId) return;
        const workspace = workspaceId();
        const id = item.dataset.docId;
        const original = link.textContent?.trim() ?? "";
        const form = document.createElement("div");
        const field = (name: string, value: string) => {
            const label = document.createElement("label");
            label.textContent = t(name);
            const input = document.createElement("input");
            input.required = true;
            input.value = value;
            label.append(input);
            form.append(label);
            return input;
        };
        const title = field("title", original);
        title.className = "subformat-page-name";
        const source = item.dataset.sourceFile;
        const basename = source?.split("/").pop();
        const name = basename ? field("File name", basename) : undefined;
        const result = showDialog(t("Rename page"), form, [
            { value: "", label: t("Cancel") },
            {
                value: "save",
                label: t("Save"),
                valid: () => {
                    name?.setCustomValidity(
                        name.value && !isDocumentFileName(name.value.trim())
                            ? t("Enter a file name ending in .md")
                            : "",
                    );
                    return title.reportValidity() && (name?.reportValidity() ?? true);
                },
            },
        ]);
        title.select();
        if ((await result) !== "save" || workspaceId() !== workspace) return;
        const post = async (url: string, body: Record<string, unknown>) => {
            const response = await workspaceFetch(
                url,
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                },
                workspace,
            );
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? t("Save failed"));
            return data;
        };
        try {
            if (title.value.trim() !== original)
                await post("/api/sidebar-title", {
                    id,
                    title: title.value.trim(),
                    baseTitle: original,
                });
            if (name && name.value.trim() !== basename) {
                const data = await post("/api/rename", {
                    file: `${id}.md`,
                    name: name.value.trim(),
                    sourceFile: source,
                });
                if (workspaceId() === workspace && link.pathname === workspacePage().pathname) {
                    const href = new URL(link.href);
                    href.pathname = clientPath(data.path);
                    history.replaceState(null, "", applicationHref(href));
                }
            }
        } catch (error) {
            showSubformatError(error);
        } finally {
            if (workspace === workspaceId()) {
                await (
                    window as Window & { __docsRefreshSidebar?: () => Promise<void> }
                ).__docsRefreshSidebar?.();
                document.dispatchEvent(new Event("docs:files-changed"));
            }
        }
    });
};

const countHtml = (records: SubformatRecord[]): string => {
    const counts = ["added", "modified"].map((change) => ({
        change,
        count: records.filter((record) => record.change === change).length,
        label: t(change === "added" ? "Added" : "Modified"),
    }));
    const uniform = counts.find(({ count }) => count > 0 && count === records.length);
    const badge = ({ change, count, label }: (typeof counts)[number]) =>
        `<span data-record-change="${change}" aria-label="${escapeHtml(`${label}: ${count}`)}" title="${escapeHtml(label)}">${count}</span>`;
    return uniform
        ? badge(uniform)
        : `<span>${records.length}</span>${counts
              .filter(({ count }) => count > 0)
              .map(badge)
              .join("")}`;
};

export const filterSubformats = (
    root: HTMLElement,
    words: string[],
    openSource?: (file: string, line: number) => void,
): boolean => {
    const template = root.querySelector<HTMLTemplateElement>("[data-subformats]");
    const board = root.querySelector<HTMLElement>("[data-subformat-board]");
    if (!template || !board) return false;
    let state = states.get(root);
    if (!state) {
        const pane = root.closest<HTMLElement>("[data-pane-id]");
        const workspace =
            root.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
        state = {
            id: ++nextId,
            workspace,
            fetch: (url, init) => workspaceFetch(url, init, workspace),
            collections: JSON.parse(template.content.textContent ?? "[]"),
            views: new Map(),
            parameterOrders: new Map(),
            hiddenFields: new Map(),
            filters: new Map(),
            expanded: new Set(),
            previews: new Map(
                [
                    ...(root
                        .querySelector<HTMLTemplateElement>("[data-format-previews]")
                        ?.content.querySelectorAll<HTMLElement>("[data-format-preview]") ?? []),
                ].map((element) => [element.dataset.formatPreview ?? "", element]),
            ),
            openSource:
                openSource &&
                ((file, line) => {
                    if (workspaceId() === workspace && (!pane || pane.classList.contains("active")))
                        openSource(file, line);
                }),
            dialogOpen: false,
            busy: false,
        };
        states.set(root, state);
        const searchToggle = root.querySelector<HTMLButtonElement>("[data-subformat-search]");
        const search = root.querySelector<HTMLInputElement>("[data-resource-search]");
        const searchField = search?.closest<HTMLElement>(".resource-search");
        if (searchToggle && search && searchField) {
            searchField.id = `subformat-${state.id}-search`;
            searchToggle.setAttribute("aria-controls", searchField.id);
            searchToggle.addEventListener("click", () => {
                const open = searchField.hidden;
                searchField.hidden = !open;
                searchToggle.setAttribute("aria-expanded", String(open));
                if (open) search.focus();
                else {
                    search.value = "";
                    search.dispatchEvent(new Event("input", { bubbles: true }));
                    searchToggle.focus();
                }
            });
            search.addEventListener("keydown", (event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                searchToggle.click();
            });
        }
    }
    const select = root.querySelector<HTMLSelectElement>("[data-resource-filter]");
    if (
        select?.hasAttribute("data-subformat-filter") &&
        state.openSource &&
        document.body.classList.contains("edit") &&
        !workspaceConnection(state.workspace)?.readOnly
    ) {
        if (![...select.options].some((option) => option.value === "+")) {
            const add = new Option(t("Add subformat…"), "+");
            add.dataset.i18n = "Add subformat…";
            select.add(add);
        }
        if (select.value === "+") {
            select.value = state.selected ?? state.collections[0]?.ext ?? "";
            addSubformat(root, state, select);
        }
    }
    const collection = state.collections.find(
        (item) =>
            item.ext ===
            (root.dataset.subformatPage ?? root.dataset.subformatEmbed ?? select?.value),
    );
    if (select) {
        for (const option of select.options) {
            const format = state.collections.find((item) => item.ext === option.value);
            const change = format && subformatChange(format);
            if (change) {
                option.dataset.subformatChange = change;
                option.setAttribute(
                    "aria-label",
                    `${option.text} · ${t(change === "added" ? "Added" : "Modified")}`,
                );
            } else {
                delete option.dataset.subformatChange;
                option.removeAttribute("aria-label");
            }
        }
        const change = collection && subformatChange(collection);
        if (change) select.dataset.subformatChange = change;
        else delete select.dataset.subformatChange;
        syncSubformatPicker(root, select, state);
    }
    const relations = root.querySelector<HTMLElement>("[data-subformat-relations]");
    if (relations) relations.hidden = select?.value !== "*";
    board.hidden = !collection;
    const items = root.querySelector<HTMLElement>(".resource-items");
    if (items) items.hidden = !!collection;
    const changed = collection?.ext !== state.selected;
    if (changed) {
        state.recordForm?.dispatchEvent(new Event("docs:park-subformat-draft"));
        state.registrationForm?.dispatchEvent(new Event("docs:park-subformat-draft"));
        state.selected = collection?.ext;
    }
    if (!collection) {
        state.stopDrag?.();
        root.querySelector(".subformat-controls")?.remove();
        root.querySelector(".subformat-filters")?.remove();
        // The diagram replaces the board, so the generic resource filter must not run.
        if (relations && !relations.hidden) {
            root.querySelector<HTMLElement>("[data-resource-empty]")?.setAttribute("hidden", "");
            return true;
        }
        return false;
    }
    board.setAttribute("aria-label", collection.ext);
    render(root, board, state, collection, words);
    if (
        changed &&
        !state.recordForm &&
        !state.registrationForm &&
        !root.closest(".preview-pane:not(.active)") &&
        readSubformatDraft(subformatDraftKey(state.workspace, collection.ext))
    )
        root.querySelector<HTMLButtonElement>("[data-subformat-create]")?.click();
    if (items) {
        let inline = 0;
        for (const item of items.querySelectorAll<HTMLElement>("[data-resource-item]")) {
            const text = item.textContent?.normalize("NFKC").toLowerCase() ?? "";
            item.hidden =
                !item.hasAttribute("data-resource-inline") ||
                item.dataset.resourceGroup !== collection.ext ||
                !words.every((word) => text.includes(word));
            if (!item.hidden) inline++;
        }
        items.hidden = !inline;
        if (inline) {
            root.querySelector<HTMLElement>("[data-resource-empty]")?.setAttribute("hidden", "");
            const count = root.querySelector("[data-resource-count]");
            if (count) count.textContent = String(Number(count.textContent) + inline);
        }
    }
    return true;
};

const prependSubformatIcon = (element: HTMLElement, collection?: SubformatCollection): void => {
    if (!collection) return;
    if (!collection.iconSvg) {
        element.insertAdjacentHTML("afterbegin", SUBFORMATS_ICON);
        return;
    }
    // An <img> keeps ids and styles of a configured SVG from leaking into the page.
    const icon = document.createElement("img");
    icon.className = "doc-icon";
    icon.alt = "";
    icon.src = `data:image/svg+xml,${encodeURIComponent(collection.iconSvg)}`;
    element.prepend(icon);
};

const syncSubformatPicker = (root: HTMLElement, select: HTMLSelectElement, state: State): void => {
    const trigger = root.querySelector<HTMLButtonElement>("[data-subformat-trigger]");
    const popup = root.querySelector<HTMLElement>("[data-subformat-options]");
    if (!trigger || !popup) return;
    trigger.hidden =
        !state.openSource ||
        !document.body.classList.contains("edit") ||
        !!workspaceConnection(state.workspace)?.readOnly;
    const query = trigger.closest<HTMLElement>(".resource-query");
    if (query) query.hidden = trigger.hidden;
    if (trigger.hidden) return;
    trigger.textContent = select.selectedOptions[0]?.text || t("Subformats");
    prependSubformatIcon(
        trigger,
        state.collections.find((item) => item.ext === select.value),
    );
    trigger.disabled = ![...select.options].some((option) => option.value);
    if (select.dataset.subformatChange)
        trigger.dataset.subformatChange = select.dataset.subformatChange;
    else delete trigger.dataset.subformatChange;
    popup.replaceChildren();
    for (const option of select.options) {
        if (!option.value) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.tabIndex = -1;
        button.textContent = option.text;
        prependSubformatIcon(
            button,
            state.collections.find((item) => item.ext === option.value),
        );
        button.setAttribute("role", option.value === "+" ? "menuitem" : "menuitemradio");
        if (option.value === "+") button.dataset.subformatAdd = "";
        else button.setAttribute("aria-checked", String(option.selected));
        if (option.dataset.subformatChange) {
            button.dataset.subformatChange = option.dataset.subformatChange;
            button.setAttribute("aria-label", option.getAttribute("aria-label") ?? option.text);
        }
        button.addEventListener("click", () => {
            popup.hidePopover();
            select.value = option.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            if (option.value !== "+") trigger.focus();
        });
        const row = document.createElement("div");
        row.className = "subformat-picker-option";
        row.setAttribute("role", "none");
        row.append(button);
        const collection = state.collections.find((item) => item.ext === option.value);
        if (
            collection &&
            state.openSource &&
            document.body.classList.contains("edit") &&
            !workspaceConnection(state.workspace)?.readOnly
        ) {
            for (const action of ["edit", "delete"] as const) {
                const control = document.createElement("button");
                control.type = "button";
                control.tabIndex = -1;
                control.dataset.subformatAction = action;
                control.title = `${t(action === "edit" ? "Edit" : "Delete")}: ${collection.ext}`;
                control.innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${action === "edit" ? "m13 3 4 4M3 17l4-1L17 6a2.8 2.8 0 0 0-4-4L3 12Z" : "m5 5 10 10M15 5 5 15"}"/></svg>`;
                control.setAttribute("role", "menuitem");
                control.setAttribute("aria-label", control.title);
                control.disabled = state.busy;
                control.addEventListener("click", () => {
                    if (state.busy) return;
                    popup.hidePopover();
                    trigger.focus();
                    if (action === "edit") state.openSource?.(collection.schema, 1);
                    else void deleteSubformat(root, state, select, collection);
                });
                row.append(control);
            }
        }
        popup.append(row);
    }
    mountSubformatMenu(trigger, popup);
};

const deleteSubformat = async (
    root: HTMLElement,
    state: State,
    select: HTMLSelectElement,
    collection: SubformatCollection,
): Promise<void> => {
    state.busy = true;
    try {
        if (
            !(await confirmDialog(
                t(
                    "Delete subformat {ext} and its sidebar page? Records and schema files will be kept.",
                    {
                        ext: collection.ext,
                    },
                ),
                t("Delete"),
                true,
            ))
        )
            return;
        const { ext, format, schema, icon, layouts, files } = collection;
        const response = await state.fetch("/api/subformat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                action: "delete",
                ext,
                base: { ext, format, schema, icon, layouts, files },
            }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
        state.collections = state.collections.filter((item) => item !== collection);
        state.views.delete(ext);
        state.parameterOrders.delete(ext);
        state.hiddenFields.delete(ext);
        state.filters.delete(ext);
        for (const option of [...select.options]) {
            if (option.value === ext) option.remove();
        }
        if (!state.collections.some((item) => item.ext === select.value))
            select.value = state.collections[0]?.ext ?? "";
        document.dispatchEvent(
            new CustomEvent("docs:subformat-saved", {
                detail: { file: result.file, workspace: state.workspace },
            }),
        );
        document.dispatchEvent(new Event("docs:files-changed"));
    } catch (error) {
        showSubformatError(error);
    } finally {
        state.busy = false;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        root.querySelector<HTMLElement>("[data-subformat-trigger]")?.focus();
    }
};

const positionSubformatMenu = (trigger: HTMLElement, popup: HTMLElement): void => {
    const rect = trigger.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    const above = below < 240 && rect.top > below;
    Object.assign(popup.style, {
        left: `${Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8))}px`,
        maxHeight: `${Math.max(80, Math.min(360, (above ? rect.top : below) - 12))}px`,
        top: above ? "auto" : `${rect.bottom + 4}px`,
        bottom: above ? `${innerHeight - rect.top + 4}px` : "auto",
    });
};
const mountSubformatMenu = (
    trigger: HTMLButtonElement,
    popup: HTMLElement,
    onToggle?: (open: boolean) => void,
): void => {
    if (trigger.dataset.mounted) return;
    trigger.dataset.mounted = "true";
    trigger.addEventListener("click", () => {
        if (popup.matches(":popover-open")) {
            popup.hidePopover();
            return;
        }
        popup.showPopover();
        positionSubformatMenu(trigger, popup);
        trigger.setAttribute("aria-expanded", "true");
        (
            popup.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]') ??
            popup.querySelector("button:not(:disabled)")
        )?.focus();
    });
    popup.addEventListener("beforetoggle", (event) => {
        const open = (event as ToggleEvent).newState === "open";
        trigger.setAttribute("aria-expanded", String(open));
        if (popup.isConnected) onToggle?.(open);
    });
    popup.addEventListener("keydown", (event) => {
        if (event.key === "Escape") trigger.focus();
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
            return;
        const options = [...popup.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next =
                event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? options.length - 1
                      : (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) %
                        options.length;
            options[next]?.focus();
        }
    });
};

const addSubformat = (root: HTMLElement, state: State, select: HTMLSelectElement): void => {
    if (state.registrationForm) {
        document.dispatchEvent(
            new CustomEvent("docs:subformat-add", { detail: state.registrationForm }),
        );
        return;
    }
    const form = document.createElement("form");
    state.registrationForm = form;
    forms.add(form);
    form.dataset.workspace = state.workspace;
    form.className = "subformat-create-form";
    form.dataset.subformatRegister = "";
    form.dataset.i18nAriaLabel = "Add subformat";
    form.setAttribute("aria-label", t("Add subformat"));
    form.innerHTML = `<fieldset class="subformat-register-fields"><input name="ext" required placeholder="ext." aria-label="${t("Extension")}" data-i18n-aria-label="Extension" autocomplete="off" spellcheck="false"><label class="subformat-control"><span class="subformat-control-label">format</span><select id="subformat-format" name="format" data-placeholder="format" aria-label="${t("Storage format")}" data-i18n-aria-label="Storage format"><option value="json">json</option><option value="yaml">yaml</option><option value="toml">toml</option></select></label><input name="schema" placeholder="path" aria-label="${t("Schema file (optional)")}" data-i18n-aria-label="Schema file (optional)" autocomplete="off" spellcheck="false"></fieldset><fieldset><label class="subformat-register-icon"><span data-i18n="SVG icon path (optional)">${t("SVG icon path (optional)")}</span><input name="icon" placeholder="icons/example.svg" autocomplete="off" spellcheck="false"></label><textarea name="content" hidden></textarea><div data-subformat-schema-editor></div><div class="subformat-create-actions"><button type="button" data-cancel data-i18n="Cancel">${t("Cancel")}</button><button type="submit" data-i18n="Add subformat">${t("Add subformat")}</button></div></fieldset>`;
    (form.elements.namedItem("content") as HTMLTextAreaElement).value = SUBFORMAT_SCHEMA_TEMPLATE;
    const extension = form.elements.namedItem("ext") as HTMLInputElement;
    const path = form.elements.namedItem("schema") as HTMLInputElement;
    extension.addEventListener("input", () => {
        if (extension.value.trim()) path.placeholder = `${extension.value.trim()}.schema.json`;
        else path.placeholder = "path";
    });
    const dismiss = () => {
        state.registrationForm = undefined;
        forms.delete(form);
        document.dispatchEvent(new CustomEvent("docs:subformat-editor-close", { detail: form }));
        form.remove();
    };
    const clearDraft = bindSubformatDraft(form, subformatDraftKey(state.workspace, "+"), dismiss);
    const close = () => {
        if (state.busy) return;
        clearDraft();
        dismiss();
        (root.querySelector<HTMLElement>("[data-subformat-trigger]") ?? select).focus();
    };
    form.querySelector("[data-cancel]")?.addEventListener("click", close);
    const keydown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            close();
        }
    };
    form.addEventListener("keydown", keydown);
    form.querySelector(".subformat-register-fields")?.addEventListener("keydown", (event) =>
        keydown(event as KeyboardEvent),
    );
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (state.busy) return;
        state.busy = true;
        const fieldsets = [...form.elements].filter(
            (element): element is HTMLFieldSetElement => element instanceof HTMLFieldSetElement,
        );
        const value = (name: string) =>
            (form.elements.namedItem(name) as HTMLInputElement).value.trim();
        for (const fields of fieldsets) fields.disabled = true;
        const schemaEditor = form.querySelector<HTMLElement>("[data-subformat-schema-editor]");
        if (schemaEditor) schemaEditor.inert = true;
        document.querySelector(".subformat-toast")?.remove();
        try {
            const response = await state.fetch("/api/subformat", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    action: "register",
                    ext: value("ext"),
                    format: value("format"),
                    schema: value("schema"),
                    icon: value("icon"),
                    content: (form.elements.namedItem("content") as HTMLTextAreaElement).value,
                }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
            const collection = result.collection as SubformatCollection;
            state.collections.push(collection);
            select.add(new Option(collection.ext, collection.ext), select.options.length - 1);
            select.value = collection.ext;
            clearDraft();
            dismiss();
            state.busy = false;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            state.openSource?.(collection.schema, 1);
        } catch (error) {
            showSubformatError(error);
        } finally {
            state.busy = false;
            for (const fields of fieldsets) fields.disabled = false;
            if (schemaEditor) schemaEditor.inert = false;
        }
    });
    document.dispatchEvent(new CustomEvent("docs:subformat-add", { detail: form }));
    (form.elements.namedItem("ext") as HTMLInputElement).focus();
};

export const restoreSubformatViews = (previous: Element, next: Element): void => {
    const before = previous.querySelector<HTMLElement>("[data-resource-results]");
    const after = next.querySelector<HTMLElement>("[data-resource-results]");
    const from = before && states.get(before);
    const to = after && states.get(after);
    if (from && to && from.workspace === to.workspace) {
        to.views = from.views;
        to.parameterOrders = from.parameterOrders;
        to.hiddenFields = from.hiddenFields;
        to.filters = from.filters;
        to.expanded = from.expanded;
        to.openSetting = from.openSetting;
        if (after?.hasAttribute("data-subformat-page"))
            filterSubformats(after, [], from.openSource);
        const columns = after?.querySelector(".subformat-columns");
        if (columns)
            columns.scrollLeft = before?.querySelector(".subformat-columns")?.scrollLeft ?? 0;
    }
};

const fieldValueHtml = (value: unknown): string =>
    escapeHtml(typeof value === "object" ? JSON.stringify(value, null, 2) : String(value));

const fieldHtml = (title: string, value: unknown): string =>
    `<div><dt>${escapeHtml(title)}</dt><dd>${fieldValueHtml(value)}</dd></div>`;

const recordLink = (file: string, published: boolean): string => {
    const current = workspacePage();
    const route = `/_files/file/${encodeURIComponent(file)}`;
    if (published) {
        const base = document.body.dataset.sourceBase;
        if (base && /^https?:\/\//i.test(base)) return subformatSourcePath(file, base);
        current.hash = route;
        return current.href;
    }
    const url = new URL(clientPath(route), current);
    for (const key of ["lang", "version", "manifest"]) {
        const value = current.searchParams.get(key);
        if (value !== null) url.searchParams.set(key, value);
    }
    return applicationHref(url);
};

const openRecord = async (
    state: State,
    collection: SubformatCollection,
    record: SubformatRecord,
    title: string,
): Promise<void> => {
    if (state.openSource)
        return state.openSource(
            record.file,
            collection.resource ? Number(record.data.line) || 1 : 1,
        );
    if (state.dialogOpen) return;
    state.dialogOpen = true;
    const content = document.createElement("div");
    content.className = "subformat-detail";
    content.innerHTML = `<p class="subformat-detail-path">${escapeHtml(record.file)}</p><dl>${Object.entries(
        record.data,
    )
        .map(([name, value]) =>
            fieldHtml(collection.fields.find((field) => field.name === name)?.title ?? name, value),
        )
        .join("")}</dl>`;
    const preview = state.previews.get(JSON.stringify(record.data));
    if (preview) {
        const element = preview.cloneNode(true) as HTMLElement;
        const source = element.querySelector(":scope > a.resource-source");
        if (source) content.querySelector(".subformat-detail-path")?.replaceChildren(source);
        content.prepend(element);
    }
    try {
        await showDialog(title, content, [{ value: "", label: t("Close") }]);
    } finally {
        state.dialogOpen = false;
    }
};

const readFilterRows = (form: HTMLFormElement): SubformatFilter[] =>
    [...form.querySelectorAll(".subformat-filter-row")].map((row) => [
        (row.querySelector("[data-filter-field]") as HTMLSelectElement).value,
        (row.querySelector("[data-filter-value]") as HTMLInputElement).value,
        (row.querySelector("[data-filter-operator]") as HTMLSelectElement)
            .value as SubformatFilterOperator,
    ]);

const render = (
    root: HTMLElement,
    board: HTMLElement,
    state: State,
    collection: SubformatCollection,
    words: string[],
): void => {
    state.stopDrag?.();
    const embedded = root.hasAttribute("data-subformat-embed");
    const options: SubformatEmbedOptions = JSON.parse(root.dataset.subformatEmbedOptions ?? "{}");
    const scrollLeft = embedded
        ? board.scrollLeft
        : (board.querySelector(".subformat-columns")?.scrollLeft ?? 0);
    const published = !!document.querySelector("template[data-route]");
    const enums = collection.fields.filter((field) => field.enum?.length);
    const view = state.views.get(collection.ext) ?? {
        view: embedded
            ? (options.view ??
              (root.dataset.subformatEmbedView as SubformatEmbedOptions["view"]) ??
              "card")
            : (collection.layouts?.view ?? "card"),
        card_title: options.card_title ?? collection.layouts?.card_title ?? "",
        group_by:
            options.group_by ??
            (embedded ? "" : (collection.layouts?.group_by ?? enums[0]?.name ?? "")),
        sort_by: options.sort_by ?? collection.layouts?.sort_by ?? "",
        sort_order: options.sort_order ?? collection.layouts?.sort_order ?? "asc",
        columns: options.columns ?? 3,
        rows: options.rows ?? 2,
        folder: ".",
        page: 0,
    };
    state.views.set(collection.ext, view);
    if (!enums.some((field) => field.name === view.group_by)) view.group_by = "";
    const grouping =
        view.view === "card" ? enums.find((field) => field.name === view.group_by) : undefined;
    const sortable = collection.fields.filter((field) => field.enum || field.format || field.type);
    if (!sortable.some((field) => field.name === view.sort_by)) view.sort_by = "";
    const sorting = sortable.find((field) => field.name === view.sort_by);
    const titleField = view.card_title;
    const parameterOrder =
        state.parameterOrders.get(collection.ext) ??
        options.fields ??
        collection.fields.map((field) => field.name);
    const orderedFields = [
        ...parameterOrder.flatMap((name) =>
            collection.fields.filter((field) => field.name === name),
        ),
        ...collection.fields.filter((field) => !parameterOrder.includes(field.name)),
    ];
    const hiddenFields =
        state.hiddenFields.get(collection.ext) ??
        new Set(
            collection.fields
                .filter((field) => options.fields && !options.fields.includes(field.name))
                .map((field) => field.name),
        );
    const displayFields = orderedFields.filter((field) => !hiddenFields.has(field.name));
    const recordList = view.view === "list" && !collection.resource;
    const listFields = displayFields.filter((field) => field.name !== titleField);
    const filters = state.filters.get(collection.ext) ?? [];
    const descending = view.sort_order === "desc";
    const filteredRecords = sortSubformatRecords(
        collection.records.filter((record) => {
            const text = `${record.file} ${record.content}`.normalize("NFKC").toLowerCase();
            return (
                words.every((word) => text.includes(word)) &&
                (!collection.resource || inFormatFolder(record.file, view.folder ?? ".")) &&
                matchesSubformatRecord(record, { filters }, collection.fields)
            );
        }),
        sorting,
        descending,
    );
    const pageSize = (view.columns ?? 3) * (view.rows ?? 2);
    const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
    view.page = Math.min(view.page ?? 0, pageCount - 1);
    const records =
        collection.resource && view.view === "grid"
            ? filteredRecords.slice(view.page * pageSize, (view.page + 1) * pageSize)
            : filteredRecords;
    const empty = root.querySelector<HTMLElement>("[data-resource-empty]");
    if (empty) empty.hidden = records.length > 0;
    const count = root.querySelector("[data-resource-count]");
    const paged = collection.resource && view.view === "grid";
    if (count) {
        count.classList.toggle("format-page-count", !!paged);
        count.textContent = paged
            ? `${records.length ? view.page + 1 : 0} / ${records.length ? pageCount : 0}`
            : String(filteredRecords.length);
        if (count instanceof HTMLElement)
            count.title = paged
                ? `${t("Pagination")}: ${count.textContent} · ${view.page * pageSize + (records.length ? 1 : 0)}–${Math.min((view.page + 1) * pageSize, filteredRecords.length)} / ${filteredRecords.length}`
                : "";
    }
    const controls =
        root.querySelector<HTMLElement>(".subformat-controls") ?? document.createElement("div");
    controls.className = "subformat-controls";
    if (embedded) root.querySelector(".subformat-embed-toolbar")?.insertBefore(controls, count);
    else root.querySelector(".resource-toolbar")?.append(controls);
    const openSetting = state.openSetting;
    controls.replaceChildren();
    if (board.parentElement?.classList.contains("format-gallery"))
        board.parentElement.replaceWith(board);
    let settingsHost = controls;
    if (collection.resource) {
        const switcher = document.createElement("div");
        switcher.className = "format-view-switch";
        switcher.setAttribute("role", "group");
        switcher.setAttribute("aria-label", t("View"));
        for (const [key, label, paths] of FORMAT_VIEWS) {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.formatView = key;
            button.title = t(label);
            button.setAttribute("aria-label", t(label));
            button.setAttribute(
                "aria-pressed",
                String(view.view === key || (key === "grid" && view.view === "card")),
            );
            button.innerHTML = formatIcon(paths);
            button.onclick = () => {
                view.view = key;
                render(root, board, state, collection, words);
                controls.querySelector<HTMLElement>(`[data-format-view="${key}"]`)?.focus();
            };
            switcher.append(button);
        }
        const currentView = Math.max(
            0,
            FORMAT_VIEWS.findIndex(([key]) => key === (view.view === "card" ? "grid" : view.view)),
        );
        const cycle = document.createElement("button");
        const currentViewOption = FORMAT_VIEWS[currentView] ?? FORMAT_VIEWS[0];
        cycle.type = "button";
        cycle.className = "format-view-cycle";
        cycle.dataset.formatViewCycle = "";
        cycle.title = `${t("View")}: ${t(currentViewOption[1])}`;
        cycle.setAttribute("aria-label", cycle.title);
        cycle.innerHTML = formatIcon(currentViewOption[2]);
        cycle.onclick = () => {
            view.view = FORMAT_VIEWS[currentView + 1]?.[0] ?? FORMAT_VIEWS[0][0];
            render(root, board, state, collection, words);
            controls.querySelector<HTMLElement>("[data-format-view-cycle]")?.focus();
        };
        switcher.append(cycle);
        controls.append(switcher);
        const display = document.createElement("div");
        display.className = "format-display-settings";
        display.innerHTML = `<button type="button" data-format-display aria-label="${t("Display")}" title="${t("Display")}" aria-haspopup="dialog" aria-expanded="false" aria-controls="format-display-${state.id}">${formatIcon('<path d="M3 6h4m6 0h4M3 14h8m4 0h2"/><circle cx="10" cy="6" r="3"/><circle cx="13" cy="14" r="2"/>')}<span>${t("Display")}</span></button><div class="subformat-picker-menu format-display-fields" id="format-display-${state.id}" popover="auto" role="dialog" aria-label="${t("Display")}"></div>`;
        controls.append(display);
        settingsHost = display.lastElementChild as HTMLElement;
        mountSubformatMenu(display.firstElementChild as HTMLButtonElement, settingsHost, (open) => {
            state.displayOpen = open;
        });
        if (state.displayOpen) settingsHost.showPopover();
    }
    if (!collection.resource && !root.querySelector("[data-subformat-trigger]:not([hidden])")) {
        const schemaLink = document.createElement("a");
        schemaLink.className = "subformat-schema-link";
        schemaLink.href = published
            ? `#${subformatSchemaPath(collection.ext)}`
            : subformatSchemaPath(collection.ext);
        schemaLink.textContent = collection.ext;
        prependSubformatIcon(schemaLink, collection);
        controls.append(schemaLink);
    }
    const settings: {
        key: keyof NonNullable<Subformat["layouts"]>;
        fields: { name: string; title: string }[];
    }[] = [
        {
            key: "view",
            fields: [
                collection.resource
                    ? { name: "grid", title: t("Grid") }
                    : { name: "card", title: t("Cards") },
                { name: "list", title: t("List") },
                ...(embedded ? [{ name: "table", title: t("Table") }] : []),
            ],
        },
        ...(view.view === "table"
            ? []
            : [
                  {
                      key: "card_title" as const,
                      fields: [{ name: "", title: t("File name") }, ...collection.fields],
                  },
              ]),
        ...(enums.length && view.view === "card"
            ? [
                  {
                      key: "group_by" as const,
                      fields: [{ name: "", title: t("No grouping") }, ...enums],
                  },
              ]
            : []),
        { key: "sort_by", fields: [{ name: "", title: t("File name") }, ...sortable] },
        {
            key: "sort_order",
            fields: [
                { name: "asc", title: t(sorting?.format ? "Oldest first" : "Ascending") },
                { name: "desc", title: t(sorting?.format ? "Newest first" : "Descending") },
            ],
        },
    ];
    for (const { key, fields } of settings) {
        if (collection.resource && key === "view") continue;
        const control = document.createElement("div");
        control.className = "subformat-control";
        const label = key === "view" ? t("View") : key.replaceAll("_", " ");
        const id = `subformat-${state.id}-${collection.ext}-${key}`;
        const current = fields.find((field) => field.name === view[key])?.title ?? t("File name");
        control.innerHTML = `<span class="subformat-control-label" id="${id}-label">${label}</span><button type="button" data-subformat-setting="${key}" aria-labelledby="${id}-label ${id}-value" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}-menu"${state.busy ? " disabled" : ""}><span id="${id}-value">${escapeHtml(current)}</span><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></button><div class="subformat-picker-menu subformat-setting-menu" id="${id}-menu" popover="auto" role="menu" aria-label="${label}"></div>`;
        settingsHost.append(control);
        const trigger = control.querySelector("button") as HTMLButtonElement;
        const popup = control.querySelector("[popover]") as HTMLElement;
        const defaultValue =
            collection.layouts?.[key] ??
            (key === "view"
                ? "card"
                : key === "sort_order"
                  ? "asc"
                  : key === "group_by"
                    ? (enums[0]?.name ?? "")
                    : "");
        for (const field of fields) {
            const row = document.createElement("div");
            row.className = "subformat-setting-option";
            row.setAttribute("role", "none");
            const choose = document.createElement("button");
            choose.type = "button";
            choose.tabIndex = -1;
            choose.textContent = field.title;
            choose.dataset.settingValue = field.name;
            choose.setAttribute("role", "menuitemradio");
            choose.setAttribute("aria-checked", String(field.name === view[key]));
            choose.addEventListener("click", () => {
                if (state.busy) return;
                if (key === "sort_order") view.sort_order = field.name as "asc" | "desc";
                else if (key === "view")
                    view.view = field.name as NonNullable<SubformatEmbedOptions["view"]>;
                else view[key] = field.name;
                popup.hidePopover();
                render(root, board, state, collection, words);
                controls.querySelector<HTMLElement>(`[data-subformat-setting="${key}"]`)?.focus();
            });
            row.append(choose);
            if (embedded) {
                popup.append(row);
                continue;
            }
            const editable =
                document.body.classList.contains("edit") &&
                !workspaceConnection(state.workspace)?.readOnly;
            const marker = document.createElement(editable ? "button" : "span");
            marker.className = "subformat-default";
            marker.dataset.defaultValue = field.name;
            marker.dataset.isDefault = String(field.name === defaultValue);
            marker.dataset.layoutChanged = String(
                field.name === defaultValue &&
                    collection.baseLayouts !== undefined &&
                    collection.layouts?.[key] !== collection.baseLayouts[key],
            );
            marker.innerHTML = CHECK_ICON;
            marker.title = t(field.name === defaultValue ? "Default" : "Set as default");
            marker.setAttribute("aria-label", `${marker.title}: ${label} · ${field.title}`);
            if (marker instanceof HTMLButtonElement) {
                marker.type = "button";
                marker.tabIndex = -1;
                marker.setAttribute("role", "menuitem");
                marker.disabled = state.busy || collection.layouts?.[key] === field.name;
                marker.addEventListener("click", async () => {
                    if (state.busy) return;
                    state.busy = true;
                    marker.disabled = true;
                    trigger.disabled = true;
                    try {
                        const response = await state.fetch("/api/subformat", {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({
                                action: "layouts",
                                ext: collection.ext,
                                key,
                                value: field.name,
                                base: collection.layouts?.[key] ?? null,
                            }),
                        });
                        const result = await response.json();
                        if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
                        collection.layouts = { ...collection.layouts, [key]: field.name };
                        document.dispatchEvent(
                            new CustomEvent("docs:subformat-saved", {
                                detail: { file: result.file, workspace: state.workspace },
                            }),
                        );
                    } catch (error) {
                        showSubformatError(error);
                    } finally {
                        state.busy = false;
                        filterSubformats(root, words);
                    }
                });
            }
            row.append(marker);
            popup.append(row);
        }
        mountSubformatMenu(trigger, popup, (open) => {
            if (open) state.openSetting = key;
            else if (state.openSetting === key) state.openSetting = undefined;
        });
        if (openSetting === key && trigger.isConnected) trigger.click();
    }
    if (collection.resource) {
        const folderControl = document.createElement("label");
        folderControl.className = "subformat-control format-folder";
        folderControl.innerHTML = `<span class="subformat-control-label">${t("Folder")}</span><span class="format-folder-icon" aria-hidden="true">${formatIcon(`<path d="${FOLDER_ICON_PATH}"/><path d="m7 10 3 3 3-3"/>`)}</span>`;
        const folders = new Set<string>();
        for (const record of collection.records) {
            const parts = record.file.split("/").slice(0, -1);
            for (let index = 1; index <= parts.length; index++)
                folders.add(parts.slice(0, index).join("/"));
        }
        const folder = document.createElement("select");
        folder.dataset.formatFolder = "";
        folder.setAttribute("aria-label", t("Folder"));
        folder.add(new Option(t("All folders"), "."));
        for (const name of [...folders].sort()) folder.add(new Option(name, name));
        folder.value = view.folder ?? ".";
        folder.title = `${t("Folder")}: ${folder.selectedOptions[0]?.textContent}`;
        folderControl.dataset.active = String(folder.value !== ".");
        folder.onchange = () => {
            view.folder = folder.value;
            view.page = 0;
            render(root, board, state, collection, words);
            controls
                .querySelector<HTMLElement>("[data-format-folder]")
                ?.focus({ preventScroll: true });
        };
        folderControl.append(folder);
        controls.append(folderControl);
        if (view.view === "expand") {
            const label = document.createElement("label");
            label.className = "format-column-count";
            label.textContent = t("Columns");
            const select = document.createElement("select");
            select.dataset.formatColumns = "";
            for (let count = 1; count <= 12; count++)
                select.add(new Option(String(count), String(count)));
            select.value = String(view.columns ?? 3);
            select.onchange = () => {
                view.columns = Number(select.value);
                render(root, board, state, collection, words);
                controls.querySelector<HTMLElement>("[data-format-columns]")?.focus();
            };
            label.append(select);
            controls.append(label);
        }
        if (view.view === "grid") {
            const layout = document.createElement("div");
            layout.className = "format-layout";
            layout.innerHTML = `<button type="button" data-format-layout aria-label="${t("Grid layout")}: ${view.columns} × ${view.rows}" title="${t("Grid layout")}: ${view.columns} × ${view.rows}" aria-haspopup="dialog" aria-expanded="false" aria-controls="format-layout-${state.id}"><span class="format-layout-count">${view.columns}×${view.rows}</span>${formatGridHtml(view.columns ?? 3, view.rows ?? 2)}</button><div class="subformat-picker-menu format-layout-popover" id="format-layout-${state.id}" popover="auto" role="dialog" aria-label="${t("Grid layout")}"><fieldset class="format-grid-size"><legend><output aria-live="polite"></output></legend><button type="button" data-format-grid-resize aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" title="${t("Drag or use arrow keys to resize the grid")}"></button></fieldset></div>`;
            controls.append(layout);
            const trigger = layout.querySelector("button") as HTMLButtonElement;
            const popup = layout.querySelector("[popover]") as HTMLElement;
            const resize = layout.querySelector("[data-format-grid-resize]") as HTMLButtonElement;
            const size = layout.querySelector("output") as HTMLOutputElement;
            let columns = view.columns ?? 3;
            let rows = view.rows ?? 2;
            const draw = () => {
                size.textContent = `${columns} × ${rows}`;
                resize.setAttribute(
                    "aria-label",
                    `${t("Columns")}: ${columns}, ${t("Rows")}: ${rows}`,
                );
                resize.innerHTML = formatGridHtml(columns, rows, true);
            };
            const apply = () => {
                if (columns === view.columns && rows === view.rows) return;
                view.columns = columns;
                view.rows = rows;
                view.page = 0;
                popup.hidePopover();
                render(root, board, state, collection, words);
                controls.querySelector<HTMLButtonElement>("[data-format-layout]")?.click();
                controls.querySelector<HTMLElement>("[data-format-grid-resize]")?.focus();
            };
            let drag:
                | { id: number; x: number; y: number; columns: number; rows: number }
                | undefined;
            const finish = (commit: boolean) => {
                if (!drag) return;
                const { id } = drag;
                drag = undefined;
                if (resize.hasPointerCapture(id)) resize.releasePointerCapture(id);
                if (commit) apply();
                else {
                    columns = view.columns ?? 3;
                    rows = view.rows ?? 2;
                    draw();
                }
            };
            resize.onpointerdown = (event) => {
                if (drag || event.button !== 0) return;
                event.preventDefault();
                resize.focus();
                drag = { id: event.pointerId, x: event.clientX, y: event.clientY, columns, rows };
                resize.setPointerCapture(event.pointerId);
            };
            resize.onpointermove = (event) => {
                if (!drag || event.pointerId !== drag.id) return;
                if (!event.buttons) return finish(false);
                columns = Math.min(
                    12,
                    Math.max(1, drag.columns + Math.round((event.clientX - drag.x) / 16)),
                );
                rows = Math.min(
                    12,
                    Math.max(1, drag.rows + Math.round((event.clientY - drag.y) / 16)),
                );
                draw();
            };
            resize.onpointerup = (event) => {
                if (event.pointerId === drag?.id) finish(true);
            };
            resize.onpointercancel = resize.onlostpointercapture = () => finish(false);
            resize.onkeydown = (event) => {
                if (event.key === "Escape") return finish(false);
                if (!event.key.startsWith("Arrow")) return;
                event.preventDefault();
                event.stopPropagation();
                columns = Math.min(
                    12,
                    Math.max(
                        1,
                        columns +
                            (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0),
                    ),
                );
                rows = Math.min(
                    12,
                    Math.max(
                        1,
                        rows + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0),
                    ),
                );
                draw();
                apply();
            };
            draw();
            mountSubformatMenu(trigger, popup);
            const paging = document.createElement("div");
            paging.className = "format-gallery";
            board.before(paging);
            paging.append(board);
            for (const direction of [-1, 1]) {
                const button = document.createElement("button");
                button.type = "button";
                button.dataset.formatPage = String(direction);
                button.title = t(direction < 0 ? "Previous" : "Next");
                button.setAttribute("aria-label", button.title);
                button.innerHTML = formatIcon(
                    direction < 0 ? '<path d="m12 5-5 5 5 5"/>' : '<path d="m8 5 5 5-5 5"/>',
                );
                button.disabled = direction < 0 ? view.page === 0 : view.page === pageCount - 1;
                button.onclick = () => {
                    view.page = (view.page ?? 0) + direction;
                    render(root, board, state, collection, words);
                    board.scrollTo({ top: 0, left: 0 });
                    const next =
                        root.querySelector<HTMLButtonElement>(
                            `[data-format-page="${direction}"]:enabled`,
                        ) ?? root.querySelector<HTMLButtonElement>("[data-format-page]:enabled");
                    (next ?? board).focus({ preventScroll: true });
                };
                if (direction < 0) paging.prepend(button);
                else paging.append(button);
            }
        }
    }

    if (view.view === "list" || view.view === "table") {
        const parameters = orderedFields.filter(
            (field) => view.view === "table" || field.name !== titleField,
        );
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.textContent = t("Fields");
        if (collection.resource) {
            trigger.innerHTML = `${formatIcon(FORMAT_VIEWS[3][2])}<span class="format-control-text">${t("Fields")}</span>`;
            trigger.title = t("Fields");
            trigger.setAttribute("aria-label", t("Fields"));
        }
        trigger.dataset.subformatParameters = "";
        trigger.disabled = state.busy || !parameters.length;
        trigger.setAttribute("aria-haspopup", "menu");
        trigger.setAttribute("aria-expanded", "false");
        const popup = document.createElement("div");
        popup.id = `subformat-${state.id}-parameters`;
        popup.className = "subformat-picker-menu subformat-setting-menu";
        popup.setAttribute("popover", "auto");
        popup.setAttribute("role", "menu");
        popup.setAttribute("aria-label", t("Fields"));
        trigger.setAttribute("aria-controls", popup.id);
        controls.append(trigger, popup);
        for (const [index, field] of parameters.entries()) {
            const row = document.createElement("div");
            row.className = "subformat-setting-option subformat-parameter-option";
            row.setAttribute("role", "none");
            const label = document.createElement("button");
            label.type = "button";
            label.tabIndex = -1;
            label.className = "subformat-field-toggle";
            label.dataset.subformatField = field.name;
            label.setAttribute("role", "menuitemcheckbox");
            label.setAttribute("aria-checked", String(!hiddenFields.has(field.name)));
            label.disabled = state.busy;
            label.textContent = field.title;
            label.insertAdjacentHTML("beforeend", CHECK_ICON);
            label.addEventListener("click", () => {
                if (hiddenFields.has(field.name)) hiddenFields.delete(field.name);
                else hiddenFields.add(field.name);
                state.hiddenFields.set(collection.ext, hiddenFields);
                const scrollTop = popup.scrollTop;
                render(root, board, state, collection, words);
                const next = controls.querySelector<HTMLElement>(`#${popup.id}`);
                if (next) next.scrollTop = scrollTop;
                controls
                    .querySelector<HTMLElement>(
                        `[data-subformat-field="${CSS.escape(field.name)}"]`,
                    )
                    ?.focus({ preventScroll: true });
            });
            row.append(label);
            for (const direction of [-1, 1]) {
                const button = document.createElement("button");
                button.type = "button";
                button.tabIndex = -1;
                button.dataset.parameter = field.name;
                button.dataset.move = direction < 0 ? "up" : "down";
                button.setAttribute("role", "menuitem");
                button.title = `${t(direction < 0 ? "Move up" : "Move down")}: ${field.title}`;
                button.setAttribute("aria-label", button.title);
                button.disabled = state.busy || !parameters[index + direction];
                button.innerHTML = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="${direction < 0 ? "m5 12 5-5 5 5" : "m5 8 5 5 5-5"}"/></svg>`;
                button.addEventListener("click", () => {
                    const neighbor = parameters[index + direction];
                    if (state.busy || !neighbor) return;
                    const names = orderedFields.map((item) => item.name);
                    const from = names.indexOf(field.name);
                    const to = names.indexOf(neighbor.name);
                    names[from] = neighbor.name;
                    names[to] = field.name;
                    state.parameterOrders.set(collection.ext, names);
                    const scrollTop = popup.scrollTop;
                    render(root, board, state, collection, words);
                    const next = controls.querySelector<HTMLElement>(`#${popup.id}`);
                    if (next) {
                        next.scrollTop = scrollTop;
                        const selector = `[data-parameter="${CSS.escape(field.name)}"]`;
                        (
                            next.querySelector<HTMLButtonElement>(
                                `${selector}[data-move="${button.dataset.move}"]:not(:disabled)`,
                            ) ?? next.querySelector<HTMLButtonElement>(`${selector}:not(:disabled)`)
                        )?.focus({ preventScroll: true });
                    }
                });
                row.append(button);
            }
            popup.append(row);
        }
        mountSubformatMenu(trigger, popup, (open) => {
            if (open) state.openSetting = "parameters";
            else if (state.openSetting === "parameters") state.openSetting = undefined;
        });
        if (openSetting === "parameters" && trigger.isConnected && !trigger.disabled)
            trigger.click();
    }
    const filterButton = document.createElement("button");
    filterButton.type = "button";
    filterButton.dataset.subformatFilters = "";
    filterButton.textContent = `${t("Filters")}${filters.length ? ` (${filters.length})` : ""}`;
    if (collection.resource) {
        filterButton.innerHTML = `${formatIcon('<path d="M3 5h14l-5 6v5l-4 2v-7Z"/>')}<span class="format-control-text">${t("Filters")}</span>${filters.length ? `<span class="format-filter-count">${filters.length}</span>` : ""}`;
        filterButton.title = t("Filters");
        filterButton.setAttribute(
            "aria-label",
            `${t("Filters")}${filters.length ? ` (${filters.length})` : ""}`,
        );
        filterButton.setAttribute("aria-haspopup", "dialog");
    }
    filterButton.disabled = state.busy || !collection.fields.length;
    filterButton.setAttribute("aria-expanded", String(openSetting === "filters"));
    filterButton.setAttribute("aria-controls", `subformat-${state.id}-filters`);
    filterButton.addEventListener("click", () => {
        state.openSetting = state.openSetting === "filters" ? undefined : "filters";
        render(root, board, state, collection, words);
        (
            root.querySelector<HTMLElement>("[data-filter-field]") ??
            controls.querySelector<HTMLElement>("[data-subformat-filters]")
        )?.focus();
    });
    controls.append(filterButton);
    const displayPopup = controls.querySelector<HTMLElement>(".format-display-fields:popover-open");
    if (displayPopup)
        positionSubformatMenu(
            controls.querySelector<HTMLElement>("[data-format-display]") as HTMLElement,
            displayPopup,
        );
    const previousFilters = root.querySelector<HTMLFormElement>(":scope > .subformat-filters");
    previousFilters?.remove();
    if (openSetting === "filters") {
        const form = document.createElement("form");
        form.dataset.collection = collection.ext;
        form.id = `subformat-${state.id}-filters`;
        form.className = "subformat-filters";
        form.setAttribute("aria-label", t("Filters"));
        form.innerHTML = `<p>${t("Match all conditions")}</p><div data-filter-rows></div><div class="subformat-filter-actions"><button type="button" data-filter-add>${t("Add filter")}</button><button type="submit">${t("Apply filters")}</button><button type="button" data-filter-clear>${t("Clear")}</button></div><p class="err" role="alert"></p>`;
        root.insertBefore(
            form,
            board.parentElement?.classList.contains("format-gallery") ? board.parentElement : board,
        );
        const rows = form.querySelector("[data-filter-rows]") as HTMLElement;
        const add = form.querySelector("[data-filter-add]") as HTMLButtonElement;
        const addRow = ([name, value, operator = "eq"]: SubformatFilter): void => {
            const row = document.createElement("div");
            row.className = "subformat-filter-row";
            row.innerHTML = `<label>${t("Field")}<select data-filter-field></select></label><label>${t("Operator")}<select data-filter-operator></select></label><label>${t("Value")}<input data-filter-value></label><button type="button" data-filter-remove>${t("Remove filter")}</button>`;
            const field = row.querySelector("[data-filter-field]") as HTMLSelectElement;
            const operation = row.querySelector("[data-filter-operator]") as HTMLSelectElement;
            const input = row.querySelector("input") as HTMLInputElement;
            for (const item of collection.fields) field.add(new Option(item.title, item.name));
            field.value = name;
            input.value = value;
            const operators = (): void => {
                const selected = collection.fields.find((item) => item.name === field.value);
                operation.replaceChildren();
                if (selected)
                    for (const key of subformatFilterOperators(selected))
                        operation.add(new Option(t(SUBFORMAT_FILTER_OPERATORS[key]), key));
            };
            const hint = (): void => {
                input.placeholder =
                    operation.value === "in"
                        ? t("Comma-separated values")
                        : operation.value === "empty"
                          ? "true / false"
                          : "";
            };
            operators();
            operation.value = operator;
            hint();
            field.addEventListener("change", () => {
                operators();
                hint();
            });
            operation.addEventListener("change", hint);
            row.querySelector("[data-filter-remove]")?.addEventListener("click", () => {
                row.remove();
                add.focus();
            });
            rows.append(row);
        };
        // Keep unapplied values when refreshing the controls in another language.
        const draft =
            previousFilters?.dataset.collection === collection.ext
                ? readFilterRows(previousFilters)
                : filters;
        for (const filter of draft) addRow(filter);
        add.addEventListener("click", () => {
            const field = collection.fields[0];
            if (!field) return;
            addRow([field.name, ""]);
            rows.lastElementChild?.querySelector<HTMLElement>("select")?.focus();
        });
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            const next = readFilterRows(form);
            try {
                validateSubformatOptions({ filters: next }, collection.fields);
                state.filters.set(collection.ext, next);
                state.openSetting = undefined;
                render(root, board, state, collection, words);
                controls.querySelector<HTMLElement>("[data-subformat-filters]")?.focus();
            } catch (error) {
                const status = form.querySelector("[role=alert]") as HTMLElement;
                status.textContent = error instanceof Error ? error.message : String(error);
            }
        });
        form.querySelector("[data-filter-clear]")?.addEventListener("click", () => {
            state.filters.delete(collection.ext);
            state.openSetting = undefined;
            render(root, board, state, collection, words);
            controls.querySelector<HTMLElement>("[data-subformat-filters]")?.focus();
        });
        if (collection.resource) {
            form.classList.add("subformat-picker-menu", "format-filter-popover");
            form.popover = "auto";
            form.setAttribute("role", "dialog");
            form.addEventListener("beforetoggle", (event) => {
                if ((event as ToggleEvent).newState === "closed" && form.isConnected) {
                    state.openSetting = undefined;
                    filterButton.setAttribute("aria-expanded", "false");
                }
            });
            form.addEventListener("keydown", (event) => {
                if (event.key === "Escape") filterButton.focus();
            });
            form.showPopover();
            positionSubformatMenu(filterButton, form);
        }
    }
    if (
        !embedded &&
        state.openSource &&
        document.body.classList.contains("edit") &&
        !workspaceConnection(state.workspace)?.readOnly
    ) {
        const icon = document.createElement("button");
        icon.type = "button";
        icon.dataset.subformatIcon = "";
        icon.textContent = t("SVG icon");
        icon.disabled = state.busy;
        icon.setAttribute("aria-expanded", String(state.iconForm?.dataset.ext === collection.ext));
        controls.append(icon);
        icon.addEventListener("click", () => {
            if (state.busy) return;
            if (state.iconForm?.dataset.ext === collection.ext) {
                state.iconForm = undefined;
                render(root, board, state, collection, words);
                controls.querySelector<HTMLElement>("[data-subformat-icon]")?.focus();
                return;
            }
            const form = document.createElement("form");
            state.iconForm = form;
            form.className = "subformat-icon-form";
            form.dataset.ext = collection.ext;
            form.innerHTML = `<fieldset><label><span data-i18n="SVG icon path">${t("SVG icon path")}</span><input name="icon" placeholder="icons/${escapeHtml(collection.ext)}.svg" autocomplete="off" spellcheck="false"></label><p data-i18n="Leave empty to remove. New Pages entries copy this path; existing pages keep their own icon.">${t("Leave empty to remove. New Pages entries copy this path; existing pages keep their own icon.")}</p><div class="subformat-create-actions"><button type="button" data-cancel data-i18n="Cancel">${t("Cancel")}</button><button type="submit" data-i18n="Save">${t("Save")}</button></div></fieldset>`;
            const input = form.elements.namedItem("icon") as HTMLInputElement;
            input.value = collection.icon ?? "";
            const base = collection.icon ?? null;
            form.querySelector("[data-cancel]")?.addEventListener("click", () => {
                controls.querySelector<HTMLButtonElement>("[data-subformat-icon]")?.click();
            });
            form.addEventListener("submit", async (event) => {
                event.preventDefault();
                if (state.busy) return;
                state.busy = true;
                const fields = form.querySelector("fieldset") as HTMLFieldSetElement;
                fields.disabled = true;
                try {
                    const response = await state.fetch("/api/subformat", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({
                            action: "icon",
                            ext: collection.ext,
                            value: input.value.trim(),
                            base,
                        }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
                    collection.icon = result.icon;
                    collection.iconSvg = result.iconSvg;
                    state.iconForm = undefined;
                    document.dispatchEvent(
                        new CustomEvent("docs:subformat-saved", {
                            detail: { file: result.file, workspace: state.workspace },
                        }),
                    );
                } catch (error) {
                    showSubformatError(error);
                } finally {
                    state.busy = false;
                    fields.disabled = false;
                    filterSubformats(root, words);
                    (
                        state.iconForm?.querySelector("input") ??
                        controls.querySelector<HTMLElement>("[data-subformat-icon]")
                    )?.focus();
                }
            });
            render(root, board, state, collection, words);
            input.focus();
        });
        const create = document.createElement("button");
        create.type = "button";
        create.dataset.subformatCreate = "";
        create.textContent = t("Create");
        create.disabled = state.busy;
        controls.append(create);
        create.addEventListener("click", () => {
            if (state.recordForm) {
                document.dispatchEvent(
                    new CustomEvent("docs:subformat-create", { detail: state.recordForm }),
                );
                return;
            }
            const form = document.createElement("form");
            state.recordForm = form;
            forms.add(form);
            form.dataset.workspace = state.workspace;
            form.className = "subformat-create-form";
            form.dataset.subformatRecord = collection.format;
            form.dataset.recordType = collection.ext;
            form.dataset.i18nAriaLabel = "Create";
            form.setAttribute("aria-label", t("Create"));
            form.innerHTML = `<fieldset class="subformat-register-fields"><input name="file" required aria-label="${t("File path")}" data-i18n-aria-label="File path" autocomplete="off" spellcheck="false"></fieldset><fieldset><textarea name="content" hidden></textarea><div data-subformat-schema-editor></div><div class="subformat-create-actions"><button type="button" data-cancel data-i18n="Cancel">${t("Cancel")}</button><button type="submit" data-i18n="Create">${t("Create")}</button></div></fieldset>`;
            const file = form.elements.namedItem("file") as HTMLInputElement;
            const content = form.elements.namedItem("content") as HTMLTextAreaElement;
            const folder =
                collection.defaultFolder ??
                collection.records[0]?.file.split("/").slice(0, -1).join("/");
            const directory = folder && folder !== "." ? `${folder}/` : "";
            let name = "new";
            for (
                let index = 2;
                collection.records.some(
                    (record) => record.file === `${directory}${name}.${collection.ext}`,
                );
                index++
            )
                name = `new-${index}`;
            file.value = `${directory}${name}.${collection.ext}`;
            content.value = collection.template ?? (collection.format === "json" ? "{}\n" : "");
            const dismiss = () => {
                state.recordForm = undefined;
                forms.delete(form);
                document.dispatchEvent(
                    new CustomEvent("docs:subformat-editor-close", { detail: form }),
                );
                form.remove();
            };
            const clearDraft = bindSubformatDraft(
                form,
                subformatDraftKey(state.workspace, collection.ext),
                dismiss,
            );
            const close = () => {
                if (state.busy) return;
                clearDraft();
                dismiss();
                root.querySelector<HTMLElement>("[data-subformat-create]")?.focus();
            };
            form.querySelector("[data-cancel]")?.addEventListener("click", close);
            const keydown = (event: KeyboardEvent) => {
                if (event.key === "Escape" && !event.defaultPrevented) {
                    event.preventDefault();
                    event.stopPropagation();
                    close();
                }
            };
            form.addEventListener("keydown", keydown);
            form.querySelector(".subformat-register-fields")?.addEventListener("keydown", (event) =>
                keydown(event as KeyboardEvent),
            );
            form.addEventListener("submit", async (event) => {
                event.preventDefault();
                if (state.busy) return;
                const path = file.value.trim();
                document.querySelector(".subformat-toast")?.remove();
                if (!localFile(path) || !path.endsWith(`.${collection.ext}`)) {
                    showSubformatError(new Error(`${t("File path")}: *.${collection.ext}`));
                    file.focus();
                    return;
                }
                state.busy = true;
                create.disabled = true;
                const fields = [...form.elements].filter(
                    (element): element is HTMLFieldSetElement =>
                        element instanceof HTMLFieldSetElement,
                );
                for (const field of fields) field.disabled = true;
                const editor = form.querySelector<HTMLElement>("[data-subformat-schema-editor]");
                if (editor) editor.inert = true;
                try {
                    const response = await state.fetch("/api/subformat", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({
                            action: "create",
                            file: path,
                            content: content.value,
                        }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
                    collection.records.push({
                        file: path,
                        content: result.content,
                        data: result.data,
                        change: "added",
                        references: [],
                    });
                    document.dispatchEvent(
                        new CustomEvent("docs:subformat-saved", {
                            detail: { file: path, workspace: state.workspace },
                        }),
                    );
                    state.busy = false;
                    clearDraft();
                    dismiss();
                    filterSubformats(root, words);
                    state.openSource?.(path, 1);
                } catch (error) {
                    showSubformatError(error);
                } finally {
                    state.busy = false;
                    for (const field of fields) field.disabled = false;
                    if (editor) editor.inert = false;
                    create.disabled = false;
                }
            });
            document.dispatchEvent(new CustomEvent("docs:subformat-create", { detail: form }));
            file.focus();
            file.select();
        });
    }
    if (state.iconForm?.dataset.ext === collection.ext) controls.append(state.iconForm);
    board.setAttribute("aria-busy", String(state.busy));
    board.dataset.subformatView = view.view;
    if (view.view === "table") {
        board.innerHTML = subformatTableHtml(
            { ...collection, fields: displayFields, records },
            root.getAttribute("aria-label") ?? collection.ext,
        );
        for (const button of board.querySelectorAll<HTMLButtonElement>("[data-subformat-record]")) {
            if (state.openSource) button.removeAttribute("aria-haspopup");
            button.addEventListener("click", (event) => {
                if (event.detail === 0) button.focus({ preventScroll: true });
                const record = records[Number(button.dataset.subformatRecord)];
                if (record) void openRecord(state, collection, record, record.file);
            });
        }
        return;
    }
    board.innerHTML = '<div class="subformat-columns"></div>';
    let previewId = 0;
    const columns = board.querySelector(".subformat-columns") as HTMLElement;
    const writable =
        !embedded &&
        !!state.openSource &&
        document.body.classList.contains("edit") &&
        !workspaceConnection(state.workspace)?.readOnly &&
        !grouping?.readOnly;
    const editable =
        !embedded &&
        !!state.openSource &&
        document.body.classList.contains("edit") &&
        !workspaceConnection(state.workspace)?.readOnly;
    const refresh = (): void => {
        const query = root.querySelector<HTMLInputElement>("[data-resource-search]")?.value ?? "";
        filterSubformats(
            root,
            query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean),
        );
    };
    /** Save one pulldown value; unlike `move`, the card stays in its column. */
    const setField = async (record: SubformatRecord, field: string, value: unknown) => {
        if (state.busy || !editable || record.data[field] === value) return;
        state.busy = true;
        try {
            const response = await state.fetch("/api/subformat", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ file: record.file, base: record.content, field, value }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
            record.content = result.content;
            record.data = result.data;
            record.change = record.change === "added" ? "added" : "modified";
            document.dispatchEvent(
                new CustomEvent("docs:subformat-saved", {
                    detail: { file: record.file, workspace: state.workspace },
                }),
            );
        } catch (error) {
            showSubformatError(error);
        } finally {
            state.busy = false;
            refresh();
        }
    };
    const dropAreas = new Map<unknown, HTMLElement>();
    const move = async (record: SubformatRecord, value: unknown): Promise<void> => {
        if (state.busy || !grouping || !writable || record.data[grouping.name] === value) return;
        const card = board.querySelector<HTMLElement>(
            `[data-record-file="${CSS.escape(record.file)}"]`,
        );
        const target = dropAreas.get(value);
        if (!card || !target) return;
        const positions = cardPositions(board);
        const preview = board.querySelector<HTMLElement>(".subformat-drag-preview");
        if (preview && !preview.hidden) positions.set(card, preview.getBoundingClientRect());
        state.busy = true;
        document.querySelector(".subformat-toast")?.remove();
        state.stopDrag?.();
        board.setAttribute("aria-busy", "true");
        for (const control of root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
            ".subformat-controls button, .subformat-card select",
        ))
            control.disabled = true;
        const moved = { ...record, data: { ...record.data, [grouping.name]: value } };
        const ordered = sortSubformatRecords(
            records
                .map((item) => (item === record ? moved : item))
                .filter((item) => item.data[grouping.name] === value),
            sorting,
            descending,
        );
        const next = ordered[ordered.indexOf(moved) + 1];
        target.insertBefore(
            card,
            next ? target.querySelector(`[data-record-file="${CSS.escape(next.file)}"]`) : null,
        );
        const settling = settleCards(positions);
        try {
            const response = await state.fetch("/api/subformat", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    file: record.file,
                    base: record.content,
                    field: grouping.name,
                    value,
                }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(t(result.error ?? "Save failed"));
            record.content = result.content;
            record.data = result.data;
            record.change = record.change === "added" ? "added" : "modified";
            document.dispatchEvent(
                new CustomEvent("docs:subformat-saved", {
                    detail: { file: record.file, workspace: state.workspace },
                }),
            );
        } catch (error) {
            showSubformatError(error);
        } finally {
            await settling;
            const before = new Map(
                [...cardPositions(board)].map(([card, rect]) => [card.dataset.recordFile, rect]),
            );
            state.busy = false;
            const query =
                root.querySelector<HTMLInputElement>("[data-resource-search]")?.value ?? "";
            filterSubformats(
                root,
                query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean),
            );
            void settleCards(
                new Map(
                    [...cardPositions(board)].map(([card, rect]) => [
                        card,
                        before.get(card.dataset.recordFile) ?? rect,
                    ]),
                ),
            );
            if (document.activeElement === document.body) {
                const card = board.querySelector(`[data-record-file="${CSS.escape(record.file)}"]`);
                (
                    card?.querySelector<HTMLElement>(
                        ".subformat-card-details:not([hidden]) select",
                    ) ?? card?.querySelector<HTMLElement>(".subformat-card-open")
                )?.focus({ preventScroll: true });
            }
        }
    };
    const groups = grouping ? [...(grouping.enum ?? []), undefined] : [undefined];
    for (const value of groups) {
        const matches = grouping
            ? records.filter((record) => record.data[grouping.name] === value)
            : records;
        if (grouping && value === undefined && !matches.length) continue;
        const column = document.createElement("section");
        column.className = "subformat-column";
        const label = grouping
            ? value === undefined
                ? t("Unassigned")
                : String(value)
            : t("Records");
        column.setAttribute("aria-label", label);
        if ((!embedded || grouping) && view.view !== "list")
            column.innerHTML = `<h2>${escapeHtml(label)} <span class="subformat-count">${countHtml(matches)}</span></h2>`;
        const cards: HTMLElement = document.createElement(recordList ? "table" : "div");
        cards.className = "subformat-cards";
        if (cards instanceof HTMLTableElement) {
            cards.classList.add("subformat-list-table");
            cards.setAttribute("aria-label", collection.ext);
            const title = collection.fields.find((field) => field.name === titleField);
            const headers = [
                title?.title ?? t("File name"),
                ...listFields.map((field) => field.title),
                t("Actions"),
            ];
            cards.createTHead().insertRow().innerHTML = headers
                .map((label) => `<th scope="col">${escapeHtml(label)}</th>`)
                .join("");
            if (!embedded) {
                columns.tabIndex = 0;
                columns.setAttribute("role", "region");
                columns.setAttribute("aria-label", label);
            }
        }
        if (view.view === "grid" || view.view === "expand")
            cards.style.setProperty("--format-columns", String(view.columns ?? 3));
        if (view.view === "list" && !recordList) cards.setAttribute("role", "list");
        column.append(cards);
        dropAreas.set(value, cards);
        if (writable && value !== undefined) {
            cards.addEventListener("dragover", (event) => {
                const record = collection.records.find((item) => item.file === state.dragging);
                if (state.busy || !grouping || !record) return;
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
                cards.classList.toggle("is-drop-target", record.data[grouping.name] !== value);
            });
            cards.addEventListener("drop", (event) => {
                event.preventDefault();
                cards.classList.remove("is-drop-target");
                const record = collection.records.find((record) => record.file === state.dragging);
                if (record) void move(record, value);
            });
        }
        for (const record of matches) {
            const recordKey = collection.resource ? JSON.stringify(record.data) : record.file;
            const card: HTMLElement = document.createElement(recordList ? "tbody" : "article");
            card.className = "subformat-card";
            const gallery = collection.resource && view.view !== "list";
            if (gallery) card.classList.add("format-card");
            if (view.view === "list") {
                card.classList.add("subformat-list-record");
                if (!recordList) card.setAttribute("role", "listitem");
            }
            card.dataset.recordFile = record.file;
            if (record.change) card.dataset.recordChange = record.change;
            const titleValue =
                titleField && Object.hasOwn(record.data, titleField)
                    ? record.data[titleField]
                    : undefined;
            const title =
                titleValue == null
                    ? (record.file.split("/").at(-1) ?? record.file)
                    : typeof titleValue === "object"
                      ? JSON.stringify(titleValue)
                      : String(titleValue);
            const fields = displayFields.filter(
                (field) =>
                    field !== grouping &&
                    field.name !== titleField &&
                    (!gallery || !["format", "folder"].includes(field.name)) &&
                    Object.hasOwn(record.data, field.name),
            );
            const pulldowns = editable
                ? displayFields.filter(
                      (field) =>
                          field !== grouping &&
                          field.name !== titleField &&
                          !field.readOnly &&
                          (field.enum?.length || field.options?.length),
                  )
                : [];
            const summary =
                view.view === "list"
                    ? fields
                    : fields
                          .filter((field) => typeof record.data[field.name] !== "object")
                          .sort((a, b) => Number(!!b.format) - Number(!!a.format))
                          .slice(0, 3);
            const detailFieldsHtml = `<dl>${fields
                .filter((field) => !pulldowns.includes(field))
                .map((field) => fieldHtml(field.title, record.data[field.name]))
                .join("")}</dl>`;
            const viewerBody = recordList
                ? detailFieldsHtml
                : gallery
                  ? ""
                  : `<dl class="subformat-card-meta">${summary.map((field) => fieldHtml(field.title, record.data[field.name])).join("")}</dl>`;
            const viewerHtml =
                !collection.resource && !published
                    ? fileViewHtml(
                          { file: record.file, source: record.content, record: true },
                          viewerBody,
                          document.body.hasAttribute("data-minimum"),
                      )
                    : viewerBody;
            const expanded = state.expanded.has(recordKey) && (!gallery || fields.length > 0);
            const detailsId = `subformat-${state.id}-details-${encodeURIComponent(recordKey)}`;
            const references = record.references ?? [];
            const referencesId = `subformat-${state.id}-references-${encodeURIComponent(recordKey)}`;
            const links = references
                .map(
                    ({ file, line, href }) =>
                        `<li><a href="${escapeHtml(href ? `${published ? "#" : ""}${href}` : `/_files/file/${encodeURIComponent(file)}#L${line}`)}" data-resource-source="${escapeHtml(file)}" data-resource-line="${line}" draggable="false"><span>${escapeHtml(file)}</span><span>L${line}</span></a></li>`,
                )
                .join("");
            const actions = `<div class="subformat-card-tools"><span class="subformat-card-file">${escapeHtml(record.file.split("/").at(-1) ?? record.file)}</span><button type="button" class="subformat-card-toggle" aria-expanded="${expanded}" aria-controls="${detailsId}" aria-label="${t(expanded ? "Collapse card" : "Expand card")}"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></button><button type="button" class="subformat-card-references" popovertarget="${referencesId}" aria-label="${escapeHtml(`${t("references")}: ${references.length}`)}"${references.length ? "" : " disabled"}><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 2h8l4 4v12H4zM12 2v4h4M7 10h6M7 13h6"/></svg>${references.length}</button><button type="button" class="subformat-card-copy" aria-label="${t(collection.resource ? "Copy path" : "Copy link")}"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m8 12 4-4m-5 2L5 12a3 3 0 0 0 4 4l2-2m-2-8 2-2a3 3 0 0 1 4 4l-2 2"/></svg>${CHECK_ICON}</button></div><div id="${referencesId}" class="subformat-reference-list" popover="auto" aria-label="${t("references")}"><ul>${links}</ul></div>`;
            const open = `<button type="button" class="subformat-card-open"${state.openSource ? "" : ' aria-haspopup="dialog"'}>${escapeHtml(title)}</button>`;
            const detailHtml = `<div class="subformat-card-details" id="${detailsId}"${expanded ? "" : " hidden"}>${recordList ? viewerHtml : detailFieldsHtml}</div>`;
            if (recordList) {
                const cells = listFields
                    .map(({ name }) => {
                        const value = Object.hasOwn(record.data, name)
                            ? fieldValueHtml(record.data[name])
                            : "";
                        return `<td class="subformat-list-value"><span>${value}</span></td>`;
                    })
                    .join("");
                card.innerHTML = `<tr><th scope="row">${open}</th>${cells}<td>${actions}</td></tr><tr class="subformat-list-expanded"><td colspan="${listFields.length + 2}">${detailHtml}</td></tr>`;
            } else {
                card.innerHTML = `${actions}<h3>${open}</h3>${viewerHtml}${detailHtml}`;
            }
            const copy = card.querySelector(".subformat-card-copy") as HTMLButtonElement;
            const tools = card.querySelector(".subformat-card-tools") as HTMLElement;
            let heading = card.querySelector("h3, th[scope=row]") as HTMLElement;
            if (gallery) {
                const header = document.createElement("header");
                header.className = "format-card-header";
                const format = document.createElement("span");
                format.className = "format-card-format";
                format.textContent = String(record.data.format);
                tools.querySelector(".subformat-card-file")?.remove();
                header.append(heading, format, tools);
                card.prepend(header);
                heading
                    .querySelector<HTMLElement>(".subformat-card-open")
                    ?.setAttribute("title", record.file);
                heading = header;
            }
            const preview = state.previews.get(JSON.stringify(record.data));
            if (preview) {
                const element = preview.cloneNode(true) as HTMLElement;
                element.className = "format-preview";
                if (view.view === "list") {
                    card.classList.add("format-list-record");
                    element.classList.add("format-list-preview");
                    element.inert = true;
                    for (const video of element.querySelectorAll("video")) {
                        video.controls = false;
                    }
                }
                if (collection.resource) {
                    const link = element.querySelector(
                        ":scope > a.resource-source:not(:only-child)",
                    );
                    if (link) card.querySelector(".subformat-card-details")?.append(link);
                    for (const source of element.querySelectorAll<HTMLElement>(
                        ".downloadable-resource",
                    )) {
                        const actions = source.querySelector(":scope > .resource-download-tools");
                        if (!actions) continue;
                        source.id = `format-${state.id}-preview-${++previewId}`;
                        const expand = actions.querySelector<HTMLElement>("[data-resource-expand]");
                        if (expand) {
                            expand.dataset.resourceExpand = source.id;
                            expand.setAttribute("aria-controls", source.id);
                        }
                        actions
                            .querySelector("[data-resource-open-tab]")
                            ?.setAttribute("aria-controls", source.id);
                        tools.append(...actions.children);
                        actions.remove();
                    }
                    for (const download of element.querySelectorAll(
                        ".codeblk-head > [data-resource-download]",
                    ))
                        tools.append(download);
                }
                heading.after(element);
            }
            if (
                !collection.resource &&
                (document.body.classList.contains("edit") ||
                    document.body.dataset.download === "easy")
            )
                copy.insertAdjacentHTML(
                    "afterend",
                    resourceDownloadHtml(
                        record.file,
                        document.body.classList.contains("edit")
                            ? `/api/download?file=${encodeURIComponent(record.file)}`
                            : `data:application/octet-stream;charset=utf-8,${encodeURIComponent(record.content)}`,
                    ),
                );
            copy.addEventListener("click", async () => {
                const label = t(collection.resource ? "Copy path" : "Copy link");
                const value = collection.resource
                    ? subformatSourcePath(record.file, document.body.dataset.sourceBase)
                    : recordLink(record.file, published);
                try {
                    await navigator.clipboard.writeText(value);
                    copy.dataset.copied = "true";
                    copy.setAttribute("aria-label", t("Copied"));
                    setTimeout(() => {
                        delete copy.dataset.copied;
                        copy.setAttribute("aria-label", label);
                    }, 1500);
                } catch {
                    const input = document.createElement("input");
                    input.className = "subformat-copy-value";
                    input.readOnly = true;
                    input.value = value;
                    input.setAttribute("aria-label", label);
                    const dismissed = showDialog(label, input, [{ value: "", label: t("Close") }]);
                    input.focus();
                    input.select();
                    await dismissed;
                }
            });
            const referenceList = card.querySelector<HTMLElement>(
                ".subformat-reference-list",
            ) as HTMLElement;
            const referenceButton = card.querySelector<HTMLButtonElement>(
                ".subformat-card-references",
            ) as HTMLButtonElement;
            referenceButton.hidden = embedded;
            referenceList.addEventListener("toggle", () => {
                if (!referenceList.matches(":popover-open")) return;
                const rect = referenceButton.getBoundingClientRect();
                const below = innerHeight - rect.bottom;
                const above = below < 240 && rect.top > below;
                Object.assign(referenceList.style, {
                    left: `${Math.max(8, Math.min(rect.right - referenceList.offsetWidth, innerWidth - referenceList.offsetWidth - 8))}px`,
                    maxHeight: `${Math.max(80, Math.min(320, (above ? rect.top : below) - 12))}px`,
                    top: above ? "auto" : `${rect.bottom + 4}px`,
                    bottom: above ? `${innerHeight - rect.top + 4}px` : "auto",
                });
            });
            referenceList.addEventListener("click", (event) => {
                if ((event.target as Element).closest("a")) referenceList.hidePopover();
            });
            const details = card.querySelector<HTMLElement>(
                ".subformat-card-details",
            ) as HTMLElement;
            const meta = recordList
                ? null
                : card.querySelector<HTMLElement>(".subformat-card-meta");
            if (view.view === "list") {
                const file = card.querySelector(".subformat-card-file") as HTMLElement;
                file.textContent = record.file;
                details.prepend(file);
                if (meta) {
                    meta.tabIndex = 0;
                    meta.setAttribute("role", "region");
                    meta.setAttribute("aria-label", `${t("Parameters")}: ${title}`);
                }
            }
            if (meta) meta.hidden = expanded;
            const toggle = card.querySelector<HTMLButtonElement>(
                ".subformat-card-toggle",
            ) as HTMLButtonElement;
            if (gallery && !fields.length) toggle.hidden = true;
            toggle.addEventListener("click", () => {
                const expanded = details.hidden;
                details.hidden = !expanded;
                if (meta) meta.hidden = expanded;
                if (expanded) state.expanded.add(recordKey);
                else state.expanded.delete(recordKey);
                toggle.setAttribute("aria-expanded", String(expanded));
                toggle.setAttribute("aria-label", t(expanded ? "Collapse card" : "Expand card"));
            });
            let ignoreClickUntil = 0;
            const actionTarget = (target: EventTarget | null): boolean =>
                target instanceof Element &&
                (!target.closest(
                    "a, button, input, select, textarea, .subformat-card-meta[tabindex]",
                ) ||
                    !!target.closest(".subformat-card-open"));
            card.addEventListener(
                "click",
                (event) => {
                    if (state.dragging || Date.now() < ignoreClickUntil) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        return;
                    }
                    if (
                        (event.target as Element).closest(".subformat-reference-list") ||
                        !actionTarget(event.target)
                    )
                        return;
                    if (event.detail === 0)
                        card.querySelector<HTMLButtonElement>(".subformat-card-open")?.focus({
                            preventScroll: true,
                        });
                    void openRecord(state, collection, record, title);
                },
                true,
            );
            card.draggable = !!grouping && writable && !state.busy;
            card.addEventListener("dragstart", (event) => {
                if (
                    !card.draggable ||
                    state.busy ||
                    !event.dataTransfer ||
                    (event.target as Element).closest(".subformat-reference-list")
                ) {
                    event.preventDefault();
                    return;
                }
                state.dragging = record.file;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("application/x-dooc-record", record.file);
                const rect = card.getBoundingClientRect();
                const preview = card.cloneNode(true) as HTMLElement;
                preview.classList.add("subformat-drag-preview");
                preview.hidden = true;
                preview.setAttribute("aria-hidden", "true");
                preview.inert = true;
                delete preview.dataset.recordFile;
                for (const element of preview.querySelectorAll("[id]"))
                    element.removeAttribute("id");
                Object.assign(preview.style, {
                    left: `${rect.left}px`,
                    top: `${rect.top}px`,
                    width: `${rect.width}px`,
                    height: `${rect.height}px`,
                    borderColor: getComputedStyle(card).borderColor,
                });
                // Render the full card in the page to avoid the browser's translucent drag image.
                const blank = document.createElement("canvas");
                blank.width = blank.height = 1;
                event.dataTransfer.setDragImage(blank, 0, 0);
                cards.append(preview);
                let x = 0;
                let y = 0;
                let frame = 0;
                const paint = () => {
                    frame = 0;
                    card.classList.add("is-dragging");
                    preview.hidden = false;
                    preview.style.transform = `translate(${x}px, ${y}px)`;
                };
                const follow = (next: DragEvent) => {
                    x = next.clientX - event.clientX;
                    y = next.clientY - event.clientY;
                    if (!frame) frame = requestAnimationFrame(paint);
                    const over = (next.target as Element).closest?.(".subformat-cards");
                    for (const target of columns.querySelectorAll(".is-drop-target"))
                        if (target !== over) target.classList.remove("is-drop-target");
                };
                const stop = () => {
                    cancelAnimationFrame(frame);
                    const from = preview.hidden ? undefined : preview.getBoundingClientRect();
                    preview.remove();
                    state.dragging = undefined;
                    state.stopDrag = undefined;
                    ignoreClickUntil = Date.now() + 250;
                    card.classList.remove("is-dragging");
                    for (const target of columns.querySelectorAll(".is-drop-target"))
                        target.classList.remove("is-drop-target");
                    document.removeEventListener("dragover", follow, true);
                    document.removeEventListener("drop", stop);
                    document.removeEventListener("dragend", stop, true);
                    card.removeEventListener("dragend", stop);
                    if (!state.busy && from) void settleCards(new Map([[card, from]]));
                };
                state.stopDrag = stop;
                document.addEventListener("dragover", follow, true);
                // Keep the active record until the destination handles the drop.
                document.addEventListener("drop", stop);
                document.addEventListener("dragend", stop, true);
                card.addEventListener("dragend", stop);
                frame = requestAnimationFrame(paint);
            });
            if (grouping && writable) {
                const label = document.createElement("label");
                label.textContent = grouping.title;
                const select = document.createElement("select");
                select.disabled = !writable || state.busy;
                if (!Object.hasOwn(record.data, grouping.name))
                    select.add(new Option(t("Unassigned"), "", true, true));
                grouping.enum?.forEach((item, index) => {
                    select.add(
                        new Option(
                            String(item),
                            String(index),
                            false,
                            record.data[grouping.name] === item,
                        ),
                    );
                });
                select.addEventListener("change", () => {
                    if (select.value !== "")
                        void move(record, grouping.enum?.[Number(select.value)]);
                });
                label.append(select);
                details.append(label);
            }
            for (const field of pulldowns) {
                const current = record.data[field.name];
                const values: unknown[] = [...(field.enum ?? field.options ?? [])];
                // Keep a value the schema no longer offers visible instead of silently replacing it.
                if (current !== undefined && !values.includes(current)) values.unshift(current);
                const label = document.createElement("label");
                label.textContent = field.title;
                const select = document.createElement("select");
                select.disabled = state.busy;
                if (current === undefined) select.add(new Option(t("Unassigned"), "", true, true));
                values.forEach((item, index) => {
                    const text = field.options ? String(item).split("/").at(-1) : String(item);
                    select.add(new Option(text, String(index), false, current === item));
                });
                select.addEventListener("change", () => {
                    if (select.value !== "")
                        void setField(record, field.name, values[Number(select.value)]);
                });
                label.append(select);
                details.append(label);
            }
            cards.append(card);
        }
        columns.append(column);
    }
    if (embedded && !records.length) {
        if (!recordList) columns.replaceChildren();
        const message = document.createElement("p");
        message.textContent = t("No results");
        columns.append(message);
    }
    (embedded ? board : columns).scrollLeft = scrollLeft;
};
