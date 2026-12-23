// Browser client for the dooc editor (bundled by serve.ts with esbuild, served at
// /assets/edit.js). Sidebar: document properties. Right panel: language + CodeMirror. Insertion is done via in-editor
// autocomplete (the `/` palette and contextual completion). Toggles (autosave / correspondence
// view / fm visibility / theme) live in the header's gear hover menu. Width is adjustable by drag
// or keyboard. Input is debounced to /api/render and reflected live in the left pane (main
// content); saving (/api/save) is manual (save button / Mod-s) or via the autosave toggle.
// With "correspondence view" ON, hovering / clicking highlights main-content elements and the
// matching CM lines in both directions.
// Document and workspace switches reuse the editor and keep each pane's drafts and undo history.
// This file is outside the publish surface (dev tool only).
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: `${...}` is a CodeMirror snippet field
import {
    autocompletion,
    type Completion,
    CompletionContext,
    type CompletionResult,
    snippetCompletion,
    startCompletion,
} from "@codemirror/autocomplete";
import { indentWithTab, isolateHistory } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import {
    Compartment,
    EditorState,
    type Extension,
    StateEffect,
    StateField,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { tags } from "@lezer/highlight";
import type { RemovalResult } from "../../engine/src/compiler/sidebar-removal.js";
import { isManifestFile, subformatPageId } from "../../engine/src/core/content-metadata.js";
import {
    fileDocumentId,
    isDocumentFileName,
    manifestDirectory,
} from "../../engine/src/core/files.js";
import { formatJson } from "../../engine/src/core/json-tools.js";
import type { PreviewSettings } from "../../engine/src/core/previewers.js";
import { CODE_TEMPLATES } from "../../engine/src/core/taxonomy.js";
import { isTermFile, termFileUrl } from "../../engine/src/core/term-reference.js";
import type { HmrBridge } from "../../server/src/hmr.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import {
    applicationHref,
    clientPath,
    isToolPath,
    workspaceLink,
    workspacePage,
    workspacePath,
} from "../../workspace/src/client-path.js";
import {
    selectWorkspace,
    workspaceConnection,
    workspaceConnections,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import type { GitPullRequest, GitState } from "../../workspace/src/git-types.js";
import {
    commitPending,
    forgetPullRequests,
    mountRequestChip,
    type OpenRequests,
    openRequestMenu,
    readPullRequests,
    readRequestCommits,
    requestPullRequest,
    requestsInto,
    reviewRequest,
} from "./branch-pull-requests.js";
import {
    type BranchAction,
    branchControls,
    branchPreferences,
    commitBranch,
    commitSavedFile,
    configureBranches,
    mountBranchShortcuts,
    pullBranch,
    pushBranch,
} from "./branch-sync.js";
import type { ReadingFollow } from "./continuous-reading.js";
import type { EditorBoot } from "./document-application.js";
import { mountDocumentVersions } from "./document-versions-ui.js";
import {
    hasConflictDraft,
    openBranchConflicts,
    openingReview,
    reviewConflicts,
    syncConflictPanels,
    syncIncomingBranches,
} from "./edit-branch-conflicts.js";
import { codeFileButtons } from "./edit-code-file.js";
import { editorCodeHighlight } from "./edit-code-highlight.js";
import { chooseConflict } from "./edit-conflict.js";
import { confirmDialog, showDialog, showNotice } from "./edit-dialog.js";
import {
    fileOriginState,
    filePreviewState,
    previewSettingsState,
    setFileOrigin,
    setFilePreviews,
    setPreviewSettings,
} from "./edit-file-preview.js";
import { inlineFoldButtons } from "./edit-fold.js";
import { gitBaseState, pageGitDiffState, setGitBase } from "./edit-git-diff.js";
import { pageIssues, toolIssues } from "./edit-issue-lines.js";
import { jsonEditor } from "./edit-json.js";
import { filePathCompletion } from "./edit-path-completion.js";
import {
    hasSchemaBuilderDraft,
    prepareSchemaBuilder,
    restoreSchemaDrafts,
    schemaInputDrafts,
} from "./edit-schema-builder.js";
import { schemaCompletion } from "./edit-schema-completion.js";
import { editorSetup } from "./edit-setup.js";
import { hasSubformatFormDraft, recordInputDrafts, subformatForm } from "./edit-subformat-form.js";
import { createTextfileEditors } from "./edit-textfile.js";
import { CODE_BLOCK_NODE_NAMES, isEditingCodeBlock } from "./edit-validation.js";
import { mountEditorSettings } from "./editor-layout.js";
import { mountEditorPresence } from "./editor-presence.js";
import { mountExtensions } from "./extensions-ui.js";
import {
    droppedFiles,
    hasFileItems,
    itemName,
    MARKDOWN_EXTENSION,
    placeFiles,
} from "./file-placement.js";
import { type FilePreview, type FilePreviewResults, fileReferences } from "./file-references.js";
import { mountFileUpload } from "./file-upload.js";
import { mountFileViewers } from "./file-viewer-host.js";
import { mountFiles } from "./files-ui.js";
import { titledField } from "./form-controls.js";
import { manageBranches, openWorkspaceBranch, resolveWorkspaceBranch } from "./git-branches.js";
import { mountGit } from "./git-ui.js";
import { mountHmr } from "./hmr-client.js";
import { applyUiLanguage, mountUiLanguage, t } from "./i18n.js";
import { mountIdentity } from "./identity.js";
import {
    knownLanguageName,
    type LanguageEntry,
    loadLanguageCatalog,
    rememberLanguageName,
    resetLanguageCatalog,
    setLanguageCatalogLoader,
} from "./language-catalog.js";
import { mountSelectPickers } from "./language-picker.js";
import { llmLines } from "./llm.js";
import { type LlmSelection, type LlmSource, mountLlm } from "./llm-ui.js";
import { hasManifestDraft, mountManifest } from "./manifest-ui.js";
import { focusNavTree } from "./nav-focus.js";
import { type NavigationProgress, readNavigationText, startNavLoading } from "./nav-loading.js";
import { updateNav } from "./nav-update.js";
import type { PageIssue } from "./page-issues.js";
import { mountPlugins } from "./plugins-ui.js";
import { createPreviewUpdater, refreshLinkGraphs } from "./preview-update.js";
import { mountResourceEditors } from "./resource-editors.js";
import { mountResourceLibrary, restoreResourceFilters } from "./resource-library-ui.js";
import { mountLiveResourceTabs } from "./resource-tab.js";
import { mountSidebarIssues } from "./sidebar-issues.js";
import { sidebarWindow } from "./sidebar-removal.js";
import { hasSubformatDraft, showSubformatError } from "./subformats-ui.js";
import { readWithVisibleRetry } from "./visible-read.js";
import {
    incomingBranches,
    readWorkspaceOptions,
    type WorkspaceOption,
} from "./workspace-options.js";

interface Boot extends EditorBoot {
    resource?: ResourcePage;
    /** Title before an explicit rename. Ordinary body saves never rename the document. */
    baseTitle?: string;
}

/** Response of /api/rename. */
interface RenameResponse {
    id: string;
    path: string;
    ok?: boolean;
    error?: string;
    sourceFile: string;
}

interface DraftFrontmatter {
    title?: string;
    lang?: string;
}

/**
 * Minimal data needed to redraw the main content and correspondence view (shared by the
 * render/save/doc responses).
 */
interface RenderSnapshot {
    issues?: PageIssue[];
    gitBase: string | null;
    frontmatter?: DraftFrontmatter;
    sourceFile?: string;
    origin?: string;
    previews?: PreviewSettings;
    filePreviews: FilePreviewResults;
    html: string;
    errors: string[];
    blockLines: number[];
}

interface DraftResponse extends RenderSnapshot {
    saved: boolean;
    savedFile?: string;
    /**
     * Right before saving, disk differed from the client's base (baseRaw) (= it was rewritten
     * externally first).
     */
    conflict: boolean;
    /** New base (after a normal save = what was written; on conflict = current disk content). */
    raw: string;
    /** Only on conflict: current body on disk (to reflect into the editor). */
    body?: string;
}

/** Response of GET /api/doc?file=<id>.md (current content on disk. Used to reflect external
 * updates to our own file via HMR (when not dirty)). */
interface DocResponse extends RenderSnapshot {
    raw: string;
    frontmatter: DraftFrontmatter;
    body: string;
}

/** Response of GET /api/nav?current=<docId> (inner html of `#nav-groups`). */
interface NavResponse {
    accentColor?: string;
    iconImages?: string;
    translatedLanguages?: string[];
    html: string;
    siteTitle?: string;
    siteIcon?: string;
    rootJump?: string;
}

/**
 * Response of GET /api/page?route=<path> (only the parts swapped on doc switch; 404 for non-doc
 * routes).
 */
interface PageResponse {
    title: string;
    html: string;
    errors: string[];
    boot: Boot;
}

interface ResourcePage {
    versionManifest?: string;
    sourceFile?: string;
    path: string;
    title: string;
    html: string;
}

/** Shape apply() / reflectExternal() actually use (both DraftResponse and DocResponse fit). */
type ExternalSnapshot = RenderSnapshot & {
    raw: string;
    frontmatter?: DraftFrontmatter;
    body?: string;
};

/**
 * One /api/lint finding. range is 0-indexed [start, end) relative to the body string (= the
 * same coordinate system as the CM doc).
 */
interface LintFinding {
    ruleId: string;
    message: string;
    range: readonly [number, number];
}

/**
 * One main-content element <-> source line mapping (el = preview element, [ln, end] = matching
 * body line range).
 */
interface Corr {
    ln: number;
    end: number;
    el: HTMLElement;
}

// Relies on the editor page's static DOM (serve.ts editorAside), so elements are assumed to exist.
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// Boot data of the open doc. A doc switch (client-side navigation, end of this file) does not
// rebuild the sidebar / panel DOM; it only replaces this, the CM contents and the main html.
let boot = JSON.parse($("boot").textContent ?? "{}") as Boot;
const localWorkspaceLabel =
    workspaceId() === "local" ? (boot.workspaceLabel ?? t("Local workspace")) : undefined;
const initialResource = boot.resource;
delete boot.resource;
let siteTitle = boot.siteTitle;
let siteIcon = boot.siteIcon;
const localeUrl = (path: string): string => {
    const url = new URL(path, workspacePage());
    url.searchParams.set("lang", boot.contentLanguage ?? boot.defaultLang);
    const revision = workspaceConnection()?.revision;
    if (revision) url.searchParams.set("version", revision.version);
    const manifest = workspaceConnection()?.manifest;
    if (revision && manifest) url.searchParams.set("manifest", manifest);
    return clientPath(url.pathname) + url.search + url.hash;
};
const localeFetch = (
    url: string,
    init: RequestInit = {},
    id = workspaceId(),
    language = boot.contentLanguage ?? boot.defaultLang,
): Promise<Response> =>
    workspaceFetch(
        url,
        {
            ...init,
            headers: { ...init.headers, "x-docs-language": language },
        },
        id,
    );
const workspace = document.querySelector("main") as HTMLElement;
type ResourceView = ResourcePage & { element: HTMLElement; dispose?: () => void };
let resourceView: ResourceView | undefined;
let mainEl = workspace.querySelector(".preview-content") as HTMLElement;
const patchPreview = createPreviewUpdater(mainEl);
workspace.addEventListener("docs:reading-content", (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    const template = document.createElement("template");
    template.innerHTML = (event as CustomEvent<string>).detail;
    patchPreview.remember(event.target, template.content);
});
const updatePreview = (fragment: DocumentFragment): void => {
    patchPreview(mainEl, fragment);
};
mountUiLanguage();
mountFileViewers();
mountPlugins();
mountLiveResourceTabs();
mountResourceEditors();
mountResourceLibrary((file, line) => openFileEditor(file, line));
document.addEventListener("docs:subformat-saved", (event) => {
    const { file, workspace = workspaceId() } = (
        event as CustomEvent<{ file: string; workspace?: string }>
    ).detail;
    void workspaceTextfiles(workspace).reloadChanged([file]);
});

setLanguageCatalogLoader(async () => {
    const response = await localeFetch("/api/languages");
    if (!response.ok) throw new Error(response.statusText);
    return (await response.json()) as LanguageEntry[];
});
for (const option of $<HTMLSelectElement>("fm-lang").options)
    rememberLanguageName(option.value, option.dataset.name ?? option.value);

let catalogWorkspace = "";
const updateLanguageControls = (): void => {
    const lang = $<HTMLSelectElement>("fm-lang");
    // Declared languages belong to a workspace's manifest.
    if (catalogWorkspace !== workspaceId()) {
        catalogWorkspace = workspaceId();
        resetLanguageCatalog();
    }
    const language = boot.contentLanguage ?? boot.defaultLang;
    const existing = new Set(boot.translatedLanguages ?? [boot.sourceLanguage ?? boot.defaultLang]);
    const current = new Map([...lang.options].map((option) => [option.value, option]));
    // With a lazily loaded list the select holds this document's languages only.
    const lazy = lang.dataset.catalog !== undefined;
    const codes = lazy ? [...new Set([...existing, language])] : [...current.keys()];
    const unnamed: string[] = [];
    const options = codes
        .map((code) => {
            const name = knownLanguageName(code);
            if (name === undefined) unnamed.push(code);
            const option = current.get(code) ?? new Option("", code);
            const label = name ?? option.dataset.name ?? code;
            if (option.dataset.name !== label) {
                option.dataset.name = label;
                option.text = `${label} (${code})`;
            }
            return option;
        })
        .sort(
            (a, b) =>
                Number(existing.has(b.value)) - Number(existing.has(a.value)) ||
                (a.dataset.name ?? "").localeCompare(b.dataset.name ?? ""),
        );
    const source = boot.sourceLanguage ?? boot.defaultLang;
    if (lang.dataset.source !== source) lang.dataset.source = source;
    if (lang.dataset.readOnly !== String(!!boot.readOnly))
        lang.dataset.readOnly = String(!!boot.readOnly);
    for (const option of options) {
        const added = String(existing.has(option.value));
        if (option.dataset.added !== added) option.dataset.added = added;
        const disabled = !!boot.readOnly && !existing.has(option.value);
        if (option.disabled !== disabled) option.disabled = disabled;
    }
    // Unchanged options stay in place so that observers of the select are not woken.
    if (
        options.length !== lang.options.length ||
        options.some((option, index) => lang.options[index] !== option)
    )
        lang.replaceChildren(...options);
    if (lang.value !== language) lang.value = language;
    applyUiLanguage();
    // A translation added elsewhere arrives as a code; its name comes with the list.
    if (unnamed.length && lazy)
        void loadLanguageCatalog().then(
            () => {
                if (unnamed.some((code) => knownLanguageName(code) !== undefined))
                    updateLanguageControls();
            },
            () => {},
        );
};
updateLanguageControls();

const statusEl = $("status");
let renderRevision = 0;
const setPreviewState = (
    state: FilePreview["state"],
    message = "",
    files?: readonly string[],
): void => {
    const currentBoot = boot;
    const doc = view.state.doc;
    // Changes can originate inside CodeMirror's update listener.
    queueMicrotask(() => {
        if (boot !== currentBoot || view.state.doc !== doc) return;
        const previews = new Map(Object.entries(view.state.field(filePreviewState).previews));
        for (const { file } of fileReferences(
            doc.toString(),
            view.state.field(previewSettingsState, false),
            view.state.field(fileOriginState, false),
        )) {
            if (!files || files.includes(file)) previews.set(file, { state, message });
        }
        view.dispatch({ effects: setFilePreviews.of(Object.fromEntries(previews)) });
        textfiles.setPreviews(Object.fromEntries(previews));
    });
};
const applyFilePreviews = (results: FilePreviewResults, blocked: readonly string[] = []): void => {
    const previous = view.state.field(filePreviewState).previews;
    view.dispatch({
        effects: setFilePreviews.of(
            Object.fromEntries(
                Object.entries(results).map(([file, errors]) => [
                    file,
                    {
                        state: errors.length
                            ? "error"
                            : blocked.length && previous[file]?.state !== "valid"
                              ? "pending"
                              : "valid",
                        message: errors.length
                            ? errors.join("\n")
                            : previous[file]?.state !== "valid"
                              ? blocked.join("\n")
                              : "",
                    },
                ]),
            ),
        ),
    });
    boot.filePreviews = results;
    textfiles.setPreviews(view.state.field(filePreviewState).previews);
};
document.addEventListener("docs:ui-language", () => {
    view.dispatch({ effects: setFilePreviews.of(view.state.field(filePreviewState).previews) });
});
const autosaveEl = $<HTMLInputElement>("opt-autosave");

let validationDeferred = false;
const autovalidateEl = $<HTMLInputElement>("opt-autovalidate");
autovalidateEl.checked = localStorage.getItem("docs-edit:autovalidate") === "1";

const AUTOSAVE_KEY = "docs-edit:autosave";
const CORR_KEY = "docs-edit:corr";

let dirty = false;
// Notification hook for HMR (the hmr.ts client script). Passes dirty so unsaved edits are not
// lost to a reload on external change. This bundle runs before the HMR script at the end of the
// page, so the reference is looked up each time.
const hmr = (): HmrBridge | undefined => (window as unknown as { __docsHmr?: HmrBridge }).__docsHmr;
const setSaveState = (state: "pending" | "saving" | "saved" | "error"): void => {
    const button = $("save");
    button.hidden = autosaveEl.checked;
    button.dataset.state = state;
    const label = {
        pending: "Unsaved changes",
        saving: "Saving",
        saved: "Saved",
        error: "Save failed",
    }[state];
    button.dataset.i18nTitle = label;
    button.dataset.i18nAriaLabel = label;
    button.title = t(label);
    button.setAttribute("aria-label", t(label));
};
const setDirty = (v: boolean): void => {
    dirty = v;
    const pending =
        v || [...textfileWorkspaces.values()].some((files) => files.hasUnsavedChanges());
    setSaveState(pending ? (autosaveEl.checked ? "saving" : "pending") : "saved");
    hmr()?.setDirty?.(
        v ||
            hasConflictDraft() ||
            hasManifestDraft() ||
            hasSubformatDraft() ||
            [...textfileWorkspaces.values()].some((files) => files.hasUnsavedChanges()) ||
            panes.some((pane) => pane.readingDrafts?.size) ||
            panes.some((pane) =>
                [...pane.drafts.values()].some(
                    (draft) =>
                        draft.boot !== boot &&
                        (draft.dirty ||
                            (draft.fileEditor?.element.dataset.dirty === "true" &&
                                !draft.fileEditor.element.dataset.cached)),
                ),
            ),
    );
};
document.addEventListener("docs:manifest-draft", () => setDirty(dirty));
let corrOn = false;
let ranges: Corr[] = [];
let lastBlockLines: number[] = boot.blockLines ?? [];
// Base compared against disk right before saving. Updated to "current disk content" both on a
// successful save (our write) and when reflecting a conflict (external write), so autosave
// doesn't miss the next external change.
let baseRaw = boot.baseRaw;
// True only while reflectExternal() rewrites the CM doc, suppressing the updateListener's
// docChanged handler (= onChange -> dirty/autosave/render). Otherwise a wasteful loop of
// "autosave the content just reflected" would run right after reflecting.
let suppressChange = false;
// While a conflict awaits a choice, autosave retries are paused. Manual saves
// (button / Mod-s) are always attempted (an explicit request to confirm again).
let conflictPending = false;

const setStatus = (text: string, err = false): void => {
    statusEl.dataset.i18n = text;
    statusEl.textContent = t(text);
    statusEl.classList.toggle("err", err);
};

const readFm = (): DraftFrontmatter => ({
    title: boot.title,
    lang: boot.docLanguage ?? "",
});

// Reflect a conflict (disk frontmatter -> form). Inverse of readFm. Assigning value
// programmatically doesn't fire input events, so it doesn't trigger onChange (= marking dirty).
const applyFm = (fm: DraftFrontmatter | undefined): void => {
    boot.title = fm?.title ?? "";
    boot.docLanguage = fm?.lang;
};

const debounce = (ms: number, fn: () => void): (() => void) => {
    let timer: number | undefined;
    return () => {
        const scheduledBoot = boot;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            if (boot === scheduledBoot) fn();
        }, ms);
    };
};

// ── Correspondence view (main-content elements <-> source lines) ───────────
// On the CM side, matching lines get a line decoration; in the preview, elements get corr-hi.
const setCorr = StateEffect.define<{ from: number; to: number } | null>();
const corrLine = Decoration.line({ class: "cm-corrline" });
const corrField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
        let next = deco.map(tr.changes);
        for (const e of tr.effects) {
            if (!e.is(setCorr)) {
                continue;
            }
            if (e.value == null) {
                next = Decoration.none;
                continue;
            }
            const { doc } = tr.state;
            const from = Math.max(1, Math.min(e.value.from, doc.lines));
            const to = Math.max(from, Math.min(e.value.to, doc.lines));
            const marks: ReturnType<typeof corrLine.range>[] = [];
            for (let ln = from; ln <= to; ln++) {
                marks.push(corrLine.range(doc.line(ln).from));
            }
            next = Decoration.set(marks);
        }
        return next;
    },
    provide: (f) => EditorView.decorations.from(f),
});

// ── Lint highlighting ─────────────────────────────────────────────────────
// Spelling: left to the browser's built-in spellcheck (the CM content's lang = the doc
// language's spellcheckLang).
// Prose lint: call the server's /api/lint (the doc language's adapter, e.g. textlint for `ja`)
// debounced and turn the offsets directly into mark decorations (body string = CM doc, so no
// coordinate conversion).
const setLintFindings = StateEffect.define<LintFinding[]>();
const setCodeFindings = StateEffect.define<LintFinding[]>();
const lintDecorations = (
    effect: typeof setLintFindings,
    className: string,
    clearOnChange: boolean,
) =>
    StateField.define<DecorationSet>({
        create: () => Decoration.none,
        update(deco, tr) {
            let next = clearOnChange && tr.docChanged ? Decoration.none : deco.map(tr.changes);
            for (const e of tr.effects) {
                if (!e.is(effect)) {
                    continue;
                }
                const { doc } = tr.state;
                const marks = e.value
                    .filter((t) => t.range[0] < t.range[1] && t.range[1] <= doc.length)
                    .map((t) =>
                        Decoration.mark({
                            class: className,
                            attributes: { title: `${t.message} (${t.ruleId})` },
                        }).range(t.range[0], t.range[1]),
                    )
                    .sort((a, b) => a.from - b.from);
                next = Decoration.set(marks);
            }
            return next;
        },
        provide: (f) => EditorView.decorations.from(f),
    });

const lintField = lintDecorations(setLintFindings, "cm-lint", false);
const codeLintField = lintDecorations(setCodeFindings, "cm-code-diagnostic", true);

// ── Code fence background ────────────────────────────────────────────────
// Paint fenced/indented code blocks with line decorations in a background color matching the
// preview (`pre` in serve.ts). No mark decoration on tags.monospace: consecutive blank lines
// make lezer-markdown merge them into one CodeText node, and a mark decoration spanning it
// desyncs CM's view layer (see the tags.monospace comment below). Line decorations only add a
// class to the line's outer div without spanning content, so they avoid the same problem.
const codeLine = Decoration.line({ class: "cm-codeline" });
const computeCodeLines = (state: EditorState): DecorationSet => {
    const marks: ReturnType<typeof codeLine.range>[] = [];
    syntaxTree(state).iterate({
        enter: (node) => {
            if (!CODE_BLOCK_NODE_NAMES.has(node.name)) {
                return;
            }
            const fromLine = state.doc.lineAt(node.from).number;
            const toLine = state.doc.lineAt(node.to).number;
            for (let ln = fromLine; ln <= toLine; ln++) {
                marks.push(codeLine.range(state.doc.line(ln).from));
            }
        },
    });
    return Decoration.set(marks);
};
const codeBlockField = StateField.define<DecorationSet>({
    create: (state) => computeCodeLines(state),
    update(deco, tr) {
        return tr.docChanged ? computeCodeLines(tr.state) : deco.map(tr.changes);
    },
    provide: (f) => EditorView.decorations.from(f),
});

const runLint = async (automatic = false): Promise<LintFinding[] | undefined> => {
    if (automatic && !autoValidationReady()) return;
    const doc = view.state.doc;
    const currentBoot = boot;
    const res = await localeFetch("/api/lint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            body: doc.toString(),
            lang: boot.docLanguage || boot.defaultLang,
        }),
    });
    if (!res.ok) throw new Error(`Validation failed: ${res.status}`);
    const { findings } = (await res.json()) as { findings: LintFinding[] };
    if (view.state.doc !== doc || boot !== currentBoot || (automatic && !autoValidationReady()))
        return;
    view.dispatch({ effects: setLintFindings.of(findings) });
    return findings;
};

// ── Insertion autocomplete ────────────────────────────────────────────────
// The slash palette inserts code fences and file links from the shared vocabulary.
const toSnippet = (sample: string): string => sample.replace(/<([^<>\n]+)>/g, "${$1}");

const buildSlash = (): Completion[] => {
    const o: Completion[] = [
        snippetCompletion("\n![${label}](${path})\n", {
            label: "/file",
            detail: t("File preview"),
            type: "keyword",
            section: t("Templates"),
        }),
        snippetCompletion("\n## ${h}\n", {
            label: "/h2",
            detail: t("heading"),
            type: "keyword",
            section: t("Templates"),
        }),
        snippetCompletion("\n### ${h}\n", {
            label: "/h3",
            detail: t("subheading"),
            type: "keyword",
            section: t("Templates"),
        }),
    ];
    for (const l of boot.codeLanguages) {
        o.push(
            snippetCompletion(
                `\n${toSnippet(CODE_TEMPLATES[l] ?? `\`\`\`${l}\n<code>\n\`\`\``)}\n`,
                {
                    label: CODE_TEMPLATES[l] ? `/${l}` : `/code-${l}`,
                    detail: t("code fence"),
                    type: "keyword",
                    section: t("Templates"),
                },
            ),
        );
    }
    for (const f of boot.figures) {
        o.push(
            snippetCompletion(`\n![](${f})\n`, {
                label: `/file:${f}`,
                detail: t("figure reference"),
                type: "class",
                section: t("Figures"),
            }),
        );
    }
    for (const d of boot.docs) {
        o.push({
            label: `/link:${d.ref}`,
            detail: d.title,
            type: "variable",
            section: t("Doc links"),
            apply: `[${d.title}](${termFileUrl(d.ref)})`,
        });
    }
    for (const term of boot.terms) {
        if (!isTermFile(term.id)) continue;
        o.push({
            label: `/term:${term.id}`,
            detail: term.name,
            info: term.definition,
            type: "text",
            section: t("Terms"),
            apply: `[](${termFileUrl(term.id)})`,
        });
    }
    return o;
};
// Candidate data (figures / docs / terms) comes from boot, so rebuild it on every doc switch
// (so docs added or renamed elsewhere show up in the next doc's completions).
let SLASH: Completion[] = [];
let DOC_REF_OPTS: Completion[] = [];
const rebuildCompletions = (): void => {
    SLASH = buildSlash();
    DOC_REF_OPTS = boot.docs.map((d) => ({
        label: termFileUrl(d.ref),
        detail: d.title,
        type: "variable",
    }));
};
rebuildCompletions();
document.addEventListener("docs:ui-language", rebuildCompletions);

// Inside code blocks (fenced/indented/inline), `/` occurs naturally (paths, JSX,
// comments, etc.), so insertion completion never fires there (otherwise Enter/Up/Down get
// captured by completion, and an accidental snippet completion makes the selection jump to a
// field position or inserts unwanted characters).
const CODE_NODE_NAMES = new Set([...CODE_BLOCK_NODE_NAMES, "InlineCode"]);
const inCodeContext = (ctx: CompletionContext): boolean => {
    for (
        let node: SyntaxNode | null = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
        node;
        node = node.parent
    ) {
        if (CODE_NODE_NAMES.has(node.name)) {
            return true;
        }
    }
    return false;
};

const docsComplete = (
    ctx: CompletionContext,
): CompletionResult | null | Promise<CompletionResult | null> => {
    const schema = schemaCompletion(ctx);
    if (schema !== undefined) return schema;
    if (inCodeContext(ctx)) {
        return null;
    }
    const directory = manifestDirectory(boot.origin);
    const paths = filePathCompletion(
        ctx,
        [
            ...DOC_REF_OPTS,
            ...boot.terms
                .filter((term) => isTermFile(term.id) && term.id.startsWith(directory))
                .map((term) => ({
                    label: termFileUrl(term.id.slice(directory.length)),
                    detail: term.name,
                    info: term.definition,
                    type: "text",
                })),
        ],
        boot.origin,
    );
    if (paths !== undefined) return paths;
    const slashM = ctx.matchBefore(/\/[^\s/]*/);
    if (
        slashM &&
        (slashM.from === 0 || /\s/.test(ctx.state.sliceDoc(slashM.from - 1, slashM.from)))
    ) {
        return { from: slashM.from, options: SLASH, validFor: /^\/[^\s]*$/ };
    }
    if (ctx.explicit) {
        return { from: ctx.pos, options: SLASH };
    }
    return null;
};

// ── CodeMirror ────────────────────────────────────────────────────────────
// CM colors follow the --doc-* palette (so the 3-state theme switch applies as-is). Headings keep
// weight 400 and are distinguished by color.
const MONO_FONT = "var(--editor-font, var(--doc-mono))";
const theme = EditorView.theme({
    "&": {
        backgroundColor: "transparent",
        color: "var(--doc-fg-2)",
        fontSize: "12.5px",
        height: "100%",
    },
    ".cm-content": {
        fontFamily: MONO_FONT,
        fontVariantLigatures: "none",
        fontKerning: "none",
        caretColor: "var(--doc-fg)",
        // The last line sticks to the bottom edge and is hard to read, so reserve 20 blank
        // lines of bottom padding to let it scroll up to a comfortable position.
        paddingBottom: "20lh",
    },
    ".cm-scroller": { fontFamily: MONO_FONT, lineHeight: "20px" },
    ".cm-line": { minHeight: "20px" },
    ".cm-gutterElement": { lineHeight: "20px", fontVariantNumeric: "tabular-nums" },
    ".cm-gutters": { backgroundColor: "transparent", color: "var(--doc-fg-3)", border: "none" },
    ".cm-panels": {
        backgroundColor: "var(--c-bg1)",
        color: "var(--c-fg)",
        borderColor: "var(--c-line)",
    },
    ".cm-panel .cm-textfield, .cm-panel .cm-button": {
        background: "var(--c-surface)",
        color: "var(--c-fg)",
        borderColor: "var(--c-line)",
    },
    ".cm-panel .cm-button:hover, .cm-panel .cm-button:active": {
        background: "var(--c-raised)",
    },
    ".cm-selectionMatch, .cm-matchingBracket": {
        backgroundColor: "color-mix(in srgb, var(--c-info) 22%, transparent)",
    },
    ".cm-nonmatchingBracket": {
        backgroundColor: "color-mix(in srgb, var(--c-danger) 24%, transparent)",
    },
    ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--c-warn) 25%, transparent)" },
    ".cm-searchMatch-selected": {
        backgroundColor: "color-mix(in srgb, var(--c-accent) 38%, transparent)",
    },
    ".cm-activeLine, .cm-activeLineGutter": {
        backgroundColor: "light-dark(rgb(0 0 0 / 5%), rgb(255 255 255 / 6%))",
    },
    ".cm-corrline": {
        backgroundColor: "color-mix(in srgb, var(--doc-accent) 16%, transparent)",
    },
    // Background of fenced/indented code blocks (same mix as `pre` in the preview).
    ".cm-codeline": {
        backgroundColor: "color-mix(in srgb, currentColor 8%, transparent)",
    },
    // Prose lint findings (/api/lint). Spelling is left to the browser's built-in spellcheck
    // (its native squiggles show as-is, so CM adds no separate style).
    ".cm-lint": {
        textDecoration: "underline wavy",
        textDecorationColor: "var(--doc-warn, #b97600)",
        textUnderlineOffset: "3px",
        cursor: "help",
    },
    // Completion info panel (custom syntax sample + attributes): show the sample's newlines /
    // indentation as-is. The selector is `.cm-tooltip.cm-completionInfo` to beat the default
    // white-space (autocomplete's baseTheme uses the same two classes with `pre-line`, which
    // collapses indentation).
    ".cm-tooltip": {
        backgroundColor: "var(--doc-panel)",
        color: "var(--doc-fg)",
        border: "1px solid var(--doc-border)",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
        backgroundColor: "var(--c-raised)",
        color: "var(--c-fg)",
    },
    ".cm-completionDetail, .cm-completionSection": { color: "var(--doc-fg-3)" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail": { color: "inherit" },
    ".cm-tooltip.cm-completionInfo": {
        whiteSpace: "pre-wrap",
        fontFamily: MONO_FONT,
        fontSize: "11.5px",
        lineHeight: "1.7",
    },
    "&.cm-focused": { outline: "none" },
    ".cm-cursor": { borderLeftColor: "var(--doc-fg)" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
        backgroundColor: "color-mix(in srgb, var(--doc-accent) 25%, transparent)",
    },
});
// tags.monospace (InlineCode/CodeText) is intentionally left uncolored: with several consecutive
// blank lines in fenced code (lezer-markdown merges them, blank lines included, into one CodeText
// node), its mark decoration spans the blank lines, CM's view layer desyncs, and the blank lines
// visually disappear (the actual doc is fine; only the display breaks). Still reproducible with
// @lezer/markdown 1.7.2, so not fixed upstream; omitting this rule is the minimal workaround.
const mdHighlight = HighlightStyle.define([
    { tag: tags.heading, color: "var(--doc-accent-2)", fontWeight: "400" },
    { tag: tags.link, color: "var(--doc-accent)" },
    { tag: tags.url, color: "var(--doc-fg-3)" },
    { tag: tags.meta, color: "var(--doc-fg-3)" },
    { tag: tags.processingInstruction, color: "var(--doc-fg-3)" },
]);

// A doc switch reuses the same view and swaps the state per doc (view.setState, docStates), so
// extensions are built once and shared. The state is swapped to keep undo history per doc (shared
// history would let undo go back to the previous doc's content, and saving that would clobber
// another doc).
const textfileWorkspaces = new Map<string, ReturnType<typeof createTextfileEditors>>();
const workspaceTextfiles = (id: string) => {
    let files = textfileWorkspaces.get(id);
    if (!files) {
        files = createTextfileEditors(
            theme,
            (file) => {
                if (workspaceId() === id) schedulePreview([file]);
            },
            () => setDirty(dirty),
            id,
            () => autosaveEl.checked,
            (file, content) => autoCommit(id, file, content),
        );
        textfileWorkspaces.set(id, files);
    }
    return files;
};
let textfiles = workspaceTextfiles(workspaceId());
const revisionEditing = new Compartment();
const editorExtensions = (): Extension[] => [
    revisionEditing.of(EditorState.readOnly.of(!!boot.readOnly || !boot.file)),
    keymap.of([
        {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
                void save("manual");
                return true;
            },
        },
        {
            key: "Shift-Alt-f",
            preventDefault: true,
            run: () => {
                void validatePage();
                return true;
            },
        },
        indentWithTab,
    ]),
    editorSetup,
    gitBaseState.init(() => boot.gitBase),
    pageGitDiffState,
    pageIssues.field,
    toolIssues.field,
    inlineFoldButtons,
    codeFileButtons(() => boot.docId),
    previewSettingsState.init(() => boot.previews),
    fileOriginState.init(() => boot.origin),
    filePreviewState,
    textfiles.extension,
    markdown({ base: markdownLanguage }),
    autocompletion({
        override: [docsComplete],
        activateOnCompletion: (completion) => completion.type === "namespace",
    }),
    theme,
    syntaxHighlighting(mdHighlight),
    editorCodeHighlight(),
    corrField,
    lintField,
    codeLintField,
    codeBlockField,
    // Spellchecking is left to the browser; the content's lang (= its dictionary) is set per doc
    // from boot.spellcheckLang (applySpellcheckLang), not here.
    EditorView.contentAttributes.of({
        spellcheck: "true",
        autocorrect: "off",
        autocapitalize: "off",
    }),
    EditorView.updateListener.of((u) => {
        if (u.docChanged) {
            if (suppressChange) {
                suppressChange = false;
                return;
            }
            onChange();
            // Open the palette right after typing `/` or `:` (not word chars, so it won't
            // auto-trigger).
            let typed = "";
            for (const tr of u.transactions) {
                if (!tr.isUserEvent("input")) {
                    continue;
                }
                tr.changes.iterChanges((_fa, _ta, _fb, _tb, ins) => {
                    if (ins.length > 0) {
                        typed = ins.sliceString(ins.length - 1);
                    }
                });
            }
            const head = u.state.selection.main.head;
            if (
                typed === "/" ||
                (/^[:(| ]$/.test(typed) &&
                    schemaCompletion(new CompletionContext(u.state, head, false)) != null)
            ) {
                setTimeout(() => startCompletion(view), 0);
            }
        } else if (u.selectionSet) {
            highlightPreviewForCursor();
        }
        if (
            (u.selectionSet ||
                u.focusChanged ||
                syntaxTree(u.startState) !== syntaxTree(u.state)) &&
            validationDeferred &&
            autoValidationReady()
        ) {
            scheduleValidation();
        }
    }),
];

const view = new EditorView({
    state: EditorState.create({ doc: boot.body, extensions: editorExtensions() }),
    parent: $("cm"),
});
applyFilePreviews(boot.filePreviews);
if (boot.issues?.length) view.dispatch({ effects: pageIssues.set.of(boot.issues) });

const autoValidationReady = (): boolean =>
    !boot.readOnly &&
    autovalidateEl.checked &&
    !document.activeElement?.closest(".cm-textfile, .cm-textfile-controls") &&
    !isEditingCodeBlock(view);
const scheduleValidation = (): void => {
    validationDeferred = !autoValidationReady();
    validateSoon();
};

let codeToolBusy = false;
let applyingValidation = false;
const validatePage = async (automatic = false): Promise<void> => {
    if (boot.readOnly || !boot.file) return;
    if (automatic && !autoValidationReady()) {
        validationDeferred = true;
        return;
    }
    if (codeToolBusy) return;
    codeToolBusy = true;
    validationDeferred = false;
    const doc = view.state.doc;
    const currentBoot = boot;
    let validatedDoc = doc;
    const fm = JSON.stringify(readFm());
    try {
        const response = await localeFetch("/api/code-tool", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                file: boot.file,
                body: doc.toString(),
                action: "validate",
            }),
        });
        const result = (await response.json()) as {
            error?: string;
            changes?: { from: number; to: number; insert: string }[];
            findings?: LintFinding[];
        };
        if (
            view.state.doc !== doc ||
            boot !== currentBoot ||
            JSON.stringify(readFm()) !== fm ||
            (automatic && !autoValidationReady())
        ) {
            validationDeferred = true;
            return;
        }
        if (!response.ok) throw new Error(result.error ?? response.statusText);
        const changes = result.changes ?? [];
        applyingValidation = true;
        try {
            view.dispatch({
                changes,
                effects: setCodeFindings.of(result.findings ?? []),
                userEvent: "input.format",
                annotations: isolateHistory.of("full"),
            });
        } finally {
            applyingValidation = false;
        }
        validatedDoc = view.state.doc;
        const proseFindings = await runLint(automatic);
        await render();
        if (
            boot !== currentBoot ||
            view.state.doc !== validatedDoc ||
            JSON.stringify(readFm()) !== fm ||
            (automatic && !autoValidationReady())
        ) {
            validationDeferred = true;
            return;
        }
        const findings = [...(proseFindings ?? []), ...(result.findings ?? [])];
        if (findings.length || view.state.field(toolIssues.field).issues.length) {
            const issues = findings.map(({ range }) => ({
                kind: "validation" as const,
                line: validatedDoc.lineAt(Math.max(0, Math.min(range[0], validatedDoc.length)))
                    .number,
            }));
            view.dispatch({ effects: toolIssues.set.of(issues) });
            sidebarIssues.update();
        }
    } catch (error) {
        if (automatic && !autoValidationReady()) {
            validationDeferred = true;
        } else if (
            boot === currentBoot &&
            view.state.doc === validatedDoc &&
            JSON.stringify(readFm()) === fm
        ) {
            setStatus(String(error), true);
        }
    } finally {
        codeToolBusy = false;
        if (
            autoValidationReady() &&
            (boot !== currentBoot ||
                view.state.doc !== validatedDoc ||
                JSON.stringify(readFm()) !== fm ||
                validationDeferred)
        ) {
            scheduleValidation();
        }
    }
};

// The doc language's spellcheck dictionary (boot.spellcheckLang), re-applied on doc switch.
const applySpellcheckLang = (): void => {
    view.contentDOM.lang = boot.spellcheckLang;
};
applySpellcheckLang();

// ── Render / save ─────────────────────────────────────────────────────────
const post = async (url: "/api/render" | "/api/save"): Promise<DraftResponse> => {
    const res = await localeFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            file: boot.file,
            body: view.state.doc.toString(),
            ...(url === "/api/save"
                ? { frontmatter: readFm(), baseTitle: boot.baseTitle, baseRaw }
                : {}),
            textfiles: textfiles.previewFiles(),
        }),
    });
    if (!res.ok) {
        throw new Error(`${res.status} ${await res.text()}`);
    }
    return (await res.json()) as DraftResponse;
};

// Keep the active page, its live title and the ancestor breadcrumb in sync.
let pendingNavigationPath: string | undefined;
const updateNavLocation = (scrolling = false): void => {
    const header = $<HTMLAnchorElement>("site-title");
    if (!header.querySelector("form") && header.textContent !== (siteTitle ?? "dooc"))
        header.textContent = header.title = siteTitle ?? "dooc";
    header.dataset.title = siteTitle ?? "";
    if (boot.rootJump && /^https?:\/\//i.test(boot.rootJump))
        header.dataset.jumpUrl = boot.rootJump;
    else delete header.dataset.jumpUrl;
    const rootCurrent = (resourceView?.path ?? boot.path) === "/";
    const logo = $<HTMLImageElement>("site-icon");
    logo.hidden = !siteIcon;
    if (siteIcon) logo.src = siteIcon;
    else logo.removeAttribute("src");
    const docTitle = boot.title.trim() || boot.docId;
    document.title =
        resourceView?.title ??
        (docTitle === siteTitle ? docTitle : `${docTitle} — ${siteTitle ?? "dooc editor"}`);
    let tool: HTMLAnchorElement | null = null;
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
        "#nav-manifest a, #nav-files a, #nav-git a, #nav-library a, #nav-format a, #nav-subformats a, #nav-extensions a",
    )) {
        const current =
            resourceView !== undefined &&
            (["/_manifest", "/_git", "/_extensions", "/_llm", "/_subformats", "/_format"].includes(
                workspacePath(link.pathname),
            )
                ? workspacePath(link.pathname) === "/_format"
                    ? /^\/_format(?:[/?]|$)/.test(resourceView.path)
                    : resourceView.path === workspacePath(link.pathname)
                : workspacePath(link.pathname) === "/_library"
                  ? resourceView.path.startsWith("/_library") ||
                    /^\/_files\/(codeblocks|urls|url-previews|skills|dictionary|code)$/.test(
                        resourceView.path,
                    )
                  : resourceView.path.startsWith("/_files") &&
                    !/^\/_files\/(codeblocks|urls|url-previews|skills|dictionary|code)$/.test(
                        resourceView.path,
                    ));
        if (current) tool = link;
    }
    const item = rootCurrent
        ? undefined
        : resourceView
          ? [...document.querySelectorAll<HTMLAnchorElement>("[data-subformat-nav] > .nav-row > a")]
                .find((link) => workspacePath(link.pathname) === resourceView?.path)
                ?.closest<HTMLElement>("[data-doc-id]")
          : document.querySelector<HTMLElement>(
                `#nav-groups .nav-item[data-doc-id="${CSS.escape(boot.docId)}"]`,
            );
    const cur = item?.querySelector<HTMLAnchorElement>(":scope > .nav-row > a");
    // Reflect the current title (empty -> id, like the server's docDisplayName).
    const label = cur?.querySelector(".nav-label");
    if (cur && label && !resourceView) {
        if (label.textContent !== docTitle) label.textContent = docTitle;
        if (cur.getAttribute("title") !== docTitle) cur.setAttribute("title", docTitle);
    }
    focusNavTree(
        $("nav-groups"),
        pendingNavigationPath
            ? localeUrl(pendingNavigationPath)
            : rootCurrent
              ? header
              : (cur ?? tool),
        scrolling,
    );
};

const apply = (r: RenderSnapshot, keepLastValid = true, scrolling = false): void => {
    view.dispatch({ effects: pageIssues.set.of(r.issues ?? []) });
    sidebarIssues.update();
    if (r.frontmatter && boot.baseTitle === undefined) applyFm(r.frontmatter);
    if (view.state.field(gitBaseState) !== r.gitBase) {
        boot.gitBase = r.gitBase;
        view.dispatch({ effects: setGitBase.of(r.gitBase) });
    }
    if (r.sourceFile) boot.sourceFile = r.sourceFile;
    if (view.state.field(fileOriginState) !== r.origin) {
        boot.origin = r.origin;
        view.dispatch({ effects: setFileOrigin.of(r.origin) });
    }
    if (JSON.stringify(view.state.field(previewSettingsState)) !== JSON.stringify(r.previews)) {
        boot.previews = r.previews;
        view.dispatch({ effects: setPreviewSettings.of(r.previews) });
    }
    renderRevision++;
    const template = document.createElement("template");
    template.innerHTML = r.html;
    const errors = [
        ...new Set([
            ...r.errors,
            ...Object.entries(r.filePreviews).flatMap(([file, messages]) =>
                messages.map((message) =>
                    message.startsWith(`${file}:`) ? message : `${file}: ${t(message)}`,
                ),
            ),
        ]),
    ];
    applyFilePreviews(r.filePreviews, keepLastValid ? errors : []);
    if (errors.length && keepLastValid) {
        refreshLinkGraphs(mainEl, template.content);
        return;
    }
    // Keep the saved source bound to its open editor while the file watcher catches up.
    for (const viewer of template.content.querySelectorAll<HTMLElement>(
        "dooc-file-view[data-file]:not([data-source])",
    )) {
        const source = textfiles.openFileBase(viewer.dataset.file ?? "");
        if (source !== undefined) viewer.dataset.source = JSON.stringify(source);
    }
    updatePreview(template.content);
    tagCorrespondence(r.blockLines ?? []);
    highlightPreviewForCursor();
    updateNavLocation(scrolling);
    applyUiLanguage();
};

// Reflect a disk-side change made first (direct edit / git, etc.): replace the CM doc /
// front-matter form with the disk content and update the base. Two callers:
//   handleConflict when "reflect" is chosen = discard local unsaved edits in favor of disk.
//   HMR's onContent (handleContentChange) on an external change to our own file = called only
//   when not dirty (= no unsaved edits to discard).
const reflectExternal = (r: ExternalSnapshot, message: string): void => {
    delete boot.baseTitle;
    suppressChange = true;
    view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: r.body ?? "" },
    });
    applyFm(r.frontmatter);
    baseRaw = r.raw;
    apply(r);
    setDirty(false);
    setStatus(message);
};

// Choosing local adopts this disk version as the base; a later external write still conflicts.
const deferExternalConflict = (): void => {
    conflictPending = true;
    setSaveState("error");
    setStatus(t("Changed externally. Save to review the differences."), true);
};
const handleConflict = async (r: ExternalSnapshot): Promise<"local" | "external" | undefined> => {
    const currentBoot = boot;
    conflictPending = true;
    const choice = await chooseConflict(
        boot.sourceFile ?? boot.file,
        `${JSON.stringify(readFm(), null, 2)}\n\n${view.state.doc}`,
        `${JSON.stringify(r.frontmatter, null, 2)}\n\n${r.raw}`,
    );
    if (boot !== currentBoot) return;
    if (choice === "external") {
        reflectExternal(r, "Applied external changes");
        conflictPending = false;
    } else if (choice === "local") {
        baseRaw = r.raw;
        if (boot.baseTitle !== undefined) boot.baseTitle = r.frontmatter?.title ?? "";
        else applyFm(r.frontmatter);
        conflictPending = false;
    } else {
        setStatus(
            "Changed externally — keeping your changes (you'll be asked again on save)",
            true,
        );
    }
    return choice;
};

const render = async (): Promise<RenderSnapshot | undefined> => {
    const revision = ++renderRevision;
    const doc = view.state.doc;
    const currentBoot = boot;
    const fm = JSON.stringify(readFm());
    const files = JSON.stringify(textfiles.previewFiles());
    const isCurrent = () =>
        revision === renderRevision &&
        view.state.doc === doc &&
        boot === currentBoot &&
        JSON.stringify(readFm()) === fm &&
        JSON.stringify(textfiles.previewFiles()) === files;
    try {
        const result = await post("/api/render");
        if (!isCurrent()) return;
        apply(result);
        return result;
    } catch (e) {
        if (!isCurrent()) return;
        setPreviewState(
            "error",
            String(e),
            Object.entries(view.state.field(filePreviewState).previews)
                .filter(([, value]) => value.state === "loading")
                .map(([file]) => file),
        );
        setStatus(t("Failed to update preview: {error}", { error: String(e) }), true);
    }
};

// ── HMR: partial reflection of content (md/metadata/figures) ───────────────
// When the hmr.ts client script picks up a content change (excluding our own writes), it calls
// `window.__docsHmr.onContent(files)` (no reload). Here, given those files: for our own file,
// reflect the current disk content into the editor (do nothing if dirty); for other files,
// re-render the main content from the current edits and swap the nav too. CodeMirror's
// cursor/scroll/undo history and unsaved content are left untouched (for other files) / left
// untouched if dirty (for our own file).

// Refresh the tree and restore its expanded branches.
let navRevision = 0;
const refreshNav = async (): Promise<void> => {
    const revision = ++navRevision;
    const requestedBoot = boot;
    const requestedResource = resourceView;
    const pageId = [
        ...document.querySelectorAll<HTMLAnchorElement>("[data-subformat-nav] > .nav-row > a"),
    ]
        .find(
            (link) =>
                requestedResource?.path !== "/" &&
                workspacePath(link.pathname) === requestedResource?.path,
        )
        ?.closest<HTMLElement>("[data-doc-id]")?.dataset.docId;
    try {
        const res = await localeFetch(
            `/api/nav?current=${encodeURIComponent(boot.docId)}${resourceView ? `&res=${encodeURIComponent(resourceView.path.startsWith("/_library") || /^\/_format(?:[/?]|$)/.test(resourceView.path) ? resourceView.path.slice(1) : ["/_manifest", "/_git", "/_extensions", "/_llm", "/_subformats", "/_format"].includes(resourceView.path) ? resourceView.path.slice(1) : resourceView.path.slice("/_files".length).replace(/^\/|\/$/g, ""))}` : ""}`,
        );
        if (!res.ok) {
            return;
        }
        const data = (await res.json()) as NavResponse;
        if (
            revision !== navRevision ||
            boot !== requestedBoot ||
            document.querySelector("#nav-groups .dragging") ||
            document.querySelector(".nav-rename-form")
        )
            return;
        if (document.querySelector("#nav-docs .nav-drop-preview")) {
            document.addEventListener("docs:sidebar-drop-end", refreshNav, { once: true });
            return;
        }
        document.documentElement.style.setProperty("--project-accent", data.accentColor ?? "");
        const slot = document.querySelector<HTMLElement>("#site-icon-slot");
        if (slot && data.iconImages && slot.dataset.images !== data.iconImages) {
            slot.querySelector(".site-icon-variants, #site-icon")?.remove();
            slot.insertAdjacentHTML("afterbegin", data.iconImages);
            slot.dataset.images = data.iconImages;
        }
        siteTitle = data.siteTitle;
        siteIcon = data.siteIcon;
        boot.siteTitle = data.siteTitle;
        boot.siteIcon = data.siteIcon;
        boot.rootJump = data.rootJump;
        boot.translatedLanguages = data.translatedLanguages;
        updateLanguageControls();
        const navGroups = document.getElementById("nav-groups");
        if (navGroups) {
            updateNav(navGroups, data.html);
            sidebarIssues.update();
            if (resourceView && resourceView === requestedResource && pageId) {
                const link = navGroups.querySelector<HTMLAnchorElement>(
                    `[data-doc-id="${CSS.escape(pageId)}"] > .nav-row > a`,
                );
                if (link && resourceView.path !== workspacePath(link.pathname)) {
                    resourceView.path = workspacePath(link.pathname);
                    if (!pendingNavigationPath)
                        history.replaceState(
                            null,
                            "",
                            applicationHref(currentUrl(workspacePage().hash)),
                        );
                }
            }
            for (const pane of panes) {
                if (pane.workspace !== workspaceId()) continue;
                const state = pane === activePane ? boot : pane.draft?.boot;
                if (!state) continue;
                const link = navGroups.querySelector<HTMLAnchorElement>(
                    `[data-doc-id="${CSS.escape(state.docId)}"] > .nav-row > a`,
                );
                if (link) state.path = workspacePath(new URL(link.href).pathname);
            }
            if (currentPath !== boot.path) {
                currentPath = boot.path;
                if (!pendingNavigationPath)
                    history.replaceState(
                        null,
                        "",
                        applicationHref(currentUrl(workspacePage().hash)),
                    );
            }
        }
        updateNavLocation();
        applyUiLanguage();
    } catch {
        // best-effort: picked up again on the next change
    }
};

// Hook for reordering (serve.ts's nav DnD script) to re-fetch when a save failed (= the list
// diverged from disk). Shares this implementation instead of duplicating the nav refresh there.
(window as unknown as { __docsRefreshNav?: () => Promise<void> }).__docsRefreshNav = refreshNav;

// Watch events use physical paths; the save API keeps the document's stable ID.
const ownWatchPath = (): string => boot.sourceFile ?? `content/${boot.file}`;

let contentRevision = 0;
const handleContentChange = async (files: string[]): Promise<void> => {
    sidebarIssues.refresh();
    const revision = contentRevision;
    const currentBoot = boot;
    const currentFiles = textfiles;
    if (
        document.querySelector(".nav-rename-form") ||
        document.body.classList.contains("resizing")
    ) {
        return;
    }
    if (saveTask) await saveTask;
    if (revision !== contentRevision || boot !== currentBoot) return;
    await currentFiles.reloadChanged(files);
    if (revision !== contentRevision || boot !== currentBoot) return;
    if (!boot.file) {
        await refreshNav();
        if (revision === contentRevision) pendingContentFiles = [];
        return;
    }
    let previewUpdated = false;
    if (files.some(isManifestFile) || files.some((file) => file.endsWith(".md"))) {
        try {
            const res = await localeFetch(`/api/doc?file=${encodeURIComponent(boot.file)}`);
            if (revision !== contentRevision || boot !== currentBoot) return;
            if (!res.ok) {
                setPreviewState("error", String(res.status));
                setStatus(
                    t("Failed to apply external changes: {error}", { error: res.status }),
                    true,
                );
                return;
            }
            const result = (await res.json()) as DocResponse;
            if (revision !== contentRevision || boot !== currentBoot) return;
            if (
                document.body.classList.contains("resizing") ||
                document.querySelector(".nav-rename-form")
            )
                return;
            const changed = result.raw !== baseRaw;
            if (dirty) {
                if (changed) deferExternalConflict();
            } else {
                // The disk check already includes a complete preview of the saved source.
                previewUpdated = !Object.keys(currentFiles.previewFiles()).length;
                if (changed) reflectExternal(result, "Applied external changes");
                else if (previewUpdated) apply(result);
            }
        } catch (e) {
            if (revision !== contentRevision || boot !== currentBoot) return;
            setPreviewState("error", String(e));
            setStatus(t("Failed to apply external changes: {error}", { error: String(e) }), true);
            return;
        }
    }
    // Other docs / figures / dooc.yaml: reflect changes to figures, file links and the
    // terms in the main content using the current edits, and swap the nav (list, order).
    if (revision !== contentRevision || boot !== currentBoot) return;
    if (!previewUpdated) await render();
    if (revision !== contentRevision || boot !== currentBoot) return;
    if (!resourceView && files.length === 1 && files[0] === ownWatchPath()) {
        pendingContentFiles = [];
        return;
    }
    await refreshNav();
    if (revision !== contentRevision || boot !== currentBoot) return;
    // Tool pages refresh their own state; remounting interrupts forms, drafts and running actions.
    if (
        !pendingNavigationPath &&
        resourceView &&
        !resourceView.element.querySelector("#files-manager") &&
        !fileEditor?.element.matches("form") &&
        !["/_manifest", "/_git", "/_extensions"].includes(resourceView.path)
    )
        await openResource(resourceView.path);
    if (revision === contentRevision && boot === currentBoot) pendingContentFiles = [];
};

// Files from the server are already debounced (60ms, hmr.ts), but several change frames can still
// arrive in quick succession, so the client also batches them over 120ms into one call.
let pendingContentFiles: string[] = [];
const flushContent = debounce(120, () => {
    const files = [...new Set(pendingContentFiles)];
    if (files.length) void handleContentChange(files);
});

document.addEventListener("docs:resize-end", () => {
    if (pendingContentFiles.length) flushContent();
});

// mountHmr (below) merges setDirty into this object, so the order of the two does not matter.
(window as unknown as { __docsHmr?: HmrBridge }).__docsHmr = {
    ...(hmr() ?? ({} as HmrBridge)),
    onContent: (files: string[]) => {
        invalidateWorkspaceOptions();
        // Staging and updates to another ref leave the live document untouched.
        // The status read below refreshes comparisons when this workspace's HEAD moves.
        if (files.every((file) => file === ".git/index" || file === ".git/HEAD")) return;
        contentRevision++;
        renderRevision++;
        setPreviewState(
            "loading",
            "",
            files.includes(ownWatchPath()) ||
                files.includes(`locales/${boot.contentLanguage}/${ownWatchPath()}`)
                ? undefined
                : files,
        );
        pendingContentFiles.push(...files);
        flushContent();
    },
};
mountHmr("edit");
mountIdentity();
mountFileUpload();
mountExtensions();

type SaveMode = "manual" | "automatic" | "implicit";
let saveTask: Promise<void> | undefined;
let queueSave: ((mode: SaveMode) => void) | undefined;
const save = (mode: SaveMode = "implicit"): Promise<void> => {
    if (saveTask) {
        queueSave?.(mode);
        return saveTask;
    }
    saveTask = savePending(mode).finally(() => {
        queueSave = undefined;
        saveTask = undefined;
    });
    return saveTask;
};
// Navigation waits for the whole task, including a later explicit save of new edits.
const savePending = async (mode: SaveMode): Promise<void> => {
    const page = boot;
    const files = textfiles;
    const editor = fileEditor;
    const current = () => boot === page && textfiles === files && fileEditor === editor;
    const doc = view.state.doc;
    const fm = JSON.stringify(readFm());
    let pending: SaveMode | undefined;
    let requestedFiles: string[] = [];
    queueSave = (next) => {
        if (!current() || next === "automatic") return;
        if (next === "manual") {
            if (mode === "automatic" || doc !== view.state.doc || fm !== JSON.stringify(readFm()))
                pending = next;
            requestedFiles = Object.keys(files.previewFiles());
        } else if (mode === "automatic") pending ??= next;
    };
    const saved = await saveCurrent(mode);
    if (!current() || (!saved && mode !== "automatic")) return;
    // An earlier file can be edited again while a later one is still being saved.
    const reviewedFiles = mode === "manual" || (mode === "implicit" && !!editor);
    const remaining = requestedFiles.some((file) => {
        const draft = files.snapshot(file);
        return draft.dirty && !(reviewedFiles && draft.error);
    });
    if (remaining) await savePending("manual");
    else if (dirty && (pending === "manual" || (pending === "implicit" && conflictPending)))
        await savePending("implicit");
};
const saveCurrent = async (mode: SaveMode = "implicit"): Promise<boolean | undefined> => {
    if (boot.readOnly) return;
    const savingBoot = boot;
    const savingFileEditor = fileEditor;
    // An embedded file in /api/save is a preview override. Persist it through its own editor.
    if (savingFileEditor || (mode === "manual" && textfiles.hasUnsavedChanges())) {
        const savingTextfiles = textfiles;
        await savingTextfiles.flush(mode !== "automatic");
        if (boot !== savingBoot || textfiles !== savingTextfiles || fileEditor !== savingFileEditor)
            return;
        if (!dirty) {
            setDirty(dirty);
            return true;
        }
    }
    const savingWorkspace = workspaceId();
    if (!boot.file) return;
    const savingDoc = view.state.doc;
    const savingFm = JSON.stringify(readFm());
    const savingTitle = boot.title;
    const savingFiles = JSON.stringify(textfiles.previewFiles());
    setSaveState("saving");
    $("save").setAttribute("aria-busy", "true");
    try {
        const r = await post("/api/save");
        if (r.saved && r.savedFile) autoCommit(savingWorkspace, r.savedFile, r.raw);
        if (boot !== savingBoot) return;
        if (r.conflict) {
            if (mode === "automatic") {
                deferExternalConflict();
                return;
            }
            if ((await handleConflict(r)) === "local") await saveCurrent();
            if (dirty) setSaveState("error");
            return;
        }
        baseRaw = r.raw;
        if (boot.baseTitle !== undefined) {
            if (boot.title === savingTitle) delete boot.baseTitle;
            else boot.baseTitle = r.frontmatter?.title ?? savingTitle;
        }
        // Credits this session on the next snapshot; a server without identities ignores it.
        void pageWorkspace(savingWorkspace)
            .request("history", { action: "contribute" })
            .catch(() => {});
        const language = boot.contentLanguage ?? boot.defaultLang;
        boot.translatedLanguages = [...new Set([...(boot.translatedLanguages ?? []), language])];
        const sameFiles = JSON.stringify(textfiles.previewFiles()) === savingFiles;
        if (!sameFiles) await render();
        if (boot !== savingBoot) return;
        if (view.state.doc !== savingDoc || JSON.stringify(readFm()) !== savingFm) {
            setSaveState(autosaveEl.checked ? "saving" : "pending");
            if (autosaveEl.checked) autosave();
            return true;
        }
        if (sameFiles) apply(r);
        sidebarIssues.refresh();
        updateLanguageControls();
        setDirty(false);
        conflictPending = false;
        setStatus("");
        return true;
    } catch (e) {
        if (boot === savingBoot) {
            setSaveState("error");
            setStatus(t("Failed to save: {error}", { error: String(e) }), true);
        }
    } finally {
        $("save").removeAttribute("aria-busy");
    }
};

const refresh = debounce(150, () => {
    void render();
    void refreshResourcePreview();
});
const schedulePreview = (files?: readonly string[]): void => {
    renderRevision++;
    setPreviewState("loading", "", files);
    refresh();
};
const autosave = debounce(1000, () => {
    if (dirty && autosaveEl.checked && !conflictPending) {
        void save("automatic");
    }
});
const validateSoon = debounce(600, () => {
    if (autovalidateEl.checked) void validatePage(true);
});
const onChange = (): void => {
    sidebarIssues.update();
    setDirty(true);
    schedulePreview();
    autosave();
    if (!applyingValidation) scheduleValidation();
};

// ── Correspondence view tagging / highlighting ───────────────────────────
// Zip the direct children of the main <article> with blockLines in block order (excluding the
// leading front-matter elements = errors / title / fullname). Full-listing blocks for figures
// or term definitions occasionally expand 1:N and shift everything after, but highlighting is
// correct up to the min index (a "good enough" display for a dev tool).
const clearPreviewHi = (): void => {
    for (const r of ranges) {
        r.el.classList.remove("corr-hi");
    }
};
const tagCorrespondence = (blockLines: number[]): void => {
    lastBlockLines = blockLines;
    ranges = [];
    const article = mainEl.querySelector("article");
    if (!article) {
        return;
    }
    const kids = ([...article.children] as HTMLElement[]).filter(
        (el) => !el.matches(".errors, .doc-title, h1, .fullname"),
    );
    const n = Math.min(kids.length, blockLines.length);
    for (let i = 0; i < n; i++) {
        const el = kids[i];
        const ln = blockLines[i];
        if (!el || ln == null) {
            continue;
        }
        const nextLn = blockLines[i + 1];
        el.dataset.ln = String(ln);
        ranges.push({ ln, end: nextLn == null ? 1e9 : nextLn - 1, el });
    }
};
const rangeForEl = (el: HTMLElement): Corr | undefined => ranges.find((x) => x.el === el);
// Line numbers jump to the preview block rendered from that line.
$("cm").addEventListener("click", (ev) => {
    const line = Number(
        (ev.target as Element).closest(".cm-lineNumbers .cm-gutterElement")?.textContent,
    );
    const el = line ? ranges.find((x) => line >= x.ln && line <= x.end)?.el : undefined;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.remove("search-flash");
    void el.offsetWidth; // Restart the animation on repeated jumps.
    el.classList.add("search-flash");
    setTimeout(() => el.classList.remove("search-flash"), 2600);
});
const highlightPreviewForCursor = (): void => {
    if (!corrOn) {
        return;
    }
    const line = view.state.doc.lineAt(view.state.selection.main.head).number;
    clearPreviewHi();
    const r = ranges.find((x) => line >= x.ln && line <= x.end);
    if (r) {
        r.el.classList.add("corr-hi");
        r.el.scrollIntoView({ block: "nearest" });
    }
};

// preview -> CM: hover highlights the matching lines and scrolls CM to them; click moves the
// cursor there and focuses.
workspace.addEventListener("mouseover", (ev) => {
    if (!mainEl.contains(ev.target as Node)) return;
    if (!corrOn) {
        return;
    }
    const el = (ev.target as HTMLElement).closest("[data-ln]") as HTMLElement | null;
    if (!el || !mainEl.contains(el)) {
        return;
    }
    const r = rangeForEl(el);
    if (!r) {
        return;
    }
    clearPreviewHi();
    el.classList.add("corr-hi");
    const { doc } = view.state;
    const at = doc.line(Math.max(1, Math.min(r.ln, doc.lines))).from;
    view.dispatch({
        effects: [
            setCorr.of({ from: r.ln, to: r.end }),
            EditorView.scrollIntoView(at, { y: "center" }),
        ],
    });
});
workspace.addEventListener("mouseleave", () => {
    if (!corrOn) {
        return;
    }
    view.dispatch({ effects: setCorr.of(null) });
    highlightPreviewForCursor();
});
workspace.addEventListener("click", (ev) => {
    if (!mainEl.contains(ev.target as Node)) return;
    if (!corrOn) {
        return;
    }
    const target = ev.target as HTMLElement;
    if (target.closest("a, button, input, textarea, select, summary, .plugin")) {
        return;
    }
    const el = target.closest("[data-ln]") as HTMLElement | null;
    if (!el) {
        return;
    }
    const r = rangeForEl(el);
    if (!r) {
        return;
    }
    const { doc } = view.state;
    const at = doc.line(Math.max(1, Math.min(r.ln, doc.lines))).from;
    view.dispatch({
        selection: { anchor: at },
        effects: [
            setCorr.of({ from: r.ln, to: r.end }),
            EditorView.scrollIntoView(at, { y: "center" }),
        ],
    });
    view.focus();
});

// ── Language / save controls ────────────────────────────────────────────
$("fm-lang").addEventListener("change", () => {
    const language = $<HTMLSelectElement>("fm-lang").value;
    updateLanguageControls();
    void changeLanguage(language);
});
$("fm-lang").addEventListener("docs:toggle-language", (event) => {
    void toggleTranslation((event as CustomEvent<string>).detail);
});
$("save").addEventListener("click", () => void save("manual"));

// ── Edit title and file name over the existing tree label ───────────────────────
const startRename = (id: string): void => {
    const existing = document.querySelector<HTMLFormElement>(".nav-rename-form");
    if (existing) {
        existing.requestSubmit();
        return;
    }
    const row = document.querySelector<HTMLElement>(
        `#nav-groups [data-doc-id="${CSS.escape(id)}"] > .nav-row`,
    );
    const link = row?.querySelector<HTMLAnchorElement>(":scope > a");
    if (!row || !link) return;
    const editingWorkspace = workspaceId();
    const active = boot.docId === id;
    const editingBoot = boot;
    const originalTitle = (active ? boot.title : link.textContent?.trim()) ?? "";
    let savedTitle = originalTitle;
    const originalSource = row.parentElement?.dataset.sourceFile ?? (active ? ownWatchPath() : "");
    if (!originalSource) return;
    const originalName = originalSource.split("/").pop() ?? boot.file;
    const form = document.createElement("form");
    form.id = "nav-rename-form";
    form.className = "nav-rename-form";
    form.title = t("Enter to save / Esc to cancel");
    const title = document.createElement("input");
    title.id = "fm-title";
    title.name = "title";
    title.value = originalTitle;
    title.setAttribute("aria-label", t("title"));
    const input = document.createElement("input");
    input.id = "pfile-input";
    input.name = "name";
    input.value = originalName;
    input.required = true;
    input.spellcheck = false;
    input.setAttribute("aria-label", t("File name"));
    input.addEventListener("input", () => input.setCustomValidity(""));
    form.append(title, input);
    const submit = document.createElement("button");
    submit.className = "nav-rename-save";
    submit.type = "submit";
    submit.setAttribute("form", form.id);
    submit.title = t("Save");
    submit.setAttribute("aria-label", t("Save"));
    submit.innerHTML = $("save").innerHTML;
    const cancel = document.createElement("button");
    cancel.className = "nav-rename-cancel";
    cancel.type = "button";
    cancel.title = t("Cancel");
    cancel.setAttribute("aria-label", t("Cancel"));
    cancel.innerHTML =
        '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>';
    row.insertBefore(
        submit,
        row.querySelector(":scope > .nav-tree-toggle, :scope > .nav-tree-spacer"),
    );
    row.insertBefore(cancel, submit);
    row.insertBefore(form, cancel);
    row.classList.add("renaming");
    const bounds = link.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    form.style.left = `${bounds.left - rowBounds.left}px`;
    form.style.width = `${bounds.width}px`;
    title.select();
    let busy = false;
    let closed = false;
    const end = (refocus = true): void => {
        if (closed) return;
        closed = true;
        const restoreFocus =
            form.contains(document.activeElement) ||
            document.activeElement === submit ||
            document.activeElement === cancel;
        form.remove();
        cancel.remove();
        submit.remove();
        row.classList.remove("renaming");
        if (refocus && restoreFocus) link.focus({ preventScroll: true });
        setStatus("");
        if (pendingContentFiles.length) flushContent();
        void refreshNav();
    };
    const cancelOnBlur = (ev: FocusEvent): void => {
        if (
            busy ||
            closed ||
            form.contains(ev.relatedTarget as Node) ||
            ev.relatedTarget === submit ||
            ev.relatedTarget === cancel
        )
            return;
        end(false);
        setStatus("");
    };
    form.addEventListener("focusout", cancelOnBlur);
    submit.addEventListener("focusout", cancelOnBlur);
    cancel.addEventListener("focusout", cancelOnBlur);
    cancel.addEventListener("click", () => end());
    const renameKey = (ev: KeyboardEvent): void => {
        if (ev.isComposing) return;
        if (ev.key === "Escape" && !busy) {
            ev.preventDefault();
            end();
            setStatus("");
            link.focus();
        } else if (ev.key === "Enter" && ev.currentTarget !== cancel) {
            ev.preventDefault();
            form.requestSubmit();
        }
    };
    form.addEventListener("keydown", renameKey);
    submit.addEventListener("keydown", renameKey);
    cancel.addEventListener("keydown", renameKey);
    form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        if (busy || boot !== editingBoot) return;
        const next = input.value.trim();
        if (!isDocumentFileName(next)) {
            input.setCustomValidity(t("Enter a file name ending in .md"));
            input.reportValidity();
            return;
        }
        busy = true;
        setPaneBusy(true);
        title.readOnly = input.readOnly = submit.disabled = cancel.disabled = true;
        void (async () => {
            try {
                if (workspaceId() !== editingWorkspace || boot !== editingBoot) return;
                if (active) {
                    await saveTask;
                    if (boot !== editingBoot) return;
                    if (boot.title !== title.value) {
                        boot.baseTitle ??= originalTitle;
                        boot.title = title.value;
                        setDirty(true);
                    }
                    if (dirty) await save();
                    if (dirty) throw new Error(t("Unsaved changes"));
                } else if (savedTitle !== title.value) {
                    const response = await localeFetch(
                        "/api/sidebar-title",
                        {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({ id, title: title.value, baseTitle: savedTitle }),
                        },
                        editingWorkspace,
                    );
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error ?? String(response.status));
                    savedTitle = title.value;
                }
                if (next === originalName) {
                    end();
                    return;
                }
                const res = await localeFetch(
                    "/api/rename",
                    {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({
                            file: `${id}.md`,
                            name: next,
                            sourceFile: originalSource,
                        }),
                    },
                    editingWorkspace,
                );
                const data = (await res.json()) as RenameResponse;
                if (!res.ok || !data.ok) throw new Error(data.error ?? String(res.status));
                for (const pane of panes) {
                    const state =
                        pane === activePane && pane.workspace === editingWorkspace
                            ? boot
                            : pane.drafts.get(editingWorkspace)?.boot;
                    if (state?.docId !== id) continue;
                    state.docId = data.id;
                    state.file = `${data.id}.md`;
                    state.sourceFile = data.sourceFile;
                    state.path = data.path;
                    state.title = title.value;
                }
                if (active && boot === editingBoot) {
                    syncPane();
                    history.replaceState(
                        null,
                        "",
                        applicationHref(currentUrl(workspacePage().hash)),
                    );
                }
                end();
                setStatus(t("Renamed to {filename}", { filename: next }));
            } catch (e) {
                setStatus(
                    t("Can't rename: {error}", {
                        error: e instanceof Error ? e.message : String(e),
                    }),
                    true,
                );
                if (form.contains(document.activeElement) || document.activeElement === submit)
                    input.focus();
            } finally {
                busy = false;
                setPaneBusy(false);
                title.readOnly = input.readOnly = submit.disabled = cancel.disabled = false;
            }
        })();
    });
};
// Keep the originating document and workspace when a placement dialog spans a pane switch.
const insertDroppedFiles = async (
    ev: DragEvent,
    pane: PreviewPane,
    pos?: number,
): Promise<void> => {
    const target = pane === activePane ? boot : pane.draft?.boot;
    if (!target || target.readOnly) return;
    const id = pane.workspace;
    try {
        const directory = manifestDirectory(target.origin);
        const items = droppedFiles(ev, id);
        const markdown = items.every((item) => MARKDOWN_EXTENSION.test(itemName(item)));
        const result = await placeFiles(items, id, {
            within: directory,
            review: markdown ? "ambiguous" : "new",
        });
        if (!result?.paths.length) return;
        const active = activePane === pane && boot === target;
        const draft = pane.drafts.get(id);
        const current = active ? view.state : draft?.boot === target ? draft.state : undefined;
        if (!current) return;
        const isLink = (path: string) =>
            MARKDOWN_EXTENSION.test(path) || Object.hasOwn(result.documents, path);
        const links = result.paths.map((path) => {
            const url = termFileUrl(path.slice(directory.length));
            const label = itemName(path)
                .replace(MARKDOWN_EXTENSION, "")
                .replace(/([\\[\]])/g, "\\$1");
            return isLink(path) ? `[${label}](${url})` : `![](${url})`;
        });
        const position = Math.min(pos ?? current.selection.main.head, current.doc.length);
        const line = current.doc.lineAt(position);
        const inline = result.paths.every(isLink);
        const from = inline ? position : line.text.trim() ? line.to : line.from;
        const insert =
            (inline || !line.text.trim() ? "" : "\n\n") + links.join(inline ? " " : "\n\n");
        const transaction = current.update({
            changes: { from, to: inline ? from : line.to, insert },
            selection: { anchor: from + insert.length },
            scrollIntoView: true,
        });
        if (active) {
            view.dispatch(transaction);
            view.focus();
        } else if (draft) {
            draft.state = transaction.state;
            draft.dirty = true;
            setDirty(dirty);
        }
    } catch (error) {
        await showNotice(error instanceof Error ? error.message : String(error));
    }
};
const cmBox = $("cm");
cmBox.addEventListener("dragover", (ev) => {
    if (!hasFileItems(ev) || boot.readOnly) return;
    ev.preventDefault();
    cmBox.classList.add("dropping");
});
cmBox.addEventListener("dragleave", (ev) => {
    if (!cmBox.contains(ev.relatedTarget as Node)) cmBox.classList.remove("dropping");
});
cmBox.addEventListener(
    "drop",
    (ev) => {
        cmBox.classList.remove("dropping");
        if (!hasFileItems(ev)) return;
        ev.preventDefault();
        ev.stopPropagation();
        void insertDroppedFiles(
            ev,
            activePane,
            view.posAtCoords({ x: ev.clientX, y: ev.clientY }) ?? undefined,
        );
    },
    true,
);
workspace.addEventListener("drop", (ev) => {
    if (!hasFileItems(ev) || !(ev.target instanceof Element) || ev.target.closest(".pane-resource"))
        return;
    const pane = panes.find((item) => item.element.contains(ev.target as Node));
    if (!pane) return;
    ev.preventDefault();
    void insertDroppedFiles(ev, pane);
});

// ── View settings (persisted in localStorage) ──────────────────────────────
autosaveEl.checked = localStorage.getItem(AUTOSAVE_KEY) !== "0";
setSaveState(dirty ? (autosaveEl.checked ? "saving" : "pending") : "saved");
autosaveEl.addEventListener("change", () => {
    setDirty(dirty);
    localStorage.setItem(AUTOSAVE_KEY, autosaveEl.checked ? "1" : "0");
    if (autosaveEl.checked && dirty) {
        void save();
    }
    if (autosaveEl.checked)
        void Promise.all([...textfileWorkspaces.values()].map((files) => files.flush()));
});
autovalidateEl.addEventListener("change", () => {
    localStorage.setItem("docs-edit:autovalidate", autovalidateEl.checked ? "1" : "0");
    if (autovalidateEl.checked) scheduleValidation();
});
const bindToggle = (id: string, key: string, dflt: boolean, on: (v: boolean) => void): void => {
    const el = $<HTMLInputElement>(id);
    const stored = localStorage.getItem(key);
    el.checked = stored == null ? dflt : stored === "1";
    el.addEventListener("change", () => {
        localStorage.setItem(key, el.checked ? "1" : "0");
        on(el.checked);
    });
    on(el.checked);
};
bindToggle("opt-corr", CORR_KEY, false, (v) => {
    corrOn = v;
    document.body.classList.toggle("corr", v);
    if (v) {
        tagCorrespondence(lastBlockLines);
        highlightPreviewForCursor();
    } else {
        clearPreviewHi();
        view.dispatch({ effects: setCorr.of(null) });
    }
});
// Header Git buttons show their name instead of an icon.
bindToggle("opt-git-labels", "docs-edit:git-labels", false, (enabled) => {
    document.body.classList.toggle("git-labels", enabled);
});
bindToggle("opt-line-wrap", "docs-edit:line-wrap", true, (enabled) => {
    document.body.classList.toggle("line-wrap-off", !enabled);
    document.dispatchEvent(new Event("docs:line-wrap"));
});
mountEditorSettings($("gear"));

let leavingPage = false;
const otherUnsaved = (): boolean =>
    hasConflictDraft() ||
    hasManifestDraft() ||
    hasSubformatDraft() ||
    panes.some((pane) => pane.readingDrafts?.size) ||
    [...textfileWorkspaces.values()].some((files) => files.hasUnsavedChanges()) ||
    panes.some((pane) =>
        [...pane.drafts.values()].some(
            (draft) =>
                draft.boot !== boot &&
                (draft.dirty ||
                    (draft.fileEditor?.element.dataset.dirty === "true" &&
                        !draft.fileEditor.element.dataset.cached)),
        ),
    );
if (globalThis.__doocConnections) {
    globalThis.__doocConnections.editor = {
        canPull: () => pullReady(),
        async openPullRequest(number) {
            const pane = activePane;
            const workspace = pane.workspace;
            const changed = () => new Error(t("Repository changed. Reload before continuing."));
            if (boot.readOnly || !Number.isSafeInteger(number) || number < 1) throw changed();
            await refreshWorkspaceOptions(pane);
            const project = projectFor(workspace);
            if (!project) throw changed();
            const request = await reviewRequest(workspace, project, number);
            const selector = workspacePickers.get(pane.id)?.selector;
            if (
                pane !== activePane ||
                pane.workspace !== workspace ||
                panes.length !== 1 ||
                paneBusy ||
                !selector ||
                selector.disabled ||
                selector.value !== workspace ||
                projectFor(workspace)?.branch !== request.base
            )
                throw changed();
            await selectPaneWorkspace(pane, selector, "review", request);
        },
        async flushEdits() {
            await saveTask;
            if (dirty || fileEditor) await save("manual");
            await Promise.all([...textfileWorkspaces.values()].map((files) => files.flush()));
            if (dirty || otherUnsaved()) throw new Error(t("Save changes before continuing."));
        },
    };
}
window.addEventListener("beforeunload", (ev) => {
    if (!leavingPage && (dirty || otherUnsaved())) {
        ev.preventDefault();
        // Chrome compatibility (some versions show no prompt with preventDefault alone).
        ev.returnValue = "";
    }
});

// ── Doc switching (client-side navigation) ────────────────────────────────
// The sidebar (nav) keeps the same DOM for the whole editing session, since reloading the page
// on a doc link would lose the scroll position / search query / collapsed state every time.
// Instead, `/api/page` supplies only the parts to swap (main html + panel file name /
// front-matter fields + CM contents + boot), and the nav only updates the current-location
// display (cur + TOC). Non-doc routes and fetch failures fall back to normal navigation.
let currentPath = boot.path;
const resourceUrl = (path: string): string => {
    const url = new URL(localeUrl(path), workspacePage());
    url.searchParams.set("editor", boot.docId);
    return url.pathname + url.search + url.hash;
};
const currentUrl = (hash = ""): string =>
    resourceView ? resourceUrl(resourceView.path + hash) : localeUrl(currentPath + hash);

// Handling of leaving a doc with unsaved changes: same decision as beforeunload (real
// navigation). With autosave ON, silently save and then move (= treated as a continuation of
// typing).
const confirmLeave = async (all = false, activeApproved = false): Promise<boolean> => {
    if (all && autosaveEl.checked)
        await Promise.all([...textfileWorkspaces.values()].map((files) => files.flush()));
    if (!activeApproved && dirty && autosaveEl.checked && !conflictPending) {
        await save();
    }
    if ((activeApproved || !dirty) && (!all || !otherUnsaved())) return true;
    return confirmDialog(
        t("You have unsaved changes. Discard them and leave?"),
        t("Discard changes"),
        true,
    );
};
const goToPage = (url: string): void => {
    leavingPage = true;
    window.location.href = applicationHref(url);
};
const leavePage = async (url: string): Promise<boolean> => {
    await saveTask;
    if (!(await confirmLeave(true))) return false;
    goToPage(url);
    return true;
};

const paneActions = workspace.querySelector(".pane-actions") as HTMLElement;
const closeLanguageMenu = (): void => {
    document.querySelector<HTMLElement>("#fm-lang-picker:popover-open")?.hidePopover();
};

interface PaneDraft {
    removal?: RemovalResult;
    boot: Boot;
    state: EditorState;
    fm: DraftFrontmatter;
    baseRaw: string;
    dirty: boolean;
    conflictPending: boolean;
    blockLines: number[];
    html: string;
    nav: string;
    resource?: ResourceView;
    fileEditor?: FileEditor;
}
interface PreviewPane {
    id: number;
    element: HTMLElement;
    workspace: string;
    draft?: PaneDraft;
    drafts: Map<string, PaneDraft>;
    readingDrafts?: Map<
        string,
        Pick<PaneDraft, "boot" | "baseRaw" | "conflictPending" | "html" | "blockLines"> & {
            workspace: string;
        }
    >;
    pendingWorkspace?: string;
}
const paneHost = $("preview-panes");
const panes: PreviewPane[] = [
    {
        id: 0,
        element: mainEl.parentElement as HTMLElement,
        workspace: workspaceId(),
        drafts: new Map(),
    },
];
let activePane = panes[0] as PreviewPane;
let paneSequence = 1;
let paneBusy = false;
let paneIdle = Promise.resolve();
let finishPane: (() => void) | undefined;
const setPaneBusy = (busy: boolean): void => {
    paneBusy = busy;
    if (busy)
        paneIdle = new Promise((resolve) => {
            finishPane = resolve;
        });
    else {
        finishPane?.();
        finishPane = undefined;
    }
};
const stateKey = (value: Boot): string =>
    JSON.stringify([
        activePane.id,
        activePane.workspace,
        value.contentLanguage,
        value.file || value.path,
    ]);
const capturePane = (): void => {
    activePane.draft = {
        boot,
        state: view.state,
        fm: readFm(),
        baseRaw,
        dirty,
        conflictPending,
        blockLines: lastBlockLines,
        html: mainEl.innerHTML,
        nav: $("nav-groups").innerHTML,
        resource: resourceView,
        fileEditor,
    };
    activePane.drafts.set(activePane.workspace, activePane.draft);
    docStates.set(stateKey(boot), view.state);
    fileEditor?.element.remove();
    fileEditor?.heading.remove();
    fileEditor = undefined;
};
const sidebarIssues = mountSidebarIssues(() => {
    const workspace = activePane.workspace;
    const current = workspaceOptions.get(workspace)?.find((option) => option.id === workspace);
    return {
        workspace,
        language: boot.contentLanguage ?? boot.defaultLang,
        file: ownWatchPath(),
        active: [
            ...view.state.field(pageIssues.field).issues,
            ...view.state.field(toolIssues.field).issues,
        ],
        unmerged: current?.conflicts ?? [],
        review: reviewConflicts(workspace),
    };
}, localeFetch);
const workspaceOptions = new Map<string, WorkspaceOption[]>();
const projectFor = (workspace: string) =>
    workspaceOptions.get(workspace)?.find((option) => option.id === workspace)?.sync;
const workspaceOptionsTasks = new Map<string, Promise<void>>();
const workspaceOptionsInvalidated = new Set<string>();
const workspaceScans = new Map<string, symbol>();
let openingWorkspaceBranch = false;
const branchActions = new Map<string, BranchAction>();
// Workspaces with a fetch from origin in progress.
const fetchingBranches = new Set<string>();
const workspacePickers = new Map<
    number,
    {
        selector: HTMLSelectElement;
        rows?: string;
        dispose: () => void;
        shortcuts: ReturnType<typeof mountBranchShortcuts>;
        requests: ReturnType<typeof mountRequestChip>;
    }
>();
// Open pull requests per repository, read after its branch list.
const pullRequests = new Map<string, OpenRequests>();
const requestReads = new Map<string, Promise<OpenRequests | undefined>>();
const pullRequestsFor = (workspace: string) =>
    pullRequests.get(projectFor(workspace)?.project ?? "");
// What each selector last showed. A branch switch keeps it on screen until the options of the
// new branch arrive, so the header and its open list do not collapse in between.
const shownOptions = new Map<
    number,
    { options: WorkspaceOption[]; project: ReturnType<typeof projectFor> }
>();
// The row chosen in a selector, while the workspace it opens is not listed yet.
const chosenOptions = new Map<number, string>();
const keptOptions = (pane: { id: number; workspace: string }) => {
    if (workspaceOptions.has(pane.workspace)) return;
    const kept = shownOptions.get(pane.id);
    return chosenOptions.has(pane.id) ||
        kept?.options.some((option) => option.id === pane.workspace)
        ? kept
        : undefined;
};
const loadPullRequests = async (workspace: string) => {
    const project = projectFor(workspace)?.project;
    if (!project) return;
    const read = readPullRequests(workspace, project);
    requestReads.set(project, read);
    const found = await read;
    if (projectFor(workspace)?.project !== project || read !== requestReads.get(project)) return;
    if (found === pullRequests.get(project)) return;
    if (found) pullRequests.set(project, found);
    else pullRequests.delete(project);
    if (panes.some((pane) => pane.workspace === workspace)) syncWorkspaceSelectors();
};
const requestTargets = (
    selector: HTMLSelectElement | undefined,
    head: string,
    defaultBranch: string | undefined,
    found: OpenRequests,
) => {
    const branches = [...(selector?.options ?? [])]
        .map((option) => option.dataset.syncBranch ?? option.dataset.branch ?? "")
        .filter(Boolean);
    const outgoing = found.requests.filter((pr) => !pr.forkHead && pr.head === head);
    const targets = [
        ...new Set([
            ...(defaultBranch ? [defaultBranch] : []),
            ...outgoing.map((pr) => pr.base),
            ...branches,
        ]),
    ].filter((branch) => branch !== head);
    return { head, targets, outgoing };
};
const mergeTargets = (workspace: string, head: string) => {
    const targets = (workspaceOptions.get(workspace) ?? []).flatMap((option) =>
        option.mergeTarget && option.mergeTarget !== head ? [option.mergeTarget] : [],
    );
    return { head, targets: [...new Set(targets)], outgoing: [], direct: true };
};
const syncBranchShortcuts = () => {
    syncGitDiff();
    const canCompare = panes.length === 1 && !resourceView && !fileEditor;
    for (const pane of panes) {
        const picker = workspacePickers.get(pane.id);
        // Shortcuts of the previous branch stay in place, but inactive, until the new one is read.
        const waiting = !!keptOptions(pane);
        for (const button of picker?.selector.parentElement?.querySelectorAll<HTMLElement>(
            ":scope > .pbtn",
        ) ?? [])
            button.inert = waiting;
        if (waiting) continue;
        const project =
            pane === activePane && !boot.readOnly ? projectFor(pane.workspace) : undefined;
        const running = project && branchActions.get(pane.workspace);
        picker?.shortcuts(project, running);
        const found = pullRequestsFor(pane.workspace);
        picker?.requests(
            canCompare ? project?.branch : undefined,
            requestsInto(found, project?.branch),
            // The button lists every other branch as a target, the default branch first, with
            // the requests that the open branch already has.
            // The default branch receives requests; it does not send them.
            found?.canCreate &&
                project?.push &&
                project.branch &&
                project.branch !== project.defaultBranch
                ? requestTargets(picker?.selector, project.branch, project.defaultBranch, found)
                : canCompare && project?.branch && project.branch !== project.defaultBranch && found // Unknown until a provider answers, or none was injected.
                  ? mergeTargets(pane.workspace, project.branch)
                  : undefined,
            running,
        );
    }
};
const syncWorkspaceSelectors = (): void => {
    const host = $("editor-header-workspace");
    host.dataset.split = String(panes.length === 2);
    const canCompare = panes.length === 1 && !resourceView && !fileEditor && !boot.readOnly;
    syncConflictPanels(canCompare ? activePane.workspace : undefined);
    sidebarIssues.update();
    for (const [id, picker] of workspacePickers) {
        if (panes.some((pane) => pane.id === id)) continue;
        picker.dispose();
        picker.selector.remove();
        workspacePickers.delete(id);
        shownOptions.delete(id);
        chosenOptions.delete(id);
    }
    for (const [index, pane] of panes.entries()) {
        let picker = workspacePickers.get(pane.id);
        if (!picker) {
            const selector = document.createElement("select");
            selector.id = `workspace-select-${pane.id}`;
            selector.dataset.workspacePane = String(pane.id);
            selector.dataset.active = String(pane === activePane);
            selector.setAttribute("aria-label", `${t("Workspace and branch")} (${index + 1})`);
            selector.addEventListener("change", () => void selectPaneWorkspace(pane, selector));
            selector.addEventListener(
                "docs:merge-branch",
                () => void selectPaneWorkspace(pane, selector, "merge"),
            );
            selector.addEventListener(
                "docs:request-branch",
                () => void selectPaneWorkspace(pane, selector, "request"),
            );
            // The count in a branch row lists the requests into that branch. Choosing one opens
            // the branch first when it is not the open one.
            selector.addEventListener("docs:branch-requests", (event) => {
                const { value, anchor } = (
                    event as CustomEvent<{ value: string; anchor: HTMLElement }>
                ).detail;
                const option = [...selector.options].find((item) => item.value === value);
                const base = option?.dataset.syncBranch ?? option?.dataset.branch;
                const found = requestsInto(
                    pullRequests.get(
                        (projectFor(pane.workspace) ?? keptOptions(pane)?.project)?.project ?? "",
                    ),
                    base,
                );
                if (!base || !found.length) return;
                openRequestMenu(anchor, base, found, async (pr) => {
                    selector.parentElement
                        ?.querySelector<HTMLElement>(".workspace-picker:popover-open")
                        ?.hidePopover();
                    if (projectFor(pane.workspace)?.branch !== base) {
                        selector.value = value;
                        await selectPaneWorkspace(pane, selector);
                        // Opening a new branch dispatches its workspace switch asynchronously.
                        if (paneBusy) await paneIdle;
                        if (!panes.includes(pane)) return;
                        await refreshWorkspaceOptions(pane);
                        if (projectFor(pane.workspace)?.branch !== base) return;
                    }
                    void selectPaneWorkspace(pane, selector, "review", pr);
                });
            });
            selector.addEventListener(
                "docs:branch-settings",
                () => void selectPaneWorkspace(pane, selector, "settings"),
            );
            selector.addEventListener("docs:picker-open", () => void refreshWorkspaceOptions(pane));
            host.append(selector);
            picker = {
                selector,
                dispose: mountSelectPickers(t, [selector], {
                    renderBranchControls(option) {
                        const project = projectFor(pane.workspace) ?? keptOptions(pane)?.project;
                        const branch = option.dataset.syncBranch;
                        if (!project || !branch || boot.readOnly) return;
                        const { body, save } = branchControls({ ...project, branch }, "row");
                        body.onchange = (event) => {
                            try {
                                save();
                            } catch (error) {
                                const input = event.target as HTMLInputElement;
                                input.checked = !input.checked;
                                setStatus(String(error), true);
                            }
                        };
                        return body;
                    },
                }),
                shortcuts: mountBranchShortcuts(
                    selector,
                    (action) => void selectPaneWorkspace(pane, selector, action),
                ),
                requests: mountRequestChip(
                    selector,
                    (pr) => void selectPaneWorkspace(pane, selector, "review", pr),
                    (base, commit) =>
                        void selectPaneWorkspace(
                            pane,
                            selector,
                            "request",
                            undefined,
                            base,
                            commit,
                        ),
                    (base) => readRequestCommits(pane.workspace, base),
                    (base) => void mergeOpenBranch(pane, selector, base),
                ),
            };
            workspacePickers.set(pane.id, picker);
        }
        const { selector } = picker;
        const kept = keptOptions(pane);
        const current = workspaceOptions.get(pane.workspace);
        if (current)
            shownOptions.set(pane.id, { options: current, project: projectFor(pane.workspace) });
        const options: WorkspaceOption[] =
            (current ?? kept?.options)?.map((option) => ({ ...option })) ??
            workspaceConnections().map(({ id, label }) => ({ id, label }));
        for (const { id, label } of workspaceConnections()) {
            const option = options.find((option) => option.id === id);
            if (option) option.label = label;
        }
        if (localWorkspaceLabel && !options.some((connection) => connection.id === "local"))
            options.unshift({ id: "local", label: localWorkspaceLabel });
        // A kept list already has the chosen row for a workspace that is still opening.
        if (
            !(kept && chosenOptions.has(pane.id)) &&
            !options.some((connection) => connection.id === pane.workspace)
        )
            options.unshift({
                id: pane.workspace,
                label: pane.workspace === "local" ? t("Local workspace") : pane.workspace,
            });
        const open = projectFor(pane.workspace) ?? kept?.project;
        const found = pullRequests.get(open?.project ?? "");
        // The picker observes the select's entire subtree. Even assigning the same
        // attribute rebuilds the open menu and drops focus from its checkboxes.
        const counts = new Map<string, number>();
        for (const { base } of found?.requests ?? []) counts.set(base, (counts.get(base) ?? 0) + 1);
        const rows = JSON.stringify([
            options.map(({ change, head, conflicts, incoming, sync, ...row }) => row),
            index,
            canCompare,
            pane === activePane,
            !!boot.readOnly,
            open?.branch,
            open?.push,
            !!open,
            !!found?.canCreate,
            [...counts],
            document.documentElement?.lang,
        ]);
        const selected = kept && chosenOptions.get(pane.id);
        const value =
            selected && !options.some((item) => item.id === pane.workspace)
                ? selected
                : pane.workspace;
        const disabled = paneBusy || openingWorkspaceBranch;
        const change = options.find((item) => item.id === value)?.change ?? "";
        if (selector.dataset.change !== change) selector.dataset.change = change;
        if (picker.rows === rows && selector.value === value) {
            for (const [index, item] of options.entries()) {
                const row = selector.children[index] as HTMLOptionElement;
                if (row.dataset.change === item.change) continue;
                if (item.change) row.dataset.change = item.change;
                else delete row.dataset.change;
            }
            if (selector.disabled !== disabled) selector.disabled = disabled;
            continue;
        }
        picker.rows = rows;
        selector.replaceChildren(
            ...options.map((item) => {
                const {
                    id,
                    label,
                    branch,
                    workspace,
                    missingManifest,
                    create,
                    mergeTarget,
                    manage,
                } = item;
                const option = document.createElement("option");
                option.value = id;
                option.textContent = option.title = create || manage ? t(label) : label;
                if (canCompare && mergeTarget)
                    option.dataset.mergeTarget = t("Merge into {branch}", { branch: mergeTarget });
                option.setAttribute("aria-label", option.textContent);
                if (branch !== undefined) option.dataset.branch = branch;
                if (workspace !== undefined) option.dataset.workspace = workspace;
                if (item.syncBranch) option.dataset.syncBranch = item.syncBranch;
                if (item.change) option.dataset.change = item.change;
                const base = item.syncBranch ?? branch;
                const waiting = counts.get(base ?? "");
                if (waiting) {
                    option.dataset.requests = String(waiting);
                    option.dataset.requestsTitle = t("{count} pull requests into {branch}", {
                        count: waiting,
                        branch: base ?? "",
                    });
                }
                if (
                    base &&
                    found?.canCreate &&
                    open?.push &&
                    base !== open.branch &&
                    pane === activePane &&
                    !boot.readOnly &&
                    !missingManifest
                )
                    option.dataset.requestTarget = t("Open a pull request into {branch}", {
                        branch: base,
                    });
                if (create) option.dataset.create = "true";
                if (manage) option.dataset[manage] = "true";
                if (missingManifest) {
                    option.disabled = true;
                    option.title = option.dataset.unavailable = t(
                        create
                            ? "Commit {manifest} before creating a branch."
                            : "This branch does not contain {manifest} at the same path.",
                        { manifest: missingManifest },
                    );
                }
                return option;
            }),
        );
        selector.value = value;
        selector.dataset.branchSettings = open && !boot.readOnly ? "true" : "";
        selector.dataset.active = String(pane === activePane);
        selector.setAttribute("aria-label", `${t("Workspace and branch")} (${index + 1})`);
        selector.disabled = disabled;
        selector.title = selector.selectedOptions[0]?.title ?? "";
    }
    syncBranchShortcuts();
};
const refreshWorkspaceOptions = (pane = activePane): Promise<void> => {
    if (!panes.includes(pane)) return Promise.resolve();
    const id = pane.workspace;
    const pending = workspaceOptionsTasks.get(id);
    if (pending) return pending;
    const scan = Symbol();
    workspaceScans.set(id, scan);
    const current = () =>
        workspaceScans.get(id) === scan &&
        panes.some((pane) => pane.workspace === id) &&
        !workspaceOptionsInvalidated.has(id);
    const publish = (options: WorkspaceOption[]) => {
        if (!current()) return;
        const previous = workspaceOptions.get(id);
        if (JSON.stringify(previous) === JSON.stringify(options)) return;
        workspaceOptions.set(id, options);
        const active = options.find((option) => option.id === id);
        if (active?.incoming)
            syncIncomingBranches(id, active.incoming, projectFor(id)?.defaultBranch);
        syncWorkspaceSelectors();
        if (previous && previous.find((option) => option.id === id)?.head !== active?.head)
            refreshGitHead(id);
    };
    const task = Promise.resolve()
        .then(async () => {
            workspaceOptionsInvalidated.delete(id);
            if (!current()) return;
            const options = await readWorkspaceOptions(id, localWorkspaceLabel, publish);
            publish(options);
            if (current()) void loadPullRequests(id);
        })
        .catch(() => {})
        .finally(() => {
            workspaceOptionsTasks.delete(id);
            if (!workspaceOptionsInvalidated.delete(id)) return;
            const owner = panes.find((pane) => pane.workspace === id);
            if (owner) void refreshWorkspaceOptions(owner);
        });
    workspaceOptionsTasks.set(id, task);
    return task;
};
const invalidateWorkspaceOptions = (): void => {
    for (const pane of panes) {
        workspaceOptionsInvalidated.add(pane.workspace);
        void refreshWorkspaceOptions(pane);
    }
};
const commitQueues = new Map<string, Promise<void>>();
const autoCommitProject = (workspace: string) => {
    const project = projectFor(workspace);
    return project?.defaultBranch && branchPreferences(project).commit ? project : undefined;
};
const gitDiffToggle = $<HTMLInputElement>("opt-git-diff");
let showGitChanges = true;
const syncGitDiff = () => {
    const workspace = activePane.workspace;
    const automatic = !!autoCommitProject(workspace);
    gitDiffToggle.disabled = automatic;
    gitDiffToggle.checked = showGitChanges && !automatic;
    const label = gitDiffToggle.labels?.[0];
    if (label) label.title = automatic ? t("Turn off Auto commit to show Git changes.") : "";
    // Wait for the branch preferences before painting the first diff.
    document.body.classList.toggle(
        "git-diff-visible",
        workspaceOptions.has(workspace) && gitDiffToggle.checked,
    );
};
bindToggle(gitDiffToggle.id, "docs-edit:git-diff", true, (visible) => {
    showGitChanges = visible;
    syncGitDiff();
});
const refreshGitHead = (workspace: string) => {
    void textfileWorkspaces.get(workspace)?.refreshGitBases();
    if (workspace !== workspaceId()) return;
    if (boot.file) void render();
    void refreshNav();
};
const committed = (workspace: string) => {
    // Start the HEAD read before a possible push. An inactive workspace can still
    // own open text drafts even when it no longer has a visible branch selector.
    invalidateWorkspaceOptions();
    if (!panes.some((pane) => pane.workspace === workspace)) refreshGitHead(workspace);
};
const autoCommit = (workspace: string, file: string, content: string) => {
    const project = autoCommitProject(workspace);
    if (!project) return;
    const task = Promise.resolve(commitQueues.get(workspace))
        .then(async () => {
            if (reviewConflicts(workspace)) return;
            if (await commitSavedFile(workspace, project, file, content, committed))
                invalidateWorkspaceOptions();
        })
        .catch((error) => {
            invalidateWorkspaceOptions();
            if (workspace === workspaceId())
                setStatus(t("Auto commit failed: {error}", { error: String(error) }), true);
        })
        .finally(() => {
            if (commitQueues.get(workspace) === task) commitQueues.delete(workspace);
        });
    commitQueues.set(workspace, task);
};
const pullReady = () => !boot.readOnly && !paneBusy && !dirty && !saveTask && !otherUnsaved();
const pausedPulls = new Set<string>();
let pulling = false;
// Snapshot checkouts can replace the whole tree without reporting individual paths.
const refreshPulledContent = () =>
    handleContentChange([ownWatchPath(), "dooc.yaml", ...textfiles.openLocalFiles()]);

/** A confirmed remote merge is already published. A failed pull must never retry the merge. */
const refreshMergedBranch = async (workspace: string, base: string) => {
    const current = () =>
        workspaceId() === workspace &&
        activePane.workspace === workspace &&
        projectFor(workspace)?.branch === base;
    if (!current()) return;
    const ready = () =>
        current() &&
        !openingWorkspaceBranch &&
        !commitQueues.has(workspace) &&
        !reviewConflicts(workspace) &&
        pullReady();
    const deferred = t("Pull request merged. Use Pull when your working copy is clean.");
    if (pulling || branchActions.has(workspace) || !ready()) return deferred;
    branchActions.set(workspace, "pull");
    syncBranchShortcuts();
    try {
        if (projectFor(workspace)?.pull) {
            if (!(await pullBranch(workspace, base, ready, true))) return deferred;
            pausedPulls.delete(workspace);
        }
        // Hosts may also install the new checkout as part of their merge operation.
        if (current()) await refreshPulledContent();
    } catch (error) {
        return t("Pull request merged. Could not update the working copy. {error}", {
            error: t(error instanceof Error ? error.message : String(error)),
        });
    } finally {
        branchActions.delete(workspace);
        syncBranchShortcuts();
    }
};
const autoPull = async () => {
    const id = workspaceId();
    const project = projectFor(id);
    const ready = () =>
        !document.hidden &&
        !openingWorkspaceBranch &&
        !branchActions.has(id) &&
        workspaceId() === id &&
        !reviewConflicts(id) &&
        pullReady() &&
        !!project &&
        branchPreferences(project).pull;
    if (pulling || !project?.pull || pausedPulls.has(id) || !ready()) return;
    pulling = true;
    try {
        if (await pullBranch(id, project.branch, ready, true)) {
            invalidateWorkspaceOptions();
            if (workspaceId() === id) void refreshPulledContent();
        }
    } catch (error) {
        pausedPulls.add(id);
        if (workspaceId() === id)
            setStatus(t("Auto pull paused: {error}", { error: String(error) }), true);
    } finally {
        pulling = false;
    }
};
window.setInterval(() => void autoPull(), 60_000);
const syncPane = (): void => {
    document.body.dataset.versionReadOnly = String(!!boot.readOnly);
    view.dispatch({
        effects: revisionEditing.reconfigure(
            EditorState.readOnly.of(!!boot.readOnly || !boot.file),
        ),
    });
    for (const element of document.querySelectorAll<HTMLInputElement>(
        "#fm input, #fm textarea, #fm select",
    ))
        element.disabled = !!boot.readOnly;
    if (boot.readOnly) setStatus("Read-only version");
    activePane.element.dataset.language = boot.contentLanguage ?? boot.defaultLang;
    currentPath = boot.path;
    closeLanguageMenu();
    $("boot").textContent = JSON.stringify(boot);
    document.body.dataset.documentManifest = resourceView?.versionManifest ?? boot.origin ?? "";
    document.body.dataset.documentPath = resourceView?.path ?? boot.path;
    document.dispatchEvent(new Event("dooc:document-changed"));
    for (const pane of panes) {
        pane.element.dataset.paneId = String(pane.id);
        pane.element.dataset.workspace = pane.workspace;
        pane.element.classList.toggle("active", pane === activePane);
        pane.element.dataset.i18nAriaLabel = pane === activePane ? "Active pane" : "Activate pane";
        const resource = pane === activePane ? resourceView : pane.draft?.resource;
        pane.element.classList.toggle("resources-pane", !!resource);
        if (resource) resource.element.inert = pane !== activePane;
    }
    syncWorkspaceSelectors();
    for (const pane of panes)
        if (!workspaceOptions.has(pane.workspace)) void refreshWorkspaceOptions(pane);
    updateLanguageControls();
};
const llmToggle = $<HTMLInputElement>("opt-llm");
const dismissDisabledLlmDraft = (pane: PreviewPane): void => {
    const draft = pane.draft;
    if (llmToggle.checked || draft?.resource?.path !== "/_llm") return;
    draft.resource.dispose?.();
    draft.resource.element.remove();
    delete draft.resource;
    pane.element.classList.remove("resources-pane");
    (pane.element.querySelector(":scope > .preview-content") as HTMLElement).hidden = false;
};
const restorePane = (pane: PreviewPane): void => {
    const draft = pane.draft;
    if (!draft) return;
    dismissDisabledLlmDraft(pane);
    clearPreviewHi();
    activePane = pane;
    selectWorkspace(pane.workspace);
    textfiles = workspaceTextfiles(pane.workspace);
    mainEl = pane.element.querySelector(":scope > .preview-content") as HTMLElement;
    if (pane.element.dataset.workspace !== pane.workspace) mainEl.innerHTML = draft.html;
    mainEl.hidden = !!draft.resource;
    resourceView = draft.resource;
    if (resourceView) pane.element.append(resourceView.element);
    fileEditor = draft.fileEditor;
    if (fileEditor) {
        $("editor-header-context").append(fileEditor.heading);
        $("panel").append(fileEditor.element);
    }
    $("cm").hidden = !!fileEditor;
    document.body.classList.toggle("textfile-open", !!fileEditor);
    document.body.classList.toggle(
        "resource-library-open",
        !!resourceView?.element.querySelector(".resource-library"),
    );
    renderRevision++;
    boot = draft.boot;
    siteTitle = boot.siteTitle;
    siteIcon = boot.siteIcon;
    baseRaw = draft.baseRaw;
    conflictPending = draft.conflictPending;
    suppressChange = false;
    view.setState(draft.state);
    applyFm(draft.fm);
    updateNav($("nav-groups"), draft.nav);
    updateNavLocation();
    applySpellcheckLang();
    rebuildCompletions();
    setDirty(draft.dirty);
    setStatus("");
    tagCorrespondence(draft.blockLines);
    syncPane();
    scheduleValidation();
};
const closeResource = (): void => {
    closeFileEditor();
    document.body.classList.remove("resource-library-open");
    resourceView?.dispose?.();
    resourceView?.element.remove();
    resourceView = undefined;
    activePane.element.classList.remove("resources-pane");
    mainEl.hidden = false;
    paneHost.hidden = false;
    updateNavLocation();
};
const returnFromLlmPage = (): void => {
    closeResource();
    syncPane();
    history.replaceState(null, "", applicationHref(currentUrl()));
};
interface FileEditor {
    file: string;
    element: HTMLElement;
    heading: HTMLElement;
    dispose: () => void;
}
let fileEditor: FileEditor | undefined;
const refreshPresence = mountEditorPresence(() =>
    JSON.stringify(
        fileEditor?.file
            ? ["file", fileEditor.file]
            : [
                  resourceView?.versionManifest ?? boot.origin ?? "",
                  resourceView?.path ?? boot.path,
                  boot.contentLanguage ?? boot.defaultLang,
              ],
    ),
);
const closeFileEditor = (): void => {
    fileEditor?.dispose();
    fileEditor?.element.remove();
    fileEditor = undefined;
    $("cm").hidden = false;
    document.body.classList.remove("textfile-open");
    refreshPresence();
};
const confirmFileEditorLeave = async (): Promise<boolean> => {
    const editor = fileEditor;
    if (!editor?.element.matches("form")) return true;
    if (editor.element.dataset.draftKey) {
        editor.element.dispatchEvent(new Event("docs:park-subformat-draft"));
        return fileEditor !== editor;
    }
    if (
        editor.element.dataset.dirty === "true" &&
        !(await confirmDialog(
            t("You have unsaved changes. Discard them and leave?"),
            t("Discard changes"),
            true,
        ))
    )
        return false;
    if (fileEditor !== editor) return false;
    // Cancel also removes the form from its resource state and draft registry.
    editor.element.querySelector<HTMLButtonElement>("[data-cancel]")?.click();
    return fileEditor !== editor;
};
const openFileEditor = async (file?: string, line?: number): Promise<void> => {
    if (fileEditor?.file === file && line === undefined) return;
    if (fileEditor?.element.matches("form") && !(await confirmFileEditorLeave())) return;
    closeFileEditor();
    if (!file) return;
    const element = document.createElement("section");
    element.id = "file-editor";
    const heading = document.createElement("div");
    heading.className = "file-editor-heading";
    // The path links to the page that shows this file: its document, its subformat board, or
    // failing both its file page.
    const navPath = (selector: string): string | undefined => {
        const path = document.querySelector<HTMLAnchorElement>(
            `${selector} > .nav-row > a`,
        )?.pathname;
        return path && workspacePath(path);
    };
    const page = /^https?:\/\//i.test(file)
        ? undefined
        : (navPath(`#nav-groups [data-doc-id="${fileDocumentId(file)}"]`) ??
          navPath(
              `[data-subformat-nav][data-doc-id="${CSS.escape(subformatPageId(file.split(".").pop() ?? ""))}"]`,
          ) ??
          `/_files/file/${encodeURIComponent(file)}`);
    const title = document.createElement(
        page && page !== workspacePath(workspacePage().pathname) ? "a" : "span",
    );
    if (title instanceof HTMLAnchorElement && page) title.href = page;
    title.className = "file-editor-title";
    title.textContent = title.title = file;
    heading.append(title);
    $("editor-header-context").append(heading);
    $("panel").append(element);
    $("cm").hidden = true;
    document.body.classList.add("textfile-open");
    const dispose = textfiles.mount(file, element, view, line);
    const controls = element.querySelector(".cm-textfile-controls");
    if (controls) heading.append(controls);
    fileEditor = {
        file,
        element,
        heading,
        dispose: () => {
            dispose();
            heading.remove();
        },
    };
    refreshPresence();
};
const openSubformatEditor = async (form: HTMLFormElement): Promise<void> => {
    if (boot.readOnly) return;
    if (fileEditor?.element === form) return;
    if (fileEditor?.element.matches("form") && !(await confirmFileEditorLeave())) {
        form.dispatchEvent(new Event("docs:park-subformat-draft"));
        return;
    }
    closeFileEditor();
    form.id = "file-editor";
    const heading = document.createElement("div");
    heading.className = "file-editor-heading";
    const title = document.createElement("span");
    title.className = "file-editor-title";
    title.dataset.i18n = form.dataset.i18nAriaLabel;
    title.textContent = t(form.dataset.i18nAriaLabel ?? "");
    heading.append(title);
    $("editor-header-context").append(heading);
    $("panel").append(form);
    const storageFormat = form.elements.namedItem("format") as HTMLSelectElement;
    const disposeFormatPicker = storageFormat ? mountSelectPickers(t, [storageFormat]) : undefined;
    if (storageFormat) storageFormat.onchange = () => form.dispatchEvent(new Event("input"));
    $("cm").hidden = true;
    document.body.classList.add("textfile-open");
    const content = form.elements.namedItem("content") as HTMLTextAreaElement;
    const recordFormat = form.dataset.subformatRecord as "json" | "yaml" | "toml" | undefined;
    const recordSchema = new Compartment();
    const editingWorkspace = form.dataset.workspace ?? workspaceId();
    let disposed = false;
    const schemaFile = () =>
        (form.elements.namedItem("schema") as HTMLInputElement).value.trim() ||
        `${(form.elements.namedItem("ext") as HTMLInputElement).value.trim() || "subformat"}.schema.json`;
    form.oninput = () => setDirty(dirty);
    const format = async () => {
        if (!prepareSchemaBuilder(editor.state)) return;
        try {
            const original = editor.state.doc;
            const value = formatJson(original.toString());
            const response = await workspaceFetch(
                "/api/subformat",
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                        action: "validate",
                        content: value,
                        file: schemaFile(),
                    }),
                },
                editingWorkspace,
            );
            const result = await response.json();
            if (!response.ok) throw new Error(result.error);
            if (editor.state.doc === original)
                editor.dispatch({
                    changes: { from: 0, to: original.length, insert: value },
                    annotations: isolateHistory.of("full"),
                });
        } catch (error) {
            showSubformatError(error);
        }
    };
    const editor = new EditorView({
        parent: form.querySelector<HTMLElement>("[data-subformat-schema-editor]") as HTMLElement,
        doc: content.value,
        extensions: [
            editorSetup,
            theme,
            editorCodeHighlight(recordFormat ?? "json", editingWorkspace),
            recordSchema.of(
                recordFormat
                    ? []
                    : jsonEditor(undefined, true, schemaFile, undefined, editingWorkspace),
            ),
            keymap.of([
                {
                    key: "Shift-Alt-f",
                    run: () => {
                        if (recordFormat) return false;
                        void format();
                        return true;
                    },
                },
                indentWithTab,
            ]),
            EditorView.contentAttributes.of({
                "aria-label": recordFormat ? t("Contents") : "JSON Schema",
                "data-i18n-aria-label": recordFormat ? "Contents" : "JSON Schema",
                spellcheck: "false",
            }),
            EditorView.updateListener.of((update) => {
                if (
                    !update.docChanged &&
                    !hasSubformatFormDraft(update.state) &&
                    !hasSubformatFormDraft(update.startState) &&
                    !hasSchemaBuilderDraft(update.state) &&
                    !hasSchemaBuilderDraft(update.startState)
                )
                    return;
                content.value = update.state.doc.toString();
                form.dataset.editorDraft = JSON.stringify(
                    recordFormat
                        ? recordInputDrafts(update.state)
                        : schemaInputDrafts(update.state),
                );
                form.dispatchEvent(new Event("input"));
            }),
        ],
    });
    const cachedInputs = form.dataset.editorDraft && JSON.parse(form.dataset.editorDraft);
    if (!recordFormat && cachedInputs?.length)
        editor.dispatch({ effects: restoreSchemaDrafts(cachedInputs) });
    const prepare = (event: SubmitEvent) => {
        if (
            recordFormat ? !hasSubformatFormDraft(editor.state) : prepareSchemaBuilder(editor.state)
        )
            return;
        event.preventDefault();
        event.stopImmediatePropagation();
        form.querySelector<HTMLInputElement>(":invalid")?.reportValidity();
    };
    form.addEventListener("submit", prepare, true);
    if (recordFormat) {
        const file = (form.elements.namedItem("file") as HTMLInputElement).value;
        void workspaceFetch(
            "/api/textfile",
            {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ action: "read", file, recordType: form.dataset.recordType }),
            },
            editingWorkspace,
        )
            .then(async (response) => {
                const result = await response.json();
                if (disposed) return;
                if (!response.ok) throw new Error(result.error ?? t("Save failed"));
                editor.dispatch({
                    effects: recordSchema.reconfigure([
                        recordFormat === "json"
                            ? jsonEditor(
                                  result.schema,
                                  false,
                                  file,
                                  result.schemaContext,
                                  editingWorkspace,
                              )
                            : [],
                        result.schema
                            ? subformatForm(
                                  result.schema,
                                  recordFormat,
                                  result.schemaContext,
                                  cachedInputs || [],
                              )
                            : [],
                    ]),
                });
            })
            .catch((error) => {
                if (!disposed) showSubformatError(error);
            });
    }
    fileEditor = {
        file: "",
        element: form,
        heading,
        dispose: () => {
            disposed = true;
            form.removeEventListener("submit", prepare, true);
            editor.destroy();
            disposeFormatPicker?.();
            heading.remove();
        },
    };
};
for (const name of ["docs:subformat-add", "docs:subformat-create"])
    document.addEventListener(name, (event) =>
        openSubformatEditor((event as CustomEvent<HTMLFormElement>).detail),
    );
document.addEventListener("docs:subformat-editor-close", (event) => {
    const form = (event as CustomEvent).detail;
    const closed = fileEditor?.element === form ? fileEditor : undefined;
    if (closed) closeFileEditor();
    const disposed = new Set<FileEditor>(closed ? [closed] : []);
    for (const pane of panes)
        for (const draft of pane.drafts.values()) {
            const editor = draft.fileEditor;
            if (!editor || editor.element !== form) continue;
            if (!disposed.has(editor)) editor.dispose();
            disposed.add(editor);
            draft.fileEditor = undefined;
        }
    setDirty(dirty);
});
const refreshResourcePreview = async (): Promise<void> => {
    const current = resourceView;
    const file = current?.sourceFile;
    if (!current || !file || /\.(?:svg|html)$/i.test(file)) return;
    const content = textfiles.content(file);
    if (content === undefined) return;
    try {
        const response = await localeFetch("/api/textfile", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "preview", file, content }),
        });
        const result = (await response.json()) as { html?: string };
        if (
            !response.ok ||
            !result.html ||
            resourceView !== current ||
            textfiles.content(file) !== content
        )
            return;
        const preview = current.element.querySelector(".res-preview");
        if (preview && preview.innerHTML !== result.html) preview.innerHTML = result.html;
    } catch {
        // A later edit or save retries the preview without discarding the file draft.
    }
};
const openLibraryFile = async (file: string): Promise<void> => {
    const current = resourceView;
    if (!current) return;
    const path = `/_files/file/${encodeURIComponent(file)}`;
    try {
        const response = await localeFetch(`/api/page?route=${encodeURIComponent(path)}`);
        const data = (await response.json()) as ResourcePage & { error?: string };
        const selected = current.element.querySelectorAll<HTMLElement>("tr.selected[data-path]");
        // A delayed response must not replace a newer file or a multiple selection.
        if (resourceView !== current || selected.length !== 1 || selected[0]?.dataset.path !== file)
            return;
        if (!response.ok) throw new Error(data.error ?? t("Failed to load pane"));
        if (data.sourceFile) await openFileEditor(data.sourceFile);
        else await navigateTo(path);
    } catch (error) {
        await showNotice(error instanceof Error ? error.message : String(error));
    }
};
const showResource = (resource: ResourcePage, scrolling = false): ResourceView | undefined => {
    if (resource.path === "/_llm" && !llmToggle.checked) {
        returnFromLlmPage();
        return;
    }
    const previous = resource.path === resourceView?.path ? resourceView.element : undefined;
    const scrollTop = previous?.scrollTop ?? 0;
    const scrollLeft = previous?.querySelector(".subformat-columns")?.scrollLeft ?? 0;
    const focusedRecord = previous?.contains(document.activeElement)
        ? document.activeElement?.closest<HTMLElement>(".subformat-card")?.dataset.recordFile
        : undefined;
    const source = resource.path === resourceView?.path ? fileEditor?.file : undefined;
    resourceView?.dispose?.();
    resourceView?.element.remove();
    const element = document.createElement("section");
    element.className = "pane-resource";
    element.dataset.theme = document.documentElement.dataset.editorTheme ?? "auto";
    const content = document.createElement("div");
    content.className = "preview-content";
    content.innerHTML = resource.html;
    element.append(content);
    // Resource tools use this pane; both headers and the other preview remain available.
    mainEl.hidden = true;
    paneHost.hidden = false;
    activePane.element.classList.add("resources-pane");
    activePane.element.append(element);
    void openFileEditor(resource.sourceFile ?? source);
    restoreResourceFilters(previous, element);
    element.scrollTop = scrollTop;
    const columns = element.querySelector(".subformat-columns");
    if (columns) columns.scrollLeft = scrollLeft;
    if (focusedRecord) {
        const card = element.querySelector(`[data-record-file="${CSS.escape(focusedRecord)}"]`);
        (
            card?.querySelector<HTMLElement>(".subformat-card-details:not([hidden]) select") ??
            card?.querySelector<HTMLElement>(".subformat-card-open")
        )?.focus({ preventScroll: true });
    }
    resourceView = {
        ...resource,
        element,
        dispose:
            resource.path === "/_manifest"
                ? mountManifest(
                      element.querySelector<HTMLElement>("#manifest-manager"),
                      activePane.workspace,
                      textfiles,
                  )
                : resource.path === "/_git"
                  ? mountGit(
                        element.querySelector<HTMLElement>("#git-manager"),
                        activePane.workspace,
                    )
                  : mountFiles(
                        (file) => void openLibraryFile(file),
                        element.querySelector<HTMLElement>("#files-manager"),
                        activePane.workspace,
                    ),
    };
    syncWorkspaceSelectors();
    document.body.dataset.documentManifest = resource.versionManifest ?? boot.origin ?? "";
    document.body.dataset.documentPath = resource.path;
    document.dispatchEvent(new Event("dooc:document-changed"));
    document.body.classList.toggle(
        "resource-library-open",
        !!element.querySelector(".resource-library"),
    );
    void refreshResourcePreview();
    closeLanguageMenu();
    updateNavLocation(scrolling);
    applyUiLanguage(element);
    return resourceView;
};
let resourceRevision = 0;
const openResource = async (
    path: string,
    signal?: AbortSignal,
    progress?: NavigationProgress,
): Promise<boolean | undefined> => {
    const revision = ++resourceRevision;
    const requestedBoot = boot;
    try {
        const data = await requestResource(path, signal, progress);
        if (signal?.aborted || revision !== resourceRevision) return;
        if (!data || boot !== requestedBoot) return false;
        showResource(data);
        return true;
    } catch {
        if (signal?.aborted || revision !== resourceRevision) return;
        return false;
    }
};
const requestResource = async (
    path: string,
    signal?: AbortSignal,
    progress?: NavigationProgress,
    id = workspaceId(),
    language = boot.contentLanguage ?? boot.defaultLang,
): Promise<ResourcePage | undefined> => {
    const response = await localeFetch(
        `/api/page?route=${encodeURIComponent(path)}`,
        { signal },
        id,
        language,
    );
    if (!response.ok || signal?.aborted) return;
    const data = JSON.parse(
        await readNavigationText(response, progress, signal),
    ) as ResourcePage & {
        resource?: boolean;
    };
    return data.resource ? data : undefined;
};

// Only generated collections need a page request. The other tools load their own data.
const toolPage = (path: string): (ResourcePage & { pending?: boolean }) | undefined => {
    const template = $("nav-groups").querySelector<HTMLTemplateElement>(
        `template[data-tool="${CSS.escape(path)}"]`,
    );
    if (template)
        return {
            path,
            title: template.dataset.title ?? "",
            html: template.innerHTML,
            sourceFile: template.dataset.file,
        };
    const label = /^\/_library(?:\/|$)/.test(path)
        ? "Library"
        : /^\/_format(?:[/?]|$)/.test(path)
          ? "Format"
          : path === "/_subformats"
            ? "Subformats"
            : undefined;
    if (!label) return;
    // A refresh of the current collection keeps its scroll position and filters.
    if (resourceView?.path === path && !resourceView.element.querySelector(".tool-status")) return;
    return {
        path,
        title: t(label),
        pending: true,
        html: `<article class="resource-library tool-status" role="status"><strong data-i18n="${label}"></strong><span data-i18n="Loading…"></span></article>`,
    };
};
const loadTool = async (tool: ResourceView, progress: NavigationProgress): Promise<boolean> => {
    // An inactive split pane can still finish loading. Closing its view cancels the request.
    const controller = new AbortController();
    tool.dispose = () => controller.abort();
    const content = tool.element.querySelector(".preview-content") as HTMLElement;
    const id = workspaceId();
    const language = boot.contentLanguage ?? boot.defaultLang;
    const { signal } = controller;
    content.setAttribute("aria-busy", "true");
    const page = await readWithVisibleRetry(
        content,
        signal,
        async () => {
            const page = await requestResource(tool.path, signal, progress, id, language);
            if (!page || page.path !== tool.path) throw new Error(t("Failed to load pane"));
            return page;
        },
        () => {
            const status = content.querySelector<HTMLElement>(".tool-status span");
            if (status) {
                status.dataset.i18n = "Failed to load pane";
                applyUiLanguage(content);
            }
        },
    );
    content.removeAttribute("aria-busy");
    if (!page || signal.aborted) return false;
    tool.title = page.title;
    tool.html = page.html;
    content.innerHTML = page.html;
    restoreResourceFilters(undefined, content);
    applyUiLanguage(content);
    return true;
};
const activatePane = async (pane: PreviewPane): Promise<void> => {
    if (!panes.includes(pane) || pane === activePane || paneBusy) return;
    setPaneBusy(true);
    syncWorkspaceSelectors();
    try {
        await saveTask;
        if (!pane.draft) return;
        capturePane();
        const removal = pane.draft.removal;
        delete pane.draft.removal;
        restorePane(pane);
        if (removal) await reconcileRemoval(removal);
        pendingContentFiles = [];
        document.dispatchEvent(new Event("dooc:workspace-changed"));
        history.replaceState(null, "", applicationHref(currentUrl()));
        void refreshNav();
    } finally {
        setPaneBusy(false);
        syncWorkspaceSelectors();
    }
    const requestedBoot = boot;
    const requestedDoc = view.state.doc;
    try {
        if (!dirty) {
            const response = await workspaceFetch(
                `/api/page?route=${encodeURIComponent(boot.path)}`,
                { headers: { "x-docs-language": boot.contentLanguage ?? boot.defaultLang } },
                pane.workspace,
            );
            const fresh = response.ok ? ((await response.json()) as PageResponse) : undefined;
            if (
                activePane !== pane ||
                boot !== requestedBoot ||
                view.state.doc !== requestedDoc ||
                pendingNavigationPath
            )
                return;
            if (fresh && !dirty) {
                const scrollTop = pane.element.scrollTop;
                swapDoc(fresh);
                pane.element.scrollTop = scrollTop;
            } else void render();
        } else void render();
    } catch {
        if (activePane === pane && boot === requestedBoot && !pendingNavigationPath)
            setStatus(t("Failed to load pane"), true);
    }
    if (pane.pendingWorkspace && pane === activePane) {
        const id = pane.pendingWorkspace;
        delete pane.pendingWorkspace;
        await changeWorkspace(id, pane);
    }
};
const changeWorkspace = async (
    id: string,
    pane = activePane,
    path = currentPath,
): Promise<void> => {
    if (!panes.includes(pane) || id === pane.workspace) return;
    if (paneBusy) {
        pane.pendingWorkspace = id;
        return;
    }
    if (pane !== activePane) {
        await activatePane(pane);
        if (pane !== activePane || paneBusy) return;
    }
    setPaneBusy(true);
    syncWorkspaceSelectors();
    const previous = pane.workspace;
    try {
        await saveTask;
        const stored = pane.drafts.get(id);
        // A clean snapshot of the page already on screen is not restored: the page is read
        // again and only the parts that differ between the branches are replaced.
        const saved =
            stored &&
            (stored.dirty ||
                stored.resource ||
                stored.fileEditor ||
                resourceView ||
                fileEditor ||
                stored.boot.file !== boot.file ||
                stored.boot.contentLanguage !== boot.contentLanguage)
                ? stored
                : undefined;
        let page: PageResponse | undefined;
        let nav = "";
        if (!saved) {
            let response = await workspaceFetch(localeUrl(path), undefined, id);
            if (!response.ok) response = await workspaceFetch("/", undefined, id);
            if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
            const document = new DOMParser().parseFromString(await response.text(), "text/html");
            const data = document.getElementById("boot");
            const preview = document.querySelector("main .preview-content");
            const navigation = document.getElementById("nav-groups");
            if (!data || !preview || !navigation) throw new Error(t("Failed to load workspace"));
            const next = JSON.parse(data.textContent ?? "{}") as Boot;
            page = {
                title: document.title,
                boot: next,
                html: preview.innerHTML,
                errors: [],
            };
            nav = navigation.innerHTML;
        }
        await saveTask;
        capturePane();
        resourceView?.element.remove();
        resourceView = undefined;
        pane.workspace = id;
        selectWorkspace(id);
        textfiles = workspaceTextfiles(id);
        if (saved) {
            pane.draft = saved;
            restorePane(pane);
        } else if (page) {
            pane.draft = undefined;
            mainEl.hidden = false;
            $("cm").hidden = false;
            document.body.classList.remove("textfile-open", "resource-library-open");
            updateNav($("nav-groups"), nav);
            // The same page on another branch keeps the scroll positions and the cursor.
            // The preview then replaces only the blocks that differ.
            const samePage =
                !fileEditor &&
                page.boot.file === boot.file &&
                page.boot.contentLanguage === boot.contentLanguage;
            swapDoc(page, false, samePage, samePage);
        }
        pendingContentFiles = [];
        document.dispatchEvent(new Event("dooc:workspace-changed"));
        history.replaceState(null, "", applicationHref(currentUrl()));
        void refreshNav();
        if (saved) {
            if (saved.dirty) void render();
            else await openDoc(currentPath);
        }
    } catch (error) {
        setStatus(t("Failed to load workspace: {error}", { error: String(error) }), true);
        if (pane.workspace !== previous && pane.drafts.has(previous)) {
            pane.workspace = previous;
            pane.draft = pane.drafts.get(previous);
            restorePane(pane);
        }
    } finally {
        setPaneBusy(false);
        syncPane();
    }
    if (pane.pendingWorkspace && pane === activePane) {
        const next = pane.pendingWorkspace;
        delete pane.pendingWorkspace;
        await changeWorkspace(next, pane);
    }
};
const runBranchAction = async (
    pane: PreviewPane,
    action: BranchAction,
    base?: string,
    requestCommit?: string,
): Promise<boolean | undefined> => {
    const from = pane.workspace;
    const project = projectFor(from);
    if (!project || branchActions.has(from)) return;
    const current = () => pane === activePane && pane.workspace === from && !paneBusy;
    branchActions.set(from, action);
    syncBranchShortcuts();
    try {
        if (pane !== activePane) await activatePane(pane);
        if (!current() || boot.readOnly) return;
        const page = boot;
        const prepare = async () => {
            if (action === "commit" || action === "request" || action === "merge") {
                if (dirty || saveTask || fileEditor) await save();
                if (!current() || dirty || boot !== page) return false;
                if (!fileEditor && textfiles.hasUnsavedChanges()) await textfiles.flush(true);
            }
            await commitQueues.get(from);
            return current() && !boot.readOnly;
        };
        const ready = () =>
            current() &&
            boot === page &&
            !boot.readOnly &&
            !dirty &&
            !saveTask &&
            !textfiles.hasUnsavedChanges() &&
            !reviewConflicts(from);
        if (action === "commit") {
            const status = await commitBranch(from, project, ready, committed, prepare);
            if (status && current()) setStatus(status);
            return;
        }
        if (!(await prepare())) return;
        if (action === "merge") {
            if (!ready()) return;
            await commitPending(from, project, committed);
            return current();
        }
        if (action === "push") {
            if (!project.push) return;
            const pushed = await pushBranch(from, project);
            if (current()) setStatus(pushed ? "Push complete" : "No commits to push");
        } else if (action === "request") {
            if (!project.push || !base || base === project.branch || !ready()) return;
            const { number } = await requestPullRequest(
                from,
                project,
                base,
                requestCommit,
                committed,
            );
            if (current())
                setStatus(
                    number
                        ? t("Pull request #{number} updated: {branch} → {base}", {
                              number,
                              branch: project.branch,
                              base,
                          })
                        : t("Pull request opened: {branch} → {base}", {
                              branch: project.branch,
                              base,
                          }),
                );
        } else if (project.remoteChanged && !pulling) {
            const canPull = () => current() && !reviewConflicts(from) && pullReady();
            if (await pullBranch(from, project.branch, canPull)) {
                pausedPulls.delete(from);
                if (!current()) return;
                await refreshPulledContent();
                if (current()) setStatus("Pull complete");
            }
        }
    } catch (error) {
        if (current()) setStatus(t(error instanceof Error ? error.message : String(error)), true);
    } finally {
        branchActions.delete(from);
        if (action === "request") forgetPullRequests(project.project);
        syncBranchShortcuts();
        // A local commit or push may have succeeded before a later step failed.
        invalidateWorkspaceOptions();
    }
};
/** Commit the open branch, then open the target branch with this one as the incoming side. */
const mergeOpenBranch = async (pane: PreviewPane, selector: HTMLSelectElement, base: string) => {
    const from = pane.workspace;
    if (!(await runBranchAction(pane, "merge"))) return;
    await refreshWorkspaceOptions(pane);
    if (pane !== activePane || pane.workspace !== from || paneBusy) return;
    const target = workspaceOptions.get(from)?.find((item) => item.mergeTarget === base);
    if (!target || ![...selector.options].some((option) => option.value === target.id)) return;
    selector.value = target.id;
    await selectPaneWorkspace(pane, selector, "merge");
};
const selectPaneWorkspace = async (
    pane: PreviewPane,
    selector: HTMLSelectElement,
    action?: "review" | "settings" | BranchAction,
    pullRequest?: GitPullRequest,
    requestBase?: string,
    requestCommit?: string,
): Promise<void> => {
    if (selector.disabled || !panes.includes(pane)) return;
    const id = selector.value;
    const option = [...selector.options].find((item) => item.value === id);
    if (!option || option.disabled) return;
    const item = workspaceOptions.get(pane.workspace)?.find((item) => item.id === id);
    if (action === "commit" || action === "push" || action === "pull" || action === "request") {
        // The picker temporarily selects the target when requesting a different base.
        const base = requestBase ?? item?.syncBranch ?? option.dataset.branch;
        if (action === "request") syncWorkspaceSelectors();
        await runBranchAction(pane, action, base, requestCommit);
        return;
    }
    let branch = option.dataset.branch;
    const create = option.dataset.create === "true";
    const source = option.dataset.workspace;
    const from = pane.workspace;
    const previous = projectFor(from);
    let startPull = false;
    let controls: ReturnType<typeof branchControls> | undefined;
    delete pane.pendingWorkspace;
    if (item?.manage === "fetch" && !action) {
        // Origin is read in the background: the selector and the editor stay usable, and the
        // result is offered when it arrives.
        syncWorkspaceSelectors();
        if (fetchingBranches.has(from)) return;
        fetchingBranches.add(from);
        setStatus(t("Fetching from origin…"));
        void manageBranches(from, "fetch")
            .then(
                () => {
                    if (workspaceId() === from) setStatus("");
                    invalidateWorkspaceOptions();
                },
                (error) => showNotice(t(error instanceof Error ? error.message : String(error))),
            )
            .finally(() => fetchingBranches.delete(from));
        return;
    }
    if (!create && !item?.manage && !action) chosenOptions.set(pane.id, id);
    openingWorkspaceBranch = true;
    syncWorkspaceSelectors();
    try {
        if (create) {
            const body = document.createElement("div");
            body.className = "dialog-fields";
            const name = document.createElement("input");
            name.type = "text";
            name.maxLength = 256;
            name.autocomplete = "off";
            name.required = true;
            const hint = document.createElement("p");
            hint.id = "branch-creation-hint";
            name.setAttribute("aria-describedby", hint.id);
            hint.textContent = t(
                "New branches start from the latest commit. Unsaved changes stay in the current workspace.",
            );
            body.append(titledField(t("Branch name"), name), hint);
            if (previous) {
                controls = branchControls(previous, "create");
                body.append(controls.body);
            }
            const answer = showDialog(t("Create branch"), body, [
                { value: "", label: t("Cancel") },
                { value: "create", label: t("Create branch") },
            ]);
            const dialog = body.closest("dialog");
            if (dialog) {
                dialog.dataset.theme =
                    pane.element.dataset.theme ?? document.documentElement.dataset.theme ?? "auto";
            }
            const submit = dialog?.querySelector<HTMLButtonElement>(
                ".dialog-actions button:last-child",
            );
            if (submit) {
                submit.disabled = true;
                name.addEventListener("input", () => {
                    submit.disabled = !name.value.trim();
                });
                name.addEventListener("keydown", (event) => {
                    if (event.key === "Enter" && !event.isComposing) {
                        event.preventDefault();
                        submit.click();
                    }
                });
            }
            name.focus();
            if ((await answer) !== "create") return;
            branch = name.value.trim();
            if (!branch) return;
        }
        await activatePane(pane);
        if (!panes.includes(pane) || pane !== activePane || pane.workspace !== from || paneBusy)
            return;
        if (action === "settings") {
            if (!boot.readOnly && previous && (await configureBranches(previous))) {
                pausedPulls.delete(from);
                startPull = branchPreferences(previous).pull;
            }
            return;
        }
        if (item?.manage) {
            await manageBranches(from, item.manage);
            invalidateWorkspaceOptions();
            return;
        }
        if (action === "merge" || action === "review") {
            const target = pullRequest?.base ?? item?.mergeTarget;
            if (!target || panes.length !== 1 || boot.readOnly) return;
            const workspace = pullRequest
                ? from
                : branch === undefined
                  ? id
                  : (await resolveWorkspaceBranch(branch, false, source ?? from)).id;
            if (pane !== activePane || pane.workspace !== from || paneBusy) return;
            if (!pullRequest) await changeWorkspace(workspace, pane);
            else if (resourceView || fileEditor) await navigateTo(currentPath);
            if (
                pane !== activePane ||
                pane.workspace !== workspace ||
                paneBusy ||
                resourceView ||
                fileEditor ||
                boot.readOnly
            )
                return;
            // A request shows where its decisions will be made before its branch is prepared.
            const opened = pullRequest ? openingReview() : undefined;
            try {
                const state = await pageWorkspace(workspace).request<GitState>("git", {
                    action: "branches",
                });
                if (state.branch !== target)
                    throw new Error(t("Repository changed. Reload before continuing."));
                const branches = incomingBranches(workspace, state);
                if (pullRequest && !branches.includes(pullRequest.head))
                    branches.push(pullRequest.head);
                if (
                    pane !== activePane ||
                    pane.workspace !== workspace ||
                    paneBusy ||
                    resourceView ||
                    fileEditor ||
                    boot.readOnly ||
                    panes.length !== 1
                )
                    return;
                openBranchConflicts(
                    {
                        target: state.branch,
                        branches,
                        defaultBranch: state.branchSync?.defaultBranch,
                        preferred:
                            pullRequest?.head ??
                            (previous?.branch !== state.branch
                                ? previous?.branch
                                : state.branchSync?.defaultBranch),
                        pullRequest,
                    },
                    {
                        workspace,
                        theme,
                        currentFile: ownWatchPath,
                        canApply: () =>
                            activePane.workspace === workspace &&
                            !paneBusy &&
                            !boot.readOnly &&
                            !dirty &&
                            !saveTask &&
                            !textfiles.hasUnsavedChanges() &&
                            !hasManifestDraft() &&
                            !hasSubformatDraft(),
                        onDirty: () => setDirty(dirty),
                        onIssues: sidebarIssues.update,
                        // The preview follows the review to the page of the change on display.
                        onLocation: (file) => {
                            if (
                                activePane.workspace !== workspace ||
                                dirty ||
                                file === ownWatchPath()
                            )
                                return;
                            const item = [
                                ...document.querySelectorAll<HTMLElement>(
                                    "#sidebar [data-source-file]",
                                ),
                            ].find((entry) => entry.dataset.sourceFile === file);
                            const link =
                                item?.id === "nav-docs"
                                    ? document.querySelector<HTMLAnchorElement>("#site-title")
                                    : item?.querySelector<HTMLAnchorElement>(
                                          ":scope > .nav-row > a[href]",
                                      );
                            if (link) void navigateTo(workspacePath(workspaceLink(link).pathname));
                        },
                        onRemoteMerge: async (base) => {
                            forgetPullRequests();
                            const notice = await refreshMergedBranch(workspace, base);
                            invalidateWorkspaceOptions();
                            if (activePane.workspace === workspace)
                                setStatus(notice ?? "Pull request merged", !!notice);
                        },
                        onApplied: (files, finished) => {
                            forgetPullRequests();
                            invalidateWorkspaceOptions();
                            if (finished && activePane.workspace === workspace)
                                setStatus(
                                    finished === "request" ? "Pull request merged" : "Merged",
                                );
                            // Only what the merge changed is shown again; a merge that does not
                            // touch this document leaves the page, its navigation and editor alone.
                            if (activePane.workspace === workspace && files.length)
                                void handleContentChange(files);
                        },
                    },
                );
            } finally {
                // The review, which mounts its own bar in the same task, takes its place.
                opened?.();
            }
            return;
        }
        if (branch === undefined) await changeWorkspace(id, pane);
        else {
            await openWorkspaceBranch(branch, create, from, String(pane.id), source);
            controls?.save(branch);
        }
    } catch (error) {
        if (item?.manage || action)
            await showNotice(t(error instanceof Error ? error.message : String(error)));
        else setStatus(t("Failed to load workspace: {error}", { error: String(error) }), true);
    } finally {
        openingWorkspaceBranch = false;
        syncWorkspaceSelectors();
        if (panes.includes(pane))
            void Promise.resolve(refreshWorkspaceOptions(pane)).finally(() => {
                chosenOptions.delete(pane.id);
            });
        else chosenOptions.delete(pane.id);
        if (startPull) void autoPull();
    }
};
document.addEventListener("dooc:workspace-changed", () => void refreshWorkspaceOptions());
document.addEventListener("docs:ui-language", syncWorkspaceSelectors);
document.addEventListener("docs:branch-preferences", syncBranchShortcuts);
document.addEventListener("dooc:branch-status", (event) => {
    const detail = (event as CustomEvent<{ workspace: string; action: string }>).detail;
    if (!detail?.workspace || !detail.action) return;
    const { workspace, action } = detail;
    if (action === "reviews" || action.endsWith("Pr"))
        forgetPullRequests(projectFor(workspace)?.project);
    if (action === "commit" || action === "pull") committed(workspace);
    else invalidateWorkspaceOptions();
});
$("sidebar").addEventListener("click", (event) => {
    if (!(event.target as Element).closest("#nav-tools button.workspace-address")) return;
    event.preventDefault();
    $("editor-open-workspace").click();
});
$("editor-open-workspace").addEventListener("click", () => {
    document.dispatchEvent(
        new CustomEvent("dooc:open-workspace", { detail: { pane: String(activePane.id) } }),
    );
});
document.addEventListener("dooc:select-workspace", (event) => {
    const {
        id,
        from,
        pane: target,
        path,
    } = (event as CustomEvent<{ id: string; from?: string; pane?: string; path?: string }>).detail;
    const pane =
        target === undefined ? activePane : panes.find((item) => String(item.id) === target);
    if (!pane || (from && pane.workspace !== from)) {
        syncPane();
        return;
    }
    if (pane !== activePane) {
        pane.pendingWorkspace = id;
        syncPane();
        return;
    }
    void changeWorkspace(id, pane, path);
});
for (const event of ["pointerdown", "focusin"]) {
    paneHost.addEventListener(event, (ev) => {
        if (panes.length < 2 || (ev.target as Element).closest(".pane-language, .in-toc")) return;
        const element = (ev.target as Element).closest(".preview-pane");
        const pane = panes.find((item) => item.element === element);
        if (pane) void activatePane(pane);
    });
}
// Focus entering a sandboxed figure iframe does not bubble into its parent pane.
window.addEventListener("blur", () => {
    setTimeout(() => {
        if (panes.length < 2) return;
        const element = document.activeElement?.closest(".preview-pane");
        const pane = panes.find((item) => item.element === element);
        if (pane) void activatePane(pane);
    }, 0);
});

const changeLanguage = async (language: string): Promise<void> => {
    if (paneBusy || language === boot.contentLanguage) return;
    setPaneBusy(true);
    syncWorkspaceSelectors();
    $<HTMLSelectElement>("fm-lang").disabled = true;
    try {
        await saveTask;
        if (!(await confirmLeave())) return;
        const opened = await openDoc(currentPath, language);
        if (opened === undefined) return;
        if (!opened) {
            setStatus(t("Failed to load pane"), true);
            return;
        }
        syncPane();
        history.replaceState(null, "", applicationHref(currentUrl()));
        closeLanguageMenu();
        await refreshNav();
    } finally {
        $<HTMLSelectElement>("fm-lang").disabled = false;
        updateLanguageControls();
        setPaneBusy(false);
        syncWorkspaceSelectors();
    }
};
const toggleTranslation = async (language: string): Promise<void> => {
    const targetWorkspace = workspaceId();
    const source = boot.sourceLanguage ?? boot.defaultLang;
    if (paneBusy || boot.readOnly || language === source) return;
    const docId = boot.docId;
    const file = boot.file;
    const added = !boot.translatedLanguages?.includes(language);
    const originalPane = activePane;
    try {
        if (!added) {
            for (const pane of panes) {
                if (pane.workspace !== targetWorkspace) continue;
                const state = pane === activePane ? boot : pane.draft?.boot;
                if (state?.docId !== docId || state.contentLanguage !== language) continue;
                await activatePane(pane);
                if (activePane !== pane) return;
                await changeLanguage(source);
                if (boot.contentLanguage !== source) return;
            }
            await activatePane(originalPane);
        }
        if (paneBusy || boot.docId !== docId) return;
        setPaneBusy(true);
        syncWorkspaceSelectors();
        $<HTMLSelectElement>("fm-lang").disabled = true;
        await saveTask;
        const response = await localeFetch("/api/translation", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ file, language, added }),
        });
        const result = (await response.json()) as {
            error?: string;
            translatedLanguages?: string[];
        };
        if (!response.ok) throw new Error(result.error ?? response.statusText);
        boot.translatedLanguages = result.translatedLanguages;
        for (const pane of panes) {
            if (pane.workspace === targetWorkspace && pane.draft?.boot.docId === docId)
                pane.draft.boot.translatedLanguages = result.translatedLanguages;
        }
        updateLanguageControls();
        await refreshNav();
    } catch (error) {
        setStatus(String(error), true);
    } finally {
        $<HTMLSelectElement>("fm-lang").disabled = false;
        setPaneBusy(false);
        syncWorkspaceSelectors();
    }
};
$("split-preview").addEventListener("click", () => {
    if (paneBusy) return;
    setPaneBusy(true);
    syncWorkspaceSelectors();
    void (async () => {
        try {
            await saveTask;
            if (panes.length === 2) {
                const other = panes.find((pane) => pane !== activePane);
                if (
                    other &&
                    (other.readingDrafts?.size ||
                        [...other.drafts.values()].some(
                            (draft) =>
                                draft.dirty ||
                                (draft.fileEditor?.element.dataset.dirty === "true" &&
                                    !draft.fileEditor.element.dataset.cached) ||
                                (draft.resource && hasManifestDraft(draft.resource.element)),
                        )) &&
                    !(await confirmDialog(
                        t("Close pane and discard its unsaved changes?"),
                        t("Discard changes"),
                        true,
                    ))
                )
                    return;
                for (const draft of other?.drafts.values() ?? []) {
                    draft.resource?.dispose?.();
                    draft.fileEditor?.dispose();
                }
                other?.element.remove();
                panes.splice(0, panes.length, activePane);
                setDirty(dirty);
            } else {
                const response = await localeFetch(
                    `/api/page?route=${encodeURIComponent(currentPath)}`,
                );
                if (!response.ok) throw new Error(String(response.status));
                const data = (await response.json()) as PageResponse;
                capturePane();
                const element = document.createElement("section");
                element.className = "preview-pane";
                element.dataset.theme =
                    activePane.element.dataset.theme ??
                    document.documentElement.dataset.theme ??
                    "auto";
                const actions = paneActions.cloneNode(true) as HTMLElement;
                for (const control of actions.querySelectorAll(
                    ".page-controls, #editor-page-actions",
                ))
                    control.remove();
                element.append(actions);
                const content = document.createElement("div");
                content.className = "preview-content";
                element.append(content);
                const pane: PreviewPane = {
                    id: paneSequence++,
                    element,
                    workspace: activePane.workspace,
                    drafts: new Map(),
                };
                panes.push(pane);
                paneHost.append(element);
                clearPreviewHi();
                activePane = pane;
                resourceView = undefined;
                $("cm").hidden = false;
                document.body.classList.remove("textfile-open", "resource-library-open");
                mainEl = element.querySelector(":scope > .preview-content") as HTMLElement;
                swapDoc(data, false);
                syncPane();
            }
            paneHost.classList.toggle("split", panes.length === 2);
            for (const pane of panes) {
                if (panes.length === 2) pane.element.tabIndex = 0;
                else pane.element.removeAttribute("tabindex");
            }
            document.dispatchEvent(new Event("docs:panes-changed"));
            $("split-preview").setAttribute("aria-pressed", String(panes.length === 2));
        } catch {
            setStatus(t("Failed to load pane"), true);
        } finally {
            setPaneBusy(false);
            syncWorkspaceSelectors();
        }
    })();
});

// Editor history belongs to a pane, workspace, language and file.
const docStates = new Map<string, EditorState>();

const swapDoc = (data: PageResponse, remember = true, following = false, inPlace = false): void => {
    const prevKey = stateKey(boot);
    const previousText = view.state.doc.toString();
    const previousSelection = view.state.selection.main;
    const previousScroll = view.scrollDOM.scrollTop;
    activePane.drafts.delete(activePane.workspace);
    activePane.draft = undefined;
    const key = stateKey(data.boot);
    const draft = activePane.readingDrafts?.get(key);
    activePane.readingDrafts?.delete(key);
    boot = draft?.boot ?? data.boot;
    siteTitle = boot.siteTitle;
    siteIcon = boot.siteIcon;
    baseRaw = draft?.baseRaw ?? boot.baseRaw;
    applySpellcheckLang();
    rebuildCompletions();
    // Recreate the whole state (with dispatch, undo history would stay linked to the previous
    // doc, letting undo bring back another doc's content and save it). setState bypasses the
    // updateListener, so it doesn't trigger onChange (marking dirty / autosave) either.
    // A previously opened doc gets its last state (= undo history) back. If it differs from disk
    // (discarded unsaved edits / external change), replacing it with the disk content is recorded
    // as one step, so undo can go back to it too.
    if (remember) docStates.set(prevKey, view.state);
    const cached = docStates.get(key);
    view.setState(cached ?? EditorState.create({ doc: boot.body, extensions: editorExtensions() }));
    if (cached && !draft && cached.doc.toString() !== boot.body) {
        suppressChange = true;
        view.dispatch({ changes: { from: 0, to: cached.doc.length, insert: boot.body } });
    }
    if (inPlace) {
        // Carry the cursor across the text both versions share around the changed part.
        const text = view.state.doc.toString();
        const limit = Math.min(previousText.length, text.length);
        let prefix = 0;
        while (prefix < limit && previousText[prefix] === text[prefix]) prefix++;
        let suffix = 0;
        while (
            suffix < limit - prefix &&
            previousText[previousText.length - 1 - suffix] === text[text.length - 1 - suffix]
        )
            suffix++;
        const map = (position: number) =>
            position <= prefix
                ? position
                : position >= previousText.length - suffix
                  ? position + text.length - previousText.length
                  : prefix;
        view.dispatch({
            selection: { anchor: map(previousSelection.anchor), head: map(previousSelection.head) },
        });
        view.scrollDOM.scrollTop = previousScroll;
        view.requestMeasure({
            read: () => {},
            write: () => {
                view.scrollDOM.scrollTop = previousScroll;
            },
        });
    }
    updateLanguageControls();
    applyUiLanguage();
    document.title = data.title;
    setDirty(!!draft);
    conflictPending = draft?.conflictPending ?? false;
    setStatus("");
    renderRevision++;
    apply(
        {
            html: draft?.html ?? data.html,
            gitBase: boot.gitBase,
            errors: data.errors,
            issues: boot.issues,
            blockLines: draft?.blockLines ?? boot.blockLines,
            filePreviews: boot.filePreviews,
            previews: boot.previews,
            origin: boot.origin,
        },
        false,
        following,
    );
    if (!following) activePane.element.scrollTop = 0;
    syncPane();
    const unsavedFiles = Object.keys(textfiles.previewFiles());
    if (draft || unsavedFiles.length) schedulePreview(unsavedFiles);
    if (draft && autosaveEl.checked) autosave();
    scheduleValidation();
};

// Undefined cancels a stale response; only a failed request needs navigation fallback.
const openDoc = async (
    path: string,
    language = boot.contentLanguage ?? boot.defaultLang,
    signal?: AbortSignal,
    progress?: NavigationProgress,
): Promise<boolean | undefined> => {
    const requestedBoot = boot;
    const requestedDoc = view.state.doc;
    const requestedFm = JSON.stringify(readFm());
    try {
        const res = await workspaceFetch(
            `/api/page?route=${encodeURIComponent(path)}`,
            {
                headers: { "x-docs-language": language },
                signal,
            },
            activePane.workspace,
        );
        if (signal?.aborted) return;
        if (!res.ok) {
            return false;
        }
        const data = JSON.parse(await readNavigationText(res, progress, signal)) as PageResponse & {
            redirect?: string;
        };
        if (
            signal?.aborted ||
            boot !== requestedBoot ||
            view.state.doc !== requestedDoc ||
            JSON.stringify(readFm()) !== requestedFm
        )
            return;
        if (data.redirect) {
            location.assign(
                applicationHref(
                    data.redirect.startsWith("/") ? resourceUrl(data.redirect) : data.redirect,
                ),
            );
            return;
        }
        swapDoc(data);
        return true;
    } catch {
        if (signal?.aborted) return;
        return false;
    }
};

const scrollToAnchor = (hash: string): void => {
    if (!hash) {
        (resourceView?.element ?? activePane.element).scrollTop = 0;
        return;
    }
    let id: string;
    try {
        id = decodeURIComponent(hash.slice(1));
    } catch {
        return;
    }
    const target = (resourceView?.element ?? mainEl).querySelector(`#${CSS.escape(id)}`);
    target?.dispatchEvent(new Event("docs:reveal-section", { bubbles: true }));
    target?.scrollIntoView({ block: "start" });
};

const isResourcePath = (path: string): boolean =>
    path === "/"
        ? document.querySelector(".nav-root[data-root-resource]") !== null
        : [
              ...document.querySelectorAll<HTMLAnchorElement>(
                  "[data-subformat-nav] > .nav-row > a",
              ),
          ].some((link) => workspacePath(link.pathname) === path) || isToolPath(path);
let navigationTask: Promise<boolean> | undefined;
let documentLeaveTask: Promise<boolean> | undefined;
let navigationController: AbortController | undefined;
const navigateTo = async (path: string, hash = "", popped?: URL, reload = false): Promise<void> => {
    navigationController?.abort();
    const controller = new AbortController();
    navigationController = controller;
    resourceRevision++;
    const { signal } = controller;
    pendingNavigationPath = path;
    focusNavTree(document.getElementById("nav-groups"), localeUrl(path));
    const loading = startNavLoading(signal);
    workspace.setAttribute("aria-busy", "true");
    let completed = false;
    const confirmDocument = async (): Promise<boolean> => {
        await saveTask;
        if (signal.aborted) return false;
        documentLeaveTask ??= confirmLeave().finally(() => {
            documentLeaveTask = undefined;
        });
        return (await documentLeaveTask) && !signal.aborted;
    };
    const commitUrl = (): void => {
        completed = true;
        const url = currentUrl(hash);
        const current = workspacePage();
        if (!popped && current.pathname + current.search + current.hash !== url)
            history.pushState(null, "", applicationHref(url));
    };
    const complete = (): void => {
        commitUrl();
        scrollToAnchor(hash);
        loading.finish(true);
    };
    try {
        while (paneBusy && !signal.aborted) await paneIdle;
        if (signal.aborted) return;
        const language =
            popped?.searchParams.get("lang") ?? boot.contentLanguage ?? boot.defaultLang;
        navigationTask ??= confirmFileEditorLeave().finally(() => {
            navigationTask = undefined;
        });
        if (!(await navigationTask) || signal.aborted) return;
        if (isResourcePath(path)) {
            const editor = popped?.searchParams.get("editor");
            if (
                (editor && editor !== boot.docId) ||
                language !== (boot.contentLanguage ?? boot.defaultLang)
            ) {
                if (!(await confirmDocument())) return;
                const link = document.querySelector<HTMLAnchorElement>(
                    `#nav-docs [data-doc-id="${CSS.escape(editor ?? boot.docId)}"] > .nav-row > a`,
                );
                const opened = await openDoc(
                    link ? workspacePath(link.pathname) : currentPath,
                    language,
                    signal,
                );
                if (signal.aborted || opened === undefined) return;
                if (!opened) return;
            }
            const tool = path.startsWith("/_") && toolPage(path);
            if (tool) {
                const current = showResource(tool);
                if (!current) return;
                commitUrl();
                pendingNavigationPath = undefined;
                workspace.removeAttribute("aria-busy");
                if (tool.pending && !(await loadTool(current, loading.update))) return;
                if (signal.aborted || resourceView !== current) return;
                scrollToAnchor(hash);
                loading.finish(true);
                return;
            }
            const opened = await openResource(path, signal, loading.update);
            if (signal.aborted || opened === undefined) return;
            if (opened) {
                complete();
                return;
            }
        } else if (
            !reload &&
            path === currentPath &&
            language === (boot.contentLanguage ?? boot.defaultLang)
        ) {
            closeResource();
            complete();
            return;
        }
        if (!(await confirmDocument())) return;
        const opened = await openDoc(path, language, signal, loading.update);
        if (signal.aborted || opened === undefined) return;
        if (opened) {
            closeResource();
            complete();
            return;
        }
        if ((await confirmLeave(true)) && !signal.aborted) {
            completed = true;
            goToPage(popped?.href ?? localeUrl(path + hash));
        }
    } finally {
        if (navigationController === controller) {
            pendingNavigationPath = undefined;
            if (popped && !completed && !signal.aborted)
                history.replaceState(null, "", applicationHref(currentUrl()));
            workspace.removeAttribute("aria-busy");
            updateNavLocation();
        }
        loading.finish();
    }
};
(window as unknown as { __docsNavigate: typeof navigateTo }).__docsNavigate = navigateTo;

workspace.addEventListener("docs:follow-chapter", async (event) => {
    const { path, signal, activate, finished } = (event as CustomEvent<ReadingFollow>).detail;
    const pane = activePane;
    const original = boot;
    const available = () =>
        !signal.aborted &&
        event.target === pane.element &&
        pane === activePane &&
        boot === original &&
        !pendingNavigationPath &&
        !paneBusy &&
        !fileEditor &&
        !view.composing;
    try {
        if (
            !available() ||
            (resourceView && (hasManifestDraft(resourceView.element) || hasSubformatDraft()))
        )
            return;
        const response = await localeFetch(`/api/page?route=${encodeURIComponent(path)}`, {
            signal,
        });
        if (!response.ok || !available()) return;
        const data = (await response.json()) as PageResponse | ResourcePage | { redirect: string };
        if (!available() || "redirect" in data) return;
        if ("path" in data) {
            if (data.path === path)
                activate(() => {
                    showResource(data, true);
                    history.replaceState(history.state, "", applicationHref(currentUrl()));
                }, true);
            return;
        }
        if (data.boot.path !== path) return;
        await saveTask;
        if (!available()) return;
        if (dirty && autosaveEl.checked && !conflictPending) await save("automatic");
        if (!available()) return;
        // Capture only a dirty chapter. Clean chapters use the usual per-file undo history.
        const draft = dirty
            ? {
                  boot,
                  baseRaw,
                  conflictPending,
                  html: mainEl.innerHTML,
                  blockLines: lastBlockLines,
                  workspace: pane.workspace,
              }
            : undefined;
        activate(() => {
            if (draft) {
                pane.readingDrafts ??= new Map();
                pane.readingDrafts.set(stateKey(boot), draft);
            }
            if (resourceView) closeResource();
            swapDoc(data, true, true);
            history.replaceState(history.state, "", applicationHref(currentUrl()));
        });
    } catch {
        if (available()) setStatus(t("Failed to load pane"), true);
    } finally {
        finished();
    }
});

let lastReadingBlock: Corr | undefined;
workspace.addEventListener("docs:reading-line", (event) => {
    if (event.target !== activePane.element || !ranges.length || fileEditor) return;
    const y = (event as CustomEvent<number>).detail;
    let low = 0;
    let high = ranges.length;
    while (low + 1 < high) {
        const mid = (low + high) >>> 1;
        if ((ranges[mid]?.el.getBoundingClientRect().top ?? Infinity) <= y) low = mid;
        else high = mid;
    }
    const block = ranges[low];
    if (!block || block === lastReadingBlock) return;
    lastReadingBlock = block;
    const at = view.state.doc.line(Math.max(1, Math.min(block.ln, view.state.doc.lines))).from;
    view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "nearest" }) });
});

const reconcileRemoval = async (result: RemovalResult): Promise<void> => {
    const resource = resourceView?.path;
    const lostDoc = result.removed.ids.includes(boot.docId);
    const lostResource = resource && result.removed.paths.includes(resource);
    if (lostDoc) {
        if (!result.editorPath || !(await openDoc(result.editorPath))) {
            boot = {
                ...boot,
                file: "",
                docId: "",
                sourceFile: undefined,
                path: "/",
                title: "",
                body: "",
                baseRaw: "",
                blockLines: [],
                icon: null,
            };
            baseRaw = "";
            setDirty(false);
            view.setState(EditorState.create({ extensions: editorExtensions() }));
            mainEl.replaceChildren();
            syncPane();
        }
    }
    if (resource && result.moved[resource] && resourceView)
        resourceView.path = result.moved[resource] as string;
    if (lostResource || (lostDoc && !resource)) {
        if (boot.file && result.path === boot.path) closeResource();
        else if (!(await openResource(result.path))) {
            if (boot.file) closeResource();
            else await openResource("/_manifest");
        }
    }
    await refreshNav();
    history.replaceState(null, "", applicationHref(currentUrl(workspacePage().hash)));
};

sidebarWindow.__docsBeforeRemoval = async (scope, workspace) => {
    if (scope.ids.includes(boot.docId) && workspace === workspaceId()) {
        await saveTask;
        if (dirty) {
            if (
                !autosaveEl.checked &&
                !(await confirmDialog(
                    t("Save your changes before removing this entry?"),
                    t("Save"),
                ))
            )
                return false;
            await save();
            if (dirty) return false;
        }
    }
    for (const pane of panes) {
        if (
            [...(pane.readingDrafts?.values() ?? [])].some(
                (draft) => draft.workspace === workspace && scope.ids.includes(draft.boot.docId),
            ) &&
            !(await confirmDialog(
                t("You have unsaved changes. Discard them and leave?"),
                t("Discard changes"),
                true,
            ))
        )
            return false;
        const draft = pane.drafts.get(workspace);
        if (draft && draft.boot !== boot && scope.ids.includes(draft.boot.docId) && draft.dirty) {
            await showNotice(t("Save the changes in the other pane before removing this entry."));
            return false;
        }
    }
    if (
        workspace === workspaceId() &&
        (hasManifestDraft() || scope.files.some((file) => textfiles.snapshot(file).dirty))
    ) {
        await showNotice(t("Save the open file changes before removing this entry."));
        return false;
    }
    return true;
};
sidebarWindow.__docsAfterRemoval = async (result, workspace) => {
    for (const pane of panes) {
        for (const [key, draft] of pane.readingDrafts ?? []) {
            if (draft.workspace !== workspace) continue;
            if (result.removed.ids.includes(draft.boot.docId)) pane.readingDrafts?.delete(key);
            else draft.boot.path = result.moved[draft.boot.path] ?? draft.boot.path;
        }
        const draft = pane.drafts.get(workspace);
        if (draft && draft.boot !== boot) {
            if (
                result.removed.ids.includes(draft.boot.docId) ||
                (draft.resource && result.removed.paths.includes(draft.resource.path))
            )
                draft.removal = result;
            if (result.moved[draft.boot.path])
                draft.boot.path = result.moved[draft.boot.path] as string;
        }
    }
    if (workspace === workspaceId()) await reconcileRemoval(result);
};

const docAction = async (id: string, action: string): Promise<void> => {
    if (paneBusy) return;
    if (action === "rename") startRename(id);
    if (action === "delete") {
        const item = document.querySelector(`#nav-docs [data-doc-id="${CSS.escape(id)}"]`);
        if (item)
            document.dispatchEvent(new CustomEvent("docs:remove-sidebar-entry", { detail: item }));
    }
};
(window as unknown as { __docsDocAction: typeof docAction }).__docsDocAction = docAction;
const initialAction = workspacePage().searchParams.get("doc-action");
if (initialAction) {
    history.replaceState(null, "", applicationHref(localeUrl(currentPath + workspacePage().hash)));
    void docAction(boot.docId, initialAction);
}

// Document links stay in the editor; full navigation also checks drafts before leaving.
const isDocPath = (path: string): boolean =>
    path === "/" ||
    [
        ...document.querySelectorAll<HTMLAnchorElement>("#nav-groups [data-doc-id] > .nav-row > a"),
    ].some((link) => workspacePath(new URL(link.href).pathname) === path);

document.addEventListener("click", (ev) => {
    if (
        ev.defaultPrevented ||
        ev.button !== 0 ||
        ev.metaKey ||
        ev.ctrlKey ||
        ev.shiftKey ||
        ev.altKey
    ) {
        return;
    }
    const a = (ev.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) {
        return;
    }
    const url = workspaceLink(a);
    const path = workspacePath(url.pathname);
    if (url.origin !== location.origin || (!isDocPath(path) && !isResourcePath(path))) {
        if (url.protocol !== "http:" && url.protocol !== "https:") return;
        ev.preventDefault();
        void leavePage(url.href);
        return;
    }
    ev.preventDefault();
    void navigateTo(path + (path.startsWith("/_format") ? formatQuery(url) : ""), url.hash);
});

const formatQuery = (url: URL): string => {
    const params = new URLSearchParams(url.search);
    for (const key of ["lang", "editor", "version", "manifest"]) params.delete(key);
    return params.size ? `?${params}` : "";
};

// History navigation shares cancellation with clicks so stale responses cannot rewrite the URL.
window.addEventListener("popstate", () => {
    const target = workspacePage();
    const path = workspacePath(target.pathname);
    void navigateTo(
        path + (path.startsWith("/_format") ? formatQuery(target) : ""),
        target.hash,
        target,
    );
});

const llmEditor = (): EditorView | undefined => {
    if (fileEditor) {
        const element = fileEditor.element.querySelector<HTMLElement>(".cm-editor");
        return element ? (EditorView.findFromDOM(element) ?? undefined) : undefined;
    }
    return resourceView ? undefined : view;
};
const llmSource = (source = llmEditor()): LlmSource | undefined =>
    source
        ? {
              workspace: workspaceId(),
              label:
                  source === view
                      ? (boot.sourceFile ?? boot.file)
                      : (source.dom.closest<HTMLElement>(".cm-textfile[data-file]")?.dataset.file ??
                        fileEditor?.file ??
                        boot.sourceFile ??
                        boot.file),
              content: source.state.doc.toString(),
          }
        : undefined;

const llmRange = (source: EditorView, start = 1, end = source.state.doc.lines): LlmSelection => {
    const context = llmSource(source) as LlmSource;
    const selected =
        start === 1 && end === source.state.doc.lines ? context : llmLines(context, start, end);
    let expected = source.state.doc;
    const from = expected.line(start).from;
    let to = expected.line(end).to;
    const read = () => {
        // A stale range must never overwrite concurrent edits or another source.
        if (
            !source.dom.isConnected ||
            workspaceId() !== context.workspace ||
            llmSource(source)?.label !== context.label ||
            source.state.doc !== expected
        )
            throw new Error("The source changed. Select the section again before editing.");
        return expected.sliceString(from, to);
    };
    return {
        ...selected,
        scope: {
            label: selected.label,
            read,
            ...(source.state.facet(EditorState.readOnly)
                ? {}
                : {
                      write: (content: string) => {
                          read();
                          if (source.state.facet(EditorState.readOnly))
                              throw new Error("This section is read-only.");
                          source.dispatch({
                              changes: { from, to, insert: content },
                              annotations: isolateHistory.of("full"),
                          });
                          to = from + content.length;
                          expected = source.state.doc;
                      },
                  }),
        },
    };
};

bindToggle(llmToggle.id, "docs-edit:llm", false, (enabled) => {
    $("editor-llm").hidden = !enabled;
    document.body.classList.toggle("llm-enabled", enabled);
    if (enabled)
        mountLlm(llmToggle, {
            current: () => {
                const source = llmEditor();
                return source ? { ...llmRange(source), workspace: workspaceId() } : undefined;
            },
        });
    else {
        for (const pane of panes) if (pane !== activePane) dismissDisabledLlmDraft(pane);
        if (resourceView?.path === "/_llm") returnFromLlmPage();
    }
});
document.addEventListener("docs:llm-fold", (event) => {
    if (!llmToggle.checked) return;
    const {
        view: source,
        from,
        to,
        anchor,
    } = (event as CustomEvent<{ view: EditorView; from: number; to: number; anchor: HTMLElement }>)
        .detail;
    const context = llmSource(source);
    if (!context) return;
    document.dispatchEvent(
        new CustomEvent("docs:llm-context", {
            detail: {
                anchor,
                context: llmRange(
                    source,
                    source.state.doc.lineAt(from).number,
                    source.state.doc.lineAt(to).number,
                ),
            },
        }),
    );
});

syncPane();
mountDocumentVersions();
if (initialResource) showResource(initialResource);
if (workspacePage().hash) requestAnimationFrame(() => scrollToAnchor(workspacePage().hash));

// Initial tagging (set data-ln even when corr is off, so turning it ON later works immediately).
tagCorrespondence(boot.blockLines ?? []);
scheduleValidation();
