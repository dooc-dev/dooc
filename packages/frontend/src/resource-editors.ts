import { mountRootPageEditor } from "./root-page-ui.js";
import { mountSidebarRemoval } from "./sidebar-removal.js";
import { mountSubformatPageActions } from "./subformats-ui.js";

// Removing the last page opens the manifest editor. Keep that dependency out of reader bundles.
export const mountResourceEditors = (): void => {
    mountSubformatPageActions();
    mountSidebarRemoval();
    mountRootPageEditor();
};
