import { showDialog } from "../../packages/frontend/src/edit-dialog.ts";
import { titledField } from "../../packages/frontend/src/form-controls.ts";
import { focusNavTree } from "../../packages/frontend/src/nav-focus.ts";

// Bundle and run testUiConsistency() on an edit page at desktop and mobile widths.
window.testUiConsistency = async () => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const frame = () => new Promise(requestAnimationFrame);
    const visible = (element) => element.getClientRects().length > 0;
    const root = document.documentElement;
    const main = document.querySelector("main");
    const panel = document.querySelector("#panel");
    const pane = document.querySelector(".preview-pane.active");
    const palette = (element) => getComputedStyle(element).getPropertyValue("--c-bg1").trim();
    const gear = document.querySelector("#gear > button");
    const settings = document.querySelector("#gearmenu");
    const original = [root.dataset.theme, root.dataset.editorTheme, pane.dataset.theme];
    try {
        document.querySelector("#doc-search .search-close").click();
        for (const element of [main, panel]) {
            const rect = element.getBoundingClientRect();
            assert(rect.width >= 240, "The preview and editor remain readable");
            assert(rect.right <= innerWidth + 1, "Both panes stay inside the viewport");
        }
        assert(root.scrollWidth <= innerWidth, "The page has no horizontal overflow");
        for (const toggle of document.querySelectorAll(".nav-tree-toggle")) {
            const initial = toggle.dataset.expansion;
            assert(
                ["closed", "children", "all"].includes(initial) &&
                    toggle.getAttribute("aria-expanded") === String(initial !== "closed"),
                "Disclosure state is initialized",
            );
            if (!visible(toggle)) continue;
            toggle.click();
            assert(
                toggle.dataset.expansion !== initial &&
                    toggle.getAttribute("aria-expanded") ===
                        String(toggle.dataset.expansion !== "closed"),
                "Disclosure state changes",
            );
            for (let remaining = 2; remaining && toggle.dataset.expansion !== initial; remaining--)
                toggle.click();
            assert(toggle.dataset.expansion === initial, "Disclosure cycles back to its state");
        }
        const tree = document.createElement("div");
        tree.style.cssText = "position:fixed;top:0;left:0;width:120px;height:0;overflow:hidden";
        tree.dataset.expandedWidth = "120";
        tree.innerHTML =
            '<div class="nav-item" data-doc-id="a"><div class="nav-row"><button class="nav-tree-toggle" aria-expanded="false"></button></div><div class="nav-list"><div class="nav-item" data-doc-id="b"><div class="nav-row"><button class="nav-tree-toggle" aria-expanded="false"></button></div><div class="nav-list"><div class="nav-item" data-doc-id="c"><div class="nav-row"><a class="cur">Current</a></div></div></div></div></div></div>';
        tree.innerHTML = `<div class="nav-list">${tree.innerHTML}<div class="nav-item nav-placeholder"><button>New page</button></div><div class="nav-item nav-new-item"><input aria-label="New page title"></div></div>`;
        document.body.append(tree);
        const rootToggle = document.querySelector("[data-nav-root-toggle]");
        const rootHidden = rootToggle.hidden;
        const sidebarPage = document.querySelector("#sidebar a.cur");
        try {
            assert(
                focusNavTree(tree) === tree.querySelector("a.cur"),
                "The tree finds its own selected page",
            );
            assert(
                document.querySelector("#sidebar a.cur") === sidebarPage,
                "Updating a separate tree preserves the sidebar selection",
            );
            assert(
                rootToggle.hidden === rootHidden,
                "A separate tree leaves the root control alone",
            );
            assert(
                [...tree.querySelectorAll(".nav-tree-toggle")].every(
                    (button) => button.getAttribute("aria-expanded") === "true",
                ),
                "Automatically expanded ancestors announce their state",
            );
            for (const item of tree.querySelectorAll(".nav-placeholder, .nav-new-item"))
                assert(
                    !item.inert && getComputedStyle(item).visibility === "visible",
                    "Compact ancestors keep the root add button and create form available",
                );
        } finally {
            tree.remove();
        }
        gear.click();
        assert(
            visible(settings) && gear.getAttribute("aria-expanded") === "true",
            "Settings open explicitly",
        );
        const settingsRect = settings.getBoundingClientRect();
        assert(
            settingsRect.top >= 0 && settingsRect.bottom <= innerHeight,
            "Settings fit vertically",
        );
        gear.focus();
        gear.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        assert(
            !visible(settings) && gear.getAttribute("aria-expanded") === "false",
            "Escape dismisses focused settings",
        );
        assert(document.activeElement === gear, "Dismissal restores focus");

        for (const editor of ["dark", "light"]) {
            const documentTheme = editor === "light" ? "dark" : "light";
            root.dataset.editorTheme = editor;
            pane.dataset.theme = documentTheme;
            await frame();
            for (const selector of ["body", "#panel", "#phead", "#gearmenu", "#cm .cm-gutters"]) {
                const surface = document.querySelector(selector);
                assert(surface, `Missing editor surface ${selector}`);
                const style = getComputedStyle(surface);
                assert(
                    style.colorScheme === editor &&
                        palette(surface) === palette(panel) &&
                        style.getPropertyValue("--doc-bg-2").trim() === palette(panel),
                    `${selector} uses the ${editor} editor palette`,
                );
            }
            for (const selector of ["main", "#sidebar", "#nav-page-menu", "#nav-subformat-menu"]) {
                const surface = document.querySelector(selector);
                const style = getComputedStyle(surface);
                assert(
                    style.colorScheme === documentTheme &&
                        palette(surface) === palette(pane) &&
                        palette(surface) !== palette(panel) &&
                        style.getPropertyValue("--doc-bg-2").trim() === palette(pane),
                    `${selector} uses the ${documentTheme} preview palette`,
                );
            }
        }
        document.querySelector("#sidebar-display .pane-language").click();
        await frame();
        const language = document.querySelector("#fm-lang-picker");
        assert(
            visible(language) && palette(language) === palette(pane),
            "The language menu follows its preview theme",
        );
        language
            .querySelector("input")
            .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        const dismissed = showDialog("Theme check", "Temporary test dialog", [
            { value: "", label: "Close" },
        ]);
        const dialog = document.querySelector(".app-dialog");
        assert(palette(dialog) === palette(panel), "Dialogs follow the editor theme");
        dialog.close();
        await dismissed;

        // Every dialog field shares one look, and only a constructive last action is filled.
        const fields = document.createElement("div");
        fields.className = "dialog-fields";
        const controls = ["input", "select", "textarea"].map((name) =>
            document.createElement(name),
        );
        fields.append(...controls.map((control) => titledField("Caption", control)));
        const form = showDialog("Field check", fields, [
            { value: "", label: "Cancel" },
            { value: "save", label: "Save" },
        ]);
        const width = fields.getBoundingClientRect().width;
        for (const control of controls) {
            const style = getComputedStyle(control);
            const rect = control.getBoundingClientRect();
            assert(
                Math.abs(rect.width - width) < 1 &&
                    rect.height >= 34 &&
                    style.borderTopWidth === "1px" &&
                    style.borderTopLeftRadius === "4px" &&
                    style.fontFamily === getComputedStyle(fields).fontFamily,
                `Dialog ${control.localName} uses the shared field style`,
            );
            const title = control.previousElementSibling;
            const caption = title.getBoundingClientRect();
            assert(
                caption.top < rect.top &&
                    caption.bottom > rect.top &&
                    caption.left > rect.left &&
                    caption.right < rect.right &&
                    getComputedStyle(title).backgroundColor ===
                        getComputedStyle(fields.closest("dialog")).backgroundColor,
                `Dialog ${control.localName} sets its title into the top border`,
            );
        }
        const select = controls[1];
        assert(
            getComputedStyle(select).appearance === "base-select" &&
                getComputedStyle(select, "::picker(select)").borderRadius === "6px",
            "Dialog dropdowns use the shared menu",
        );
        select.multiple = true;
        assert(getComputedStyle(select).appearance !== "base-select", "Keep native multi-selects");
        select.multiple = false;
        select.size = 4;
        assert(getComputedStyle(select).appearance !== "base-select", "Keep native list boxes");
        const [cancel, save] = fields.closest("dialog").querySelectorAll(".dialog-actions button");
        assert(
            getComputedStyle(save).backgroundColor !== getComputedStyle(cancel).backgroundColor,
            "The primary dialog action stands out",
        );
        fields.closest("dialog").close();
        await form;

        document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }),
        );
        await frame();
        const search = document.querySelector("#doc-search");
        assert(
            search.open && palette(search) === palette(panel),
            "Search follows the editor theme",
        );
        const dock = search.querySelector(".search-dock");
        if (innerWidth <= 820) {
            assert(
                dock.disabled && !search.classList.contains("search-docked"),
                "Search floats on narrow screens",
            );
        } else if (!dock.disabled && !search.classList.contains("search-docked")) {
            dock.click();
            await frame();
            assert(
                panel.getBoundingClientRect().right <= innerWidth + 1,
                "Docked search leaves room for the editor",
            );
        }
        return {
            width: innerWidth,
            preview: main.getBoundingClientRect().width,
            editor: panel.getBoundingClientRect().width,
        };
    } finally {
        for (const [element, key, value] of [
            [root, "theme", original[0]],
            [root, "editorTheme", original[1]],
            [pane, "theme", original[2]],
        ]) {
            if (value === undefined) delete element.dataset[key];
            else element.dataset[key] = value;
        }
    }
};
