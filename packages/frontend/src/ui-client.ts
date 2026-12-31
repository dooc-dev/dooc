import type { HmrBridge } from "../../server/src/hmr.js";
import { mountDocumentVersions } from "./document-versions-ui.js";
import { mountEditorButtons } from "./editor-buttons-element.js";
import { mountExtensions } from "./extensions-ui.js";
import { mountFileViewers } from "./file-viewer-host.js";
import { mountHmr } from "./hmr-client.js";
import { mountUiLanguage } from "./i18n.js";
import { mountPlugins } from "./plugins-ui.js";
import { createPreviewUpdater } from "./preview-update.js";
import { mountResourceLibrary } from "./resource-library-ui.js";
import { mountLiveResourceTabs } from "./resource-tab.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";

// The same sidebar stays mounted when reading moves to another chapter.
function mountReaderLanguage(): void {
    const trigger = document.getElementById("sidebar-language");
    if (!trigger || document.body.classList.contains("edit")) return;
    const select = document.createElement("select");
    select.id = "fm-lang";
    select.hidden = true;
    select.dataset.readOnly = "true";
    select.dataset.i18nAriaLabel = "Change language";
    document.body.append(select);
    const sync = () => {
        document.querySelector<HTMLElement>("#fm-lang-picker:popover-open")?.hidePopover();
        const path = document.body.dataset.documentPath ?? "";
        const page = document.querySelector<HTMLElement>(
            `#nav-groups [data-reading-path="${CSS.escape(path)}"]`,
        );
        const codes = page?.dataset.readingLanguages?.split(" ") ?? [];
        trigger.hidden = codes.length < 2;
        const names = JSON.parse(trigger.parentElement?.dataset.languageNames ?? "{}");
        select.replaceChildren(
            ...codes.map((code) => {
                const name = names[code] ?? code;
                const option = new Option(
                    `${name} (${code})`,
                    code,
                    false,
                    code === document.body.dataset.contentLanguage,
                );
                option.dataset.name = name;
                return option;
            }),
        );
    };
    sync();
    document.addEventListener("docs:page-shown", sync);
    select.addEventListener("change", () => {
        if (!select.value || select.value === document.body.dataset.contentLanguage) return;
        const url = new URL(globalThis.__doocAppNavigation?.page ?? location.href);
        url.searchParams.set("lang", select.value);
        const link = document.createElement("a");
        link.href = url.pathname + url.search + url.hash;
        document.body.append(link);
        link.click();
        link.remove();
    });
}

const bridge = window as unknown as { __docsHmr?: Partial<HmrBridge> };
bridge.__docsHmr = {
    ...bridge.__docsHmr,
    updatePreview: createPreviewUpdater(document.querySelector("main") ?? document),
};
mountHmr(document.body.classList.contains("edit") ? "edit" : "preview");
mountReaderLanguage();
mountUiLanguage();
mountEditorButtons(SCROLLBAR_CSS);
mountFileViewers();
mountPlugins();
mountLiveResourceTabs();
mountResourceLibrary();
mountDocumentVersions();
mountExtensions();
