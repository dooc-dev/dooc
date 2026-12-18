import { SEARCH_ICON_PATH } from "../../engine/src/core/icons.js";
import { t } from "./i18n.js";

export const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = "",
    text = "",
) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
};

const paths: Record<string, string> = {
    Repository:
        "M5 3h11v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-1 12a2 2 0 0 1 2-2h10M8 3v6l2-1.5L12 9V3",
    Branch: "M5 7v6m0-6a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 0v1a5 5 0 0 1-5 5H5",
    Commit: "M2 10h4m8 0h4m-4 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
    "Pull request":
        "M5 7v6m0-6a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-4V8a3 3 0 0 0-3-3h-2m2-2-2 2 2 2",
    Synchronization: "M5 14a4 4 0 0 1-.3-8 5 5 0 0 1 9.5 0 4 4 0 0 1 .8 8H5Z",
    Stash: "M3 8h14l-1 9H4ZM2.5 4h15v4h-15ZM8 11h4",
    "Search files": SEARCH_ICON_PATH,
    Stage: "M10 4v12M4 10h12",
    "Download HTML": "M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4",
    Close: "M5 5l10 10M15 5 5 15",
    Refresh: "M16 8a6.5 6.5 0 1 0 .2 4M16 3v5h-5",
    Previous: "M5 12l5-5 5 5",
    Next: "M5 8l5 5 5-5",
    "Filter changes": "M2 5h16M5 10h10M8 15h4",
    Undo: "M7 4 3 8l4 4M3 8h9a5 5 0 0 1 0 10H8",
    "Previous change": "M12 5l-5 5 5 5",
    "Next change": "M8 5l5 5-5 5",
    Incoming: "M17 10H3m5-5-5 5 5 5",
    "Branch settings":
        "M8 2h4l.5 2 1.5.9 2-.6 2 3.4-1.5 1.5v1.6l1.5 1.5-2 3.4-2-.6-1.5.9-.5 2H8l-.5-2-1.5-.9-2 .6-2-3.4 1.5-1.5V9.2L2 7.7l2-3.4 2 .6L7.5 4Zm5 8a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
    Conflict: "M5 2v16M5 12 15 2",
    "Reference errors": "M8 5l2-2a5 5 0 0 1 7 7l-2 2M12 15l-2 2a5 5 0 0 1-7-7l2-2",
    "Validation errors": "M10 6v4m0 3v.2M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
    "Multiple issues": "M15 10a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z",
    Unstage: "M4 10h12",
    "Pull (fast-forward)":
        "M5 6v8M5 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM10 4h2a3 3 0 0 1 3 3v9m-3-3 3 3 3-3",
    Pull: "M10 3v10m-4-4 4 4 4-4M3 13v4h14v-4",
    Push: "M10 14V4m-4 4 4-4 4 4M3 13v4h14v-4",
};

export const gitIcon = (key: string) => {
    const icon = element("span", key === "Push" ? "git-icon git-icon-push" : "git-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
    return icon;
};

/**
 * The short text of a header Git button. It replaces the icon when the editor setting
 * "Git buttons as text" is on.
 */
export const gitLabel = (key: string) => {
    const label = element("span", "git-label", t(key));
    label.dataset.i18n = key;
    label.setAttribute("aria-hidden", "true");
    return label;
};

export const actionButton = (label: string, iconOnly = false) => {
    const node = element("button", "git-button");
    node.type = "button";
    node.dataset.gitFocus = label;
    node.title = t(label);
    node.setAttribute("aria-label", t(label));
    if (Object.hasOwn(paths, label)) node.append(gitIcon(label));
    if (!iconOnly) node.append(element("span", "", t(label)));
    return node;
};

export const button = (label: string, click: () => void, disabled = false, iconOnly = false) => {
    const node = actionButton(label, iconOnly);
    node.disabled = disabled;
    node.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        click();
    };
    return node;
};

export const input = (
    label: string,
    value: string,
    change: (value: string) => void,
    multiline = false,
) => {
    const wrapper = element("label", "git-field", t(label));
    const field = multiline ? element("textarea") : element("input");
    field.dataset.gitFocus = label;
    field.value = value;
    field.required = !multiline;
    field.maxLength = multiline ? 65_536 : 256;
    if (field instanceof HTMLTextAreaElement) field.rows = 4;
    field.oninput = () => change(field.value);
    wrapper.append(field);
    return wrapper;
};

export const disclosure = (key: string, opened: Set<string>) => {
    const node = element("details", "resource-item");
    node.dataset.gitKey = key;
    node.open = opened.has(key);
    node.addEventListener("toggle", () => {
        if (node.isConnected) {
            if (node.open) opened.add(key);
            else opened.delete(key);
        }
    });
    return node;
};
