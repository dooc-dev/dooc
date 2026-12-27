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

const bridge = window as unknown as { __docsHmr?: Partial<HmrBridge> };
bridge.__docsHmr = {
    ...bridge.__docsHmr,
    updatePreview: createPreviewUpdater(document.querySelector("main") ?? document),
};
mountHmr(document.body.classList.contains("edit") ? "edit" : "preview");
mountUiLanguage();
mountEditorButtons(SCROLLBAR_CSS);
mountFileViewers();
mountPlugins();
mountLiveResourceTabs();
mountResourceLibrary();
mountDocumentVersions();
mountExtensions();
