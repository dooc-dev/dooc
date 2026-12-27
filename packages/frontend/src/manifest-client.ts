import "./ui-client.js";
import type { HmrBridge } from "../../server/src/hmr.js";
import { mountEditorButtons } from "./editor-buttons-element.js";
import { mountFileUpload } from "./file-upload.js";
import { mountFiles } from "./files-ui.js";
import { mountGit } from "./git-ui.js";
import { mountIdentity } from "./identity.js";
import { hasManifestDraft, mountManifest } from "./manifest-ui.js";
import { mountResourceEditors } from "./resource-editors.js";
import { SCROLLBAR_CSS } from "./scrollbars.js";

// Resource pages without an open document still need editor controls.
mountIdentity();
mountResourceEditors();
mountEditorButtons(SCROLLBAR_CSS);
mountFiles();
mountGit();
mountFileUpload();
mountManifest(document.getElementById("manifest-manager"));
document.addEventListener("docs:manifest-draft", () => {
    (window as unknown as { __docsHmr?: HmrBridge }).__docsHmr?.setDirty(hasManifestDraft());
});
window.addEventListener("beforeunload", (event) => {
    if (!hasManifestDraft()) return;
    event.preventDefault();
    event.returnValue = "";
});
