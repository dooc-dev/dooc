import { gitIcon } from "./git-controls.js";
import { type LanguageEntry, languageCatalog, loadLanguageCatalog } from "./language-catalog.js";

const fitWorkspaceLabel = (input: HTMLInputElement, label: string): void => {
    input.title = label;
    input.value = label;
    const style = getComputedStyle(input);
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const reserve = (text: number): void => {
        input.style.setProperty("--workspace-label-width", `${Math.ceil(text + padding + 2)}px`);
        // The header gives the branch names the room they need before a name is shortened.
        const header = input.closest<HTMLElement>("#phead");
        if (!header) return;
        let total = 0;
        for (const item of header.querySelectorAll<HTMLElement>(".workspace-picker-input"))
            total += parseFloat(item.style.getPropertyValue("--workspace-label-width")) || 0;
        header.style.setProperty("--workspace-labels-width", `${Math.ceil(total)}px`);
    };
    if (style.getPropertyValue("field-sizing") === "content") {
        // The browser sizes the field to the name as drawn, so nothing is shortened here.
        if (input.scrollWidth) reserve(input.scrollWidth - padding);
        return;
    }
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    // Some browsers report no computed `font` shorthand. The canvas would then keep its
    // default 10px font and measure every name too narrow, so build it from the longhands.
    context.font =
        style.font ||
        [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily]
            .filter(Boolean)
            .join(" ");
    const measured = context.measureText(label).width;
    reserve(measured);
    // The canvas can measure another face than the one drawn, such as a fallback while a web
    // font loads. When the full name overflows the box sized for it, trust the drawn width.
    const rendered = input.scrollWidth - padding;
    const scale =
        measured > 0 && rendered > input.clientWidth - padding
            ? Math.max(1, rendered / measured)
            : 1;
    if (scale > 1) reserve(rendered);
    const width = input.clientWidth - padding;
    const characters = [...label];
    if (measured * scale > width) {
        while (
            characters.length &&
            context.measureText(`${characters.join("")}...`).width * scale > width
        )
            characters.pop();
        input.value = `${characters.join("")}...`;
    }
};

/** How a branch row is used: opened, made the merge target, or made a pull request's base. */
type BranchAction = false | true | "request";

/** Keep branch commands outside the scrolling list and its option navigation. */
const mountBranchActions = (
    popup: HTMLElement,
    select: HTMLSelectElement,
    input: HTMLInputElement,
    t: (key: string) => string,
    choose: (item: HTMLButtonElement, action: BranchAction) => void,
) => {
    const footer = document.createElement("div");
    footer.className = "workspace-branch-actions";
    const action = (name: string) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `workspace-${name.toLowerCase()}`;
        button.onclick = () => choose(button, false);
        footer.append(button);
        return button;
    };
    const create = action("Create");
    const merge = action("Merge");
    const request = action("Request");
    request.remove();
    const remove = action("Delete");
    const settings = action("Settings");
    settings.append(gitIcon("Branch settings"));
    settings.onclick = () => {
        popup.hidePopover();
        select.dispatchEvent(new Event("docs:branch-settings"));
    };
    merge.setAttribute("aria-keyshortcuts", "Control+Enter");
    request.setAttribute("aria-keyshortcuts", "Shift+Enter");
    footer.onpointerdown = (event) => event.preventDefault();
    popup.onkeydown = (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        popup.hidePopover();
        input.focus();
    };
    const header = document.createElement("div");
    header.className = "workspace-branch-header";
    popup.prepend(header);
    popup.append(footer);
    const bind = (button: HTMLButtonElement, option: HTMLOptionElement | null) => {
        button.disabled = select.disabled || !option || option.disabled;
        button.title = option?.title ?? "";
        if (option) button.dataset.value = option.value;
        else delete button.dataset.value;
    };
    return {
        render() {
            const add = select.querySelector<HTMLOptionElement>("option[data-create]");
            const del = select.querySelector<HTMLOptionElement>("option[data-delete]");
            settings.hidden = !select.dataset.branchSettings;
            header.hidden = settings.hidden;
            if (!header.hidden) {
                // Pull requests get the last column once a branch has some waiting.
                const columns = ["Branch", "Auto commit", "Auto push"];
                if (select.querySelector("option[data-requests]")) columns.push("PR");
                header.replaceChildren(
                    ...columns.map((key) => {
                        const label = document.createElement("span");
                        label.textContent = t(key);
                        if (key === "PR") label.className = "branch-requests";
                        return label;
                    }),
                );
            }
            settings.disabled = select.disabled;
            settings.title = t("Branch settings");
            settings.setAttribute("aria-label", settings.title);
            footer.hidden =
                settings.hidden &&
                !add &&
                !del &&
                !select.querySelector("option[data-merge-target]");
            create.textContent = t("Create");
            merge.textContent = t("Merge");
            request.textContent = t("PR");
            // Present only when a row can become a pull request's base.
            if (select.querySelector("option[data-request-target]")) merge.after(request);
            else request.remove();
            remove.textContent = t("Delete");
            bind(create, add);
            bind(remove, del);
        },
        highlight(item?: HTMLButtonElement) {
            merge.disabled = !item?.dataset.mergeTarget || item.disabled;
            merge.title = item?.dataset.mergeTarget ?? "";
            merge.onclick = () => item && choose(item, true);
            request.disabled = !item?.dataset.requestTarget || item.disabled;
            request.title = item?.dataset.requestTarget ?? "";
            request.onclick = () => item && choose(item, "request");
        },
    };
};

/** Options drawn at once from a lazily loaded language list; scrolling draws the next ones. */
const CATALOG_PAGE = 100;
const searchKey = (text: string): string => text.normalize("NFKC").toLowerCase();
const catalogOptions = new WeakMap<
    readonly LanguageEntry[],
    { option: HTMLOptionElement; key: string }[]
>();
/** Detached options for the languages that the select does not hold itself. */
const catalogEntries = (): { option: HTMLOptionElement; key: string }[] => {
    const catalog = languageCatalog();
    if (!catalog) return [];
    let options = catalogOptions.get(catalog);
    if (!options) {
        options = catalog.map(([code, name]) => {
            const option = new Option(`${name} (${code})`, code);
            option.dataset.name = name;
            option.dataset.added = "false";
            return { option, key: searchKey(option.text) };
        });
        catalogOptions.set(catalog, options);
    }
    return options;
};

/** Keep the native select as the value and change-event source. */
export const mountSelectPickers = (
    t: (key: string) => string,
    selects: Iterable<HTMLSelectElement> = document.querySelectorAll("#fm-lang, #ui-language"),
    settings: {
        minWidth?: number;
        numbered?: boolean;
        /** Controls shown below the options. Meant for a single select. */
        footer?: HTMLElement;
        renderOption?: (item: HTMLButtonElement, option: HTMLOptionElement) => void;
        renderBranchControls?: (option: HTMLOptionElement) => HTMLElement | undefined;
        onAction?: () => void;
    } = {},
): (() => void) => {
    const disposers: (() => void)[] = [];
    for (const select of selects) {
        const translations = select.id === "fm-lang";
        const workspace = select.hasAttribute("data-workspace-pane");
        const versions = select.id === "document-version-select";
        const trigger = translations
            ? document.querySelector<HTMLButtonElement>("#sidebar-language")
            : null;
        const wrapper = document.createElement("div");
        wrapper.className = `language-select${workspace ? " workspace-select" : ""}${versions ? " version-select" : ""}`;
        const popup = document.createElement("div");
        popup.className = `language-picker${workspace ? " workspace-picker" : ""}${versions ? " version-picker" : ""}`;
        popup.id = `${select.id}-picker`;
        popup.popover = "manual";
        const input = document.createElement("input");
        input.type = "text";
        if (settings.numbered) input.inputMode = "numeric";
        input.className = `language-select-input${workspace ? " workspace-picker-input" : ""}`;
        if (workspace) input.id = `${select.id}-input`;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.setAttribute("role", "combobox");
        input.setAttribute("aria-autocomplete", workspace ? "none" : "list");
        input.setAttribute("aria-haspopup", "listbox");
        input.setAttribute("aria-expanded", "false");
        const list = document.createElement("div");
        list.className = "language-options";
        list.id = `${select.id}-options`;
        list.tabIndex = -1;
        list.setAttribute("role", "listbox");
        if (settings.onAction) {
            input.setAttribute("aria-keyshortcuts", "Control+Enter");
        }
        input.setAttribute("aria-controls", list.id);
        const empty = document.createElement("div");
        empty.className = "language-empty";
        empty.setAttribute("role", "status");
        popup.append(list, empty);
        if (settings.footer && !settings.footer.isConnected) {
            const footer = settings.footer;
            popup.append(footer);
            // Escape closes the list from the footer controls as it does from the field.
            footer.addEventListener("keydown", (event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                popup.hidePopover();
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            });
        }
        select.before(wrapper);
        if (translations) {
            wrapper.style.display = "contents";
            wrapper.append(select, popup);
            popup.prepend(input);
        } else wrapper.append(select, input, popup);
        const status = versions ? document.createElement("span") : undefined;
        if (status) {
            status.className = "version-status";
            status.setAttribute("aria-hidden", "true");
            wrapper.append(status);
        }
        select.hidden = true;
        let active = 0;
        let query = "";
        // The select lists this document's languages; the remaining ones come from the list.
        const lazy = (): boolean => translations && select.dataset.catalog !== undefined;
        let limit = CATALOG_PAGE;
        let more = false;
        const isOpen = (): boolean => popup.matches(":popover-open");
        // True while the open list follows a branch switch instead of closing.
        let holding = false;
        const selectedText = (): string => {
            if (settings.numbered && (select.disabled || !select.options.length)) return "0";
            if (translations) return "";
            if (versions && select.hasAttribute("data-git-draft")) return "-.-.-";
            const option = select.selectedOptions[0];
            return (versions && !option?.dataset.working ? option?.value : option?.text) ?? "";
        };
        const position = (): void => {
            const rect = (workspace ? wrapper : (trigger ?? input)).getBoundingClientRect();
            const minWidth =
                settings.minWidth ??
                (translations
                    ? 240
                    : workspace
                      ? select.dataset.branchSettings
                          ? [...select.options].some((option) => option.dataset.requests)
                              ? 416
                              : 372
                          : 280
                      : versions
                        ? 180
                        : 0);
            const width = minWidth
                ? Math.min(Math.max(rect.width, minWidth), innerWidth - 16)
                : rect.width;
            const below = innerHeight - rect.bottom;
            const above = below < 240 && rect.top > below;
            Object.assign(popup.style, {
                width: `${width}px`,
                left: `${minWidth ? Math.max(8, Math.min(workspace ? rect.left + (rect.width - width) / 2 : rect.left, innerWidth - width - 8)) : rect.left}px`,
                maxHeight: `${Math.max(80, Math.min(360, (above ? rect.top : below) - 12))}px`,
                top: above ? "auto" : `${rect.bottom + 4}px`,
                bottom: above ? `${innerHeight - rect.top + 4}px` : "auto",
            });
        };
        const actions = workspace
            ? mountBranchActions(popup, select, input, t, (item, merge) => choose(item, merge))
            : undefined;
        const highlight = (index: number, reveal = true): void => {
            const options = [...list.querySelectorAll<HTMLButtonElement>('[role="option"]')];
            active = options.length ? (index + options.length) % options.length : 0;
            options.forEach((option, i) => {
                option.dataset.active = String(i === active);
            });
            const option = options[active];
            actions?.highlight(option);
            if (option) {
                input.setAttribute("aria-activedescendant", option.id);
                if (reveal && isOpen()) option.scrollIntoView({ block: "nearest" });
            } else input.removeAttribute("aria-activedescendant");
        };
        const render = (extend = false): void => {
            if (!extend) limit = CATALOG_PAGE;
            const highlighted =
                workspace && isOpen()
                    ? list.querySelector<HTMLButtonElement>('[data-active="true"]')?.dataset.value
                    : undefined;
            const words = searchKey(query).trim().split(/\s+/).filter(Boolean);
            const fragment = document.createDocumentFragment();
            let selected = 0;
            let preserved: number | undefined;
            let count = 0;
            const own = [...select.options].map((option) => ({ option, key: "" }));
            const hasRequests = workspace && own.some(({ option }) => option.dataset.requests);
            const held = new Set(own.map(({ option }) => option.value));
            const listed =
                lazy() && select.dataset.readOnly !== "true"
                    ? catalogEntries().filter(({ option }) => !held.has(option.value))
                    : [];
            more = false;
            for (const [i, { option, key }] of [...own, ...listed].entries()) {
                if (
                    (workspace && (option.dataset.create || option.dataset.delete)) ||
                    (!workspace && option.disabled) ||
                    (settings.numbered && !option.value.startsWith(query.trim())) ||
                    !words.every((word) => (key || searchKey(option.text)).includes(word))
                )
                    continue;
                if (i >= own.length && count >= limit) {
                    more = true;
                    break;
                }
                const item = document.createElement("button");
                item.type = "button";
                item.tabIndex = -1;
                item.id = `${select.id}-option-${i}`;
                item.dataset.value = option.value;
                item.textContent = item.title = option.text;
                if (versions) {
                    item.setAttribute("aria-label", option.text);
                    const number = document.createElement("span");
                    number.textContent = option.value;
                    const status = document.createElement("span");
                    status.className = "version-status";
                    status.textContent = option.dataset.status ?? "";
                    item.replaceChildren(number, status);
                }
                if (workspace) {
                    if (option.dataset.fetch) {
                        item.className = "workspace-fetch";
                        item.append(gitIcon("Refresh"));
                    }
                    if (option.dataset.mergeTarget)
                        item.dataset.mergeTarget = option.dataset.mergeTarget;
                    if (option.dataset.requestTarget)
                        item.dataset.requestTarget = option.dataset.requestTarget;
                    if (option.dataset.requests)
                        item.setAttribute("aria-description", option.dataset.requestsTitle ?? "");
                    item.setAttribute("aria-disabled", String(select.disabled || option.disabled));
                    if (option.disabled) {
                        const reason = option.dataset.unavailable || option.title || option.text;
                        item.dataset.unavailable = item.title = reason;
                        item.setAttribute("aria-description", reason);
                        const label = document.createElement("span");
                        label.textContent = option.text;
                        const info = document.createElement("span");
                        info.className = "workspace-unavailable-icon";
                        info.setAttribute("aria-hidden", "true");
                        info.innerHTML =
                            '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.5h.01"/></svg>';
                        item.replaceChildren(label, info);
                    }
                }
                item.disabled = select.disabled;
                item.setAttribute("role", "option");
                item.setAttribute(
                    "aria-selected",
                    translations && select.dataset.readOnly !== "true"
                        ? (option.dataset.added ?? "false")
                        : String(option.selected),
                );
                if (translations) {
                    item.textContent = option.dataset.name ?? option.text;
                    item.setAttribute("aria-current", String(option.selected));
                }
                if (translations && select.dataset.readOnly !== "true") {
                    const marker = document.createElement("span");
                    marker.className = "language-toggle";
                    marker.textContent = option.dataset.added === "true" ? "✓" : "+";
                    marker.title = t(
                        option.value === select.dataset.source
                            ? "Source language cannot be removed"
                            : option.dataset.added === "true"
                              ? "Remove translation"
                              : "Add translation",
                    );
                    item.prepend(marker);
                }
                settings.renderOption?.(item, option);
                if (option.selected && !(settings.numbered && query)) selected = count;
                if (option.value === highlighted) preserved = count;
                const controls =
                    workspace && !option.disabled && settings.renderBranchControls?.(option);
                const row =
                    controls || option.dataset.defaultBranch
                        ? document.createElement("div")
                        : undefined;
                if (row) {
                    row.className = "workspace-branch-row";
                    row.append(item);
                }
                if (row && option.dataset.defaultBranch) {
                    const caption = document.createElement("span");
                    caption.className = "branch-default";
                    caption.id = `${item.id}-default`;
                    caption.textContent = "(default)";
                    item.setAttribute("aria-describedby", caption.id);
                    caption.onclick = () => item.click();
                    row.append(caption);
                }
                if (row && controls) row.append(controls);
                if (hasRequests) {
                    // Open pull requests waiting to be merged into this branch, in their own
                    // column. The branch name stays the option's accessible name.
                    // In a row the count opens the list of those requests.
                    const requests = document.createElement(
                        row && option.dataset.requests ? "button" : "span",
                    );
                    requests.className = "branch-requests";
                    if (option.dataset.requests) {
                        requests.textContent = `+${option.dataset.requests}`;
                        requests.title = option.dataset.requestsTitle ?? "";
                    }
                    if (requests instanceof HTMLButtonElement) {
                        requests.type = "button";
                        requests.tabIndex = -1;
                        requests.disabled = select.disabled;
                        requests.dataset.pickerRequests = option.value;
                        requests.setAttribute("aria-label", requests.title);
                        requests.setAttribute("aria-haspopup", "menu");
                    } else requests.setAttribute("aria-hidden", "true");
                    if (row) row.append(requests);
                    else if (option.dataset.requests) item.append(requests);
                }
                fragment.append(row ?? item);
                count++;
            }
            list.replaceChildren(fragment);
            actions?.render();
            empty.hidden = count > 0;
            empty.textContent = t("No results");
            highlight(extend ? active : (preserved ?? selected), !workspace && !extend);
        };
        /** Draw the next part of a long list once its end comes near. */
        const extend = (): void => {
            if (!more) return;
            limit += CATALOG_PAGE;
            const top = list.scrollTop;
            render(true);
            list.scrollTop = top;
        };
        const sync = (): void => {
            input.title = settings.numbered
                ? select.title
                : (select.selectedOptions[0]?.text ?? "");
            if (settings.numbered) input.setAttribute("aria-description", input.title);
            if (status) {
                status.textContent = select.hasAttribute("data-git-draft")
                    ? t("Draft")
                    : (select.selectedOptions[0]?.dataset.status ?? "");
                status.hidden = !!query;
                input.setAttribute("aria-description", status.textContent);
            }
            if (settings.numbered) input.disabled = select.disabled;
            input.readOnly = workspace || select.disabled;
            if (workspace) {
                wrapper.dataset.workspacePane = input.dataset.workspacePane =
                    select.dataset.workspacePane;
                wrapper.dataset.active = input.dataset.active = select.dataset.active;
                input.setAttribute("aria-current", String(select.dataset.active === "true"));
                input.setAttribute("aria-description", selectedText());
                if (select.disabled && isOpen() && !holding) popup.hidePopover();
            }
            if (trigger) trigger.disabled = select.disabled;
            input.setAttribute("aria-disabled", String(select.disabled));
            input.placeholder = workspace
                ? ""
                : (select.dataset.placeholder ?? t("Search languages"));
            input.setAttribute("aria-label", select.getAttribute("aria-label") ?? t("Language"));
            if (translations) {
                const readOnly = select.dataset.readOnly === "true";
                list.setAttribute("aria-multiselectable", String(!readOnly));
                if (readOnly) {
                    input.removeAttribute("aria-keyshortcuts");
                    input.removeAttribute("aria-description");
                } else {
                    input.setAttribute("aria-keyshortcuts", "Control+Enter");
                    input.setAttribute(
                        "aria-description",
                        t("Enter to edit; Ctrl+Enter to add or remove translation"),
                    );
                }
            }
            if (settings.onAction)
                input.setAttribute(
                    "aria-description",
                    t("Enter to select; Ctrl+Enter to configure"),
                );
            if (!isOpen() || !query) {
                if (workspace) fitWorkspaceLabel(input, selectedText());
                else input.value = selectedText();
            }
            if (isOpen()) {
                const top = list.scrollTop;
                render();
                if (workspace) list.scrollTop = top;
                if (holding) position();
            }
        };
        popup.addEventListener("beforetoggle", (event) => {
            const open = (event as ToggleEvent).newState === "open";
            input.setAttribute("aria-expanded", String(open));
            trigger?.setAttribute("aria-expanded", String(open));
            if (open) {
                if (translations)
                    popup.dataset.theme =
                        document.querySelector<HTMLElement>(".preview-pane.active")?.dataset
                            .theme ??
                        document.documentElement.dataset.theme ??
                        "auto";
                render();
                position();
                if (lazy() && !languageCatalog())
                    void loadLanguageCatalog().then(
                        () => {
                            if (isOpen()) render();
                        },
                        () => {},
                    );
            } else {
                holding = false;
                query = "";
                if (status) status.hidden = false;
                if (workspace) fitWorkspaceLabel(input, selectedText());
                else input.value = selectedText();
                input.removeAttribute("aria-activedescendant");
            }
        });
        const choose = (item: HTMLButtonElement | null, action: BranchAction = false): void => {
            if (!item || select.disabled) return;
            if (
                workspace &&
                ![...select.options].some(
                    (option) =>
                        option.value === item.dataset.value &&
                        !option.disabled &&
                        (!action ||
                            (action === "request"
                                ? option.dataset.requestTarget
                                : option.dataset.mergeTarget)),
                )
            )
                return;
            const value = item.dataset.value ?? "";
            if (lazy() && ![...select.options].some((option) => option.value === value)) {
                const listed = catalogEntries().find(({ option }) => option.value === value);
                if (listed) select.append(listed.option.cloneNode(true));
            }
            select.value = value;
            // Opening another branch keeps the list open so that the next one is a click away.
            const chosen = [...select.options].find(
                (option) => option.value === select.value,
            )?.dataset;
            holding = workspace && !action && !chosen?.create && !chosen?.fetch && !chosen?.delete;
            if (!holding) {
                popup.hidePopover();
                trigger?.focus({ preventScroll: true });
            }
            select.dispatchEvent(
                new Event(
                    action === "request"
                        ? "docs:request-branch"
                        : action
                          ? "docs:merge-branch"
                          : "change",
                    { bubbles: true },
                ),
            );
            sync();
        };
        const toggle = (item: HTMLButtonElement | null): void => {
            if (
                !item ||
                select.disabled ||
                select.dataset.readOnly === "true" ||
                item.dataset.value === select.dataset.source
            )
                return;
            select.dispatchEvent(
                new CustomEvent("docs:toggle-language", { detail: item.dataset.value }),
            );
        };
        const act = (item: HTMLButtonElement | null): void => {
            if (!item || select.disabled) return;
            choose(item);
            settings.onAction?.();
        };
        const open = (): void => {
            if (isOpen() || select.disabled) return;
            select.dispatchEvent(new Event("docs:picker-open"));
            popup.showPopover();
            if (trigger) input.focus({ preventScroll: true });
            if (!workspace) input.select();
        };
        if (!workspace && !trigger) input.addEventListener("focus", open);
        trigger?.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            open();
        });
        trigger?.addEventListener("click", () => {
            if (isOpen()) popup.hidePopover();
            else open();
        });
        input.addEventListener("click", () => {
            if (settings.numbered) {
                input.focus();
                input.select();
            }
            if (workspace && isOpen()) popup.hidePopover();
            else open();
        });
        input.addEventListener("input", () => {
            query = input.value;
            if (status) status.hidden = !!query;
            if (isOpen()) render();
            else popup.showPopover();
        });
        input.addEventListener("keydown", (event) => {
            if (event.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (isOpen()) {
                    if (event.key === "ArrowDown" && active === list.children.length - 1) extend();
                    highlight(active + (event.key === "ArrowDown" ? 1 : -1));
                } else open();
            } else if (workspace && isOpen() && ["Home", "End"].includes(event.key)) {
                event.preventDefault();
                highlight(event.key === "Home" ? 0 : list.children.length - 1);
            } else if ((event.key === "Enter" || (workspace && event.key === " ")) && isOpen()) {
                event.preventDefault();
                const item = list.querySelector<HTMLButtonElement>('[data-active="true"]');
                if (translations && event.ctrlKey) toggle(item);
                else if (workspace && event.ctrlKey) choose(item, true);
                else if (workspace && event.shiftKey && event.key === "Enter")
                    choose(item, "request");
                else if (settings.onAction && event.ctrlKey) act(item);
                else choose(item);
            } else if (workspace && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                open();
            } else if (event.key === "Escape" && isOpen()) {
                event.preventDefault();
                event.stopPropagation();
                popup.hidePopover();
                if (trigger) trigger.focus({ preventScroll: true });
                else if (!workspace) input.select();
            }
        });
        list.addEventListener("pointerdown", (event) => event.preventDefault());
        list.addEventListener(
            "scroll",
            () => {
                if (list.scrollHeight - list.scrollTop - list.clientHeight < 200) extend();
            },
            { passive: true },
        );
        list.addEventListener("click", (event) => {
            const target = event.target as Element;
            const item = target.closest<HTMLButtonElement>("button");
            if (item?.dataset.pickerRequests !== undefined) {
                select.dispatchEvent(
                    new CustomEvent("docs:branch-requests", {
                        detail: { value: item.dataset.pickerRequests, anchor: item },
                    }),
                );
                return;
            }
            if (translations && target.closest(".language-toggle")) toggle(item);
            else if (settings.onAction && target.closest("[data-picker-action]")) act(item);
            else choose(item);
        });
        popup.addEventListener("toggle", () => {
            if (!isOpen()) return;
            if (workspace) list.scrollTop = 0;
            else highlight(active);
        });
        wrapper.addEventListener("focusout", (event) => {
            if (
                isOpen() &&
                !(
                    event.relatedTarget instanceof Node &&
                    (wrapper.contains(event.relatedTarget) ||
                        trigger?.contains(event.relatedTarget))
                )
            )
                popup.hidePopover();
        });
        const outside = (event: PointerEvent): void => {
            if (
                isOpen() &&
                event.target instanceof Node &&
                !wrapper.contains(event.target) &&
                !trigger?.contains(event.target)
            )
                popup.hidePopover();
        };
        document.addEventListener("pointerdown", outside);
        const resize = new ResizeObserver(() => {
            if (workspace) fitWorkspaceLabel(input, selectedText());
            if (isOpen()) position();
        });
        resize.observe(trigger ?? input);
        if (workspace) resize.observe(wrapper);
        // A web font that arrives later changes the width of the branch name.
        // Parts of a font can also load after the first paint, once their characters are used.
        const refit = (): void => {
            if (wrapper.isConnected) fitWorkspaceLabel(input, selectedText());
        };
        if (workspace) {
            void document.fonts?.ready.then(refit);
            document.fonts?.addEventListener("loadingdone", refit);
            disposers.push(() => document.fonts?.removeEventListener("loadingdone", refit));
        }
        const reposition = () => {
            if (isOpen()) position();
        };
        window.addEventListener("resize", reposition);
        select.addEventListener("change", sync);
        const observer = new MutationObserver((changes) => {
            if (workspace && changes.every((change) => change.attributeName === "data-change"))
                return;
            sync();
        });
        observer.observe(select, {
            childList: true,
            subtree: true,
            attributes: true,
        });
        document.addEventListener("docs:ui-language", sync);
        disposers.push(() => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("docs:ui-language", sync);
            select.removeEventListener("change", sync);
            window.removeEventListener("resize", reposition);
            resize.disconnect();
            observer.disconnect();
            wrapper.replaceWith(select);
            select.hidden = false;
        });
        sync();
    }
    return () => {
        for (const dispose of disposers) dispose();
    };
};
