import { autocompletion } from "@codemirror/autocomplete";
import { indentWithTab, isolateHistory } from "@codemirror/commands";
import { EditorState, type Extension, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { isManifestFile } from "../../engine/src/core/content-metadata.js";
import {
    isBinaryAsset,
    type PreviewSettings,
    sourceLanguage,
} from "../../engine/src/core/previewers.js";
import { isRemoteTextfile, textfileName } from "../../engine/src/core/textfile.js";
import {
    workspaceConnection,
    workspaceFetch,
    workspaceId,
} from "../../workspace/src/connection.js";
import { editorCodeHighlight } from "./edit-code-highlight.js";
import { chooseConflict } from "./edit-conflict.js";
import {
    fileOriginState,
    previewSettingsState,
    setFileOrigin,
    setPreviewSettings,
} from "./edit-file-preview.js";
import { createFoldButton } from "./edit-fold.js";
import { gitBaseState, gitDiffState, setGitBase } from "./edit-git-diff.js";
import { jsonEditor } from "./edit-json.js";
import { hasSchemaBuilderDraft, prepareSchemaBuilder } from "./edit-schema-builder.js";
import { editorSetup } from "./edit-setup.js";
import { hasSubformatFormDraft, recordInputDrafts, subformatForm } from "./edit-subformat-form.js";
import { type FilePreview, fileReferences } from "./file-references.js";
import { gitIcon } from "./git-controls.js";
import { t } from "./i18n.js";
import { manifestAccentPicker, manifestPathCompletion } from "./manifest-editor.js";
import { readSubformatDraft, subformatDraftKey, writeSubformatDraft } from "./subformat-drafts.js";

export const textfileLines = (
    body: string,
    settings?: PreviewSettings,
    origin?: string,
): { line: number; file: string }[] =>
    fileReferences(body, settings, origin)
        .filter(
            (ref) => (ref.kind === "textfile" && !isBinaryAsset(ref.file)) || ref.kind === "term",
        )
        .map(({ line, file }) => ({ line, file }));

const reloadIcon =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 8a6 6 0 1 0 0 4M16 3v5h-5"/></svg>';

interface FileDraft {
    base?: string | null;
    state?: EditorState;
    operation?: "read" | "save" | "validate" | "conflict";
    timer?: ReturnType<typeof setTimeout>;
    cacheKey?: string;
    changedExternally?: boolean;
    open: boolean;
    error: string;
    errorAction?: "read" | "save";
    invalid?: boolean;
    validation: "pending" | "checking" | "valid" | "error";
    validationMessage: string;
    listeners: Set<() => void>;
}

export const fileValidationState = (
    validation: FileDraft["validation"],
    preview?: FilePreview,
): FileDraft["validation"] =>
    validation === "error" || preview?.state === "error"
        ? "error"
        : validation === "checking" || preview?.state === "loading"
          ? "checking"
          : preview?.state === "pending"
            ? "pending"
            : validation;

/** File drafts outlive widgets, folds and article switches; duplicate references share edits. */
export const createTextfileEditors = (
    theme: Extension,
    onRefresh: (file: string) => void,
    onDirty: () => void,
    workspace = workspaceId(),
    autosave: () => boolean = () => true,
    onSaved?: (file: string, content: string) => void,
) => {
    const readOnly = !!workspaceConnection(workspace)?.readOnly;
    const drafts = new Map<string, FileDraft>();
    const draftFor = (file: string): FileDraft => {
        let draft = drafts.get(file);
        if (!draft) {
            draft = {
                open: false,
                error: "",
                validation: "pending",
                validationMessage: "",
                listeners: new Set(),
            };
            drafts.set(file, draft);
        }
        return draft;
    };
    let previews: Record<string, FilePreview> = {};
    const cleanup = new WeakMap<HTMLElement, () => void>();
    const dirty = (draft: FileDraft): boolean =>
        !!draft.state &&
        (draft.state.sliceDoc() !== (draft.base ?? "") ||
            hasSchemaBuilderDraft(draft.state) ||
            hasSubformatFormDraft(draft.state));
    const notify = (draft: FileDraft): void => {
        if (draft.cacheKey && draft.state && draft.base !== undefined) {
            writeSubformatDraft(
                draft.cacheKey,
                dirty(draft)
                    ? {
                          base: JSON.stringify(draft.base),
                          content: draft.state.sliceDoc(),
                          inputs: JSON.stringify(recordInputDrafts(draft.state)),
                      }
                    : undefined,
            );
        }
        for (const listener of draft.listeners) listener();
        onDirty();
    };
    const scheduleSave = (file: string, draft: FileDraft): void => {
        clearTimeout(draft.timer);
        draft.timer = undefined;
        if (
            readOnly ||
            !autosave() ||
            isRemoteTextfile(file) ||
            !dirty(draft) ||
            draft.error ||
            hasSchemaBuilderDraft(draft.state) ||
            hasSubformatFormDraft(draft.state)
        )
            return;
        draft.timer = setTimeout(() => {
            draft.timer = undefined;
            if (autosave()) void save(file, draft, true);
        }, 600);
    };
    const finish = (file: string, draft: FileDraft): void => {
        draft.operation = undefined;
        notify(draft);
        if (draft.changedExternally && !draft.error) {
            draft.changedExternally = false;
            void syncExternal(file, draft);
        } else scheduleSave(file, draft);
    };
    const request = async (file: string, input: object) => {
        const response = await workspaceFetch(
            "/api/textfile",
            {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ file, ...input }),
            },
            workspace,
        );
        const result = (await response.json()) as {
            content: string | null;
            gitBase?: string | null;
            error?: string;
            language?: string;
            schema?: import("vscode-json-languageservice").JSONSchema;
            schemaDocument?: boolean;
            schemaContext?: import("../../engine/src/core/schema-refs.js").SchemaContext;
            findings?: { message: string; range: [number, number]; ruleId: string }[];
        };
        if (!response.ok)
            throw Object.assign(new Error(t(result.error ?? "Save failed")), {
                status: response.status,
            });
        return result;
    };
    const save = async (file: string, draft: FileDraft, automatic = false): Promise<void> => {
        if (readOnly || isRemoteTextfile(file) || draft.operation || !draft.state || !dirty(draft))
            return;
        clearTimeout(draft.timer);
        if (hasSubformatFormDraft(draft.state) || !prepareSchemaBuilder(draft.state)) {
            draft.invalid = true;
            draft.error = t("Check the parameter value.");
            draft.errorAction = "save";
            notify(draft);
            return;
        }
        let content = draft.state.sliceDoc();
        draft.operation = "save";
        draft.error = "";
        draft.errorAction = "save";
        let useExternal = false;
        notify(draft);
        try {
            try {
                draft.base = (
                    await request(file, { action: "save", content, base: draft.base })
                ).content;
            } catch (error) {
                if ((error as { status?: number }).status !== 409) throw error;
                const external = (await request(file, { action: "read" })).content;
                const compared = draft.state.doc;
                if (external === draft.state.sliceDoc()) {
                    draft.base = external;
                    return;
                }
                if (automatic) {
                    draft.error = t("Changed externally. Save to review the differences.");
                    return;
                }
                draft.operation = "conflict";
                notify(draft);
                const choice = await chooseConflict(file, draft.state.sliceDoc(), external);
                if (!choice || draft.state.doc !== compared) {
                    draft.error = t(
                        "Conflict unresolved. Auto-save is paused; your edits are kept.",
                    );
                    return;
                }
                if (choice === "external") {
                    useExternal = true;
                    return;
                }
                content = draft.state.sliceDoc();
                draft.base = (
                    await request(file, { action: "save", content, base: external })
                ).content;
            }
            if (draft.state.sliceDoc() === content && draft.base !== null && draft.base !== content)
                draft.state = draft.state.update({
                    changes: { from: 0, to: draft.state.doc.length, insert: draft.base },
                    annotations: isolateHistory.of("full"),
                }).state;
            if (draft.base !== null) onSaved?.(file, draft.base);
            onRefresh(file);
        } catch (error) {
            draft.error = String(error);
            draft.invalid = (error as { status?: number }).status === 400;
        } finally {
            if (useExternal) {
                draft.operation = undefined;
                draft.changedExternally = false;
                await load(file, draft);
            } else finish(file, draft);
        }
    };
    const validate = async (file: string, draft: FileDraft): Promise<void> => {
        if (readOnly || isRemoteTextfile(file) || draft.operation || !draft.state) return;
        if (!prepareSchemaBuilder(draft.state)) return;
        const doc = draft.state.doc;
        draft.operation = "validate";
        draft.validation = "checking";
        draft.validationMessage = "";
        notify(draft);
        try {
            const result = await request(file, {
                action: "validate",
                content: draft.state.sliceDoc(),
            });
            if (draft.state.doc !== doc) {
                draft.validation = "pending";
                draft.validationMessage = t(
                    "Edits made while validating were kept. Validate again when ready.",
                );
                return;
            }
            if (result.content != null && result.content !== draft.state.sliceDoc())
                draft.state = draft.state.update({
                    changes: { from: 0, to: doc.length, insert: result.content },
                    annotations: isolateHistory.of("full"),
                    userEvent: "input.format",
                }).state;
            draft.validation = result.findings?.length ? "error" : "valid";
            draft.validationMessage = (result.findings ?? [])
                .map((finding) => finding.message)
                .join("\n");
            onRefresh(file);
        } catch (error) {
            draft.validation = "error";
            draft.validationMessage = String(error);
        } finally {
            finish(file, draft);
        }
    };
    const load = async (file: string, draft: FileDraft): Promise<void> => {
        if (draft.operation) return;
        const previousDoc = draft.state?.doc;
        draft.operation = "read";
        draft.error = "";
        draft.errorAction = "read";
        notify(draft);
        try {
            const { content, gitBase, language, schema, schemaDocument, schemaContext } =
                await request(file, {
                    action: "read",
                });
            if (draft.state?.doc !== previousDoc) {
                // The queued save compares against the old base and resolves any disk conflict.
                return;
            }
            if (draft.state && content === draft.base) {
                if (draft.state.field(gitBaseState) !== (gitBase ?? null))
                    draft.state = draft.state.update({
                        effects: setGitBase.of(gitBase ?? null),
                    }).state;
                return;
            }
            draft.base = content;
            draft.validation = "pending";
            draft.validationMessage = "";
            if (draft.state) {
                draft.state = draft.state.update({
                    changes: { from: 0, to: draft.state.doc.length, insert: content ?? "" },
                    effects: setGitBase.of(gitBase ?? null),
                    annotations: isolateHistory.of("full"),
                }).state;
                onRefresh(file);
                return;
            }
            const filename = textfileName(file);
            const codeLanguage =
                language ?? sourceLanguage((filename.split(".").at(-1) || filename).toLowerCase());
            if (schema && !schemaDocument && !readOnly)
                draft.cacheKey = subformatDraftKey(workspace, `file:${file}`);
            const cached = draft.cacheKey ? readSubformatDraft(draft.cacheKey) : undefined;
            if (cached && cached.base !== undefined) {
                draft.base = JSON.parse(cached.base);
                if (draft.base !== content && cached.content !== content) {
                    draft.error = t("Changed externally. Save to review the differences.");
                    draft.errorAction = "save";
                } else if (cached.content === content) draft.base = content;
            }
            draft.state = EditorState.create({
                doc: cached?.content ?? content ?? "",
                extensions: [
                    EditorState.readOnly.of(readOnly || isRemoteTextfile(file)),
                    EditorView.editable.of(!readOnly && !isRemoteTextfile(file)),
                    keymap.of([
                        {
                            key: "Mod-s",
                            preventDefault: true,
                            run: () => {
                                void save(file, draft);
                                return true;
                            },
                        },
                        {
                            key: "Shift-Alt-f",
                            preventDefault: true,
                            run: () => {
                                void validate(file, draft);
                                return true;
                            },
                        },
                        indentWithTab,
                    ]),
                    editorSetup,
                    gitBaseState.init(() => gitBase ?? null),
                    gitDiffState,
                    theme,
                    editorCodeHighlight(codeLanguage, workspace),
                    isManifestFile(filename)
                        ? [
                              manifestAccentPicker(),
                              autocompletion({
                                  override: [
                                      (context) => manifestPathCompletion(context, workspace),
                                  ],
                              }),
                          ]
                        : [],
                    codeLanguage === "json"
                        ? jsonEditor(schema, schemaDocument, file, schemaContext, workspace)
                        : [],
                    schema &&
                    !schemaDocument &&
                    (codeLanguage === "json" || codeLanguage === "yaml" || codeLanguage === "toml")
                        ? subformatForm(
                              schema,
                              codeLanguage,
                              schemaContext,
                              cached?.inputs ? JSON.parse(cached.inputs) : [],
                          )
                        : [],
                    EditorState.lineSeparator.of(content?.includes("\r\n") ? "\r\n" : "\n"),
                    EditorView.contentAttributes.of({
                        spellcheck: "false",
                    }),
                    EditorView.updateListener.of((update) => {
                        if (update.state === update.startState) return;
                        draft.state = update.state;
                        if (
                            draft.invalid &&
                            hasSubformatFormDraft(update.startState) &&
                            !hasSubformatFormDraft(update.state)
                        ) {
                            draft.invalid = false;
                            draft.error = "";
                        }
                        if (!update.docChanged) {
                            if (
                                hasSchemaBuilderDraft(update.state) ||
                                hasSchemaBuilderDraft(update.startState)
                            ) {
                                draft.error = "";
                                notify(draft);
                                scheduleSave(file, draft);
                            }
                            if (
                                hasSubformatFormDraft(update.state) ||
                                hasSubformatFormDraft(update.startState)
                            )
                                notify(draft);
                            return;
                        }
                        if (draft.invalid) {
                            draft.error = "";
                            draft.invalid = false;
                        }
                        draft.validation = "pending";
                        draft.validationMessage = "";
                        notify(draft);
                        onRefresh(file);
                        scheduleSave(file, draft);
                    }),
                ],
            });
            onRefresh(file);
        } catch (error) {
            draft.error = String(error);
        } finally {
            finish(file, draft);
        }
    };
    let gitRevision = 0;
    const refreshGitBases = async () => {
        const revision = ++gitRevision;
        await Promise.all(
            Array.from(drafts, async ([file, draft]) => {
                if (!draft.state || isRemoteTextfile(file)) return;
                // HEAD can advance while this editor has new edits or a save in progress.
                const result = await request(file, { action: "read" }).catch(() => undefined);
                if (!result || revision !== gitRevision || !draft.state) return;
                const gitBase = result.gitBase ?? null;
                if (draft.state.field(gitBaseState) === gitBase) return;
                draft.state = draft.state.update({ effects: setGitBase.of(gitBase) }).state;
                for (const listener of draft.listeners) listener();
            }),
        );
    };
    const syncExternal = async (file: string, draft: FileDraft): Promise<void> => {
        if (draft.operation) {
            draft.changedExternally = true;
            return;
        }
        if (draft.error) return;
        if (dirty(draft)) {
            if (autosave()) await save(file, draft, true);
        } else await load(file, draft);
    };

    class FileWidget extends WidgetType {
        constructor(
            readonly file: string,
            readonly controls: boolean,
            readonly line?: number,
        ) {
            super();
        }
        override eq(other: FileWidget): boolean {
            return this.file === other.file && this.controls === other.controls;
        }
        toDOM(outer?: Pick<EditorView, "requestMeasure">): HTMLElement {
            const remote = isRemoteTextfile(this.file);
            const current = draftFor(this.file);
            const box = document.createElement(this.controls ? "span" : "div");
            box.className = this.controls ? "cm-textfile-controls" : "cm-textfile";
            box.dataset.file = this.file;
            const subscribe = (refresh: () => void, dispose?: () => void): HTMLElement => {
                current.listeners.add(refresh);
                document.addEventListener("docs:ui-language", refresh);
                cleanup.set(box, () => {
                    current.listeners.delete(refresh);
                    document.removeEventListener("docs:ui-language", refresh);
                    dispose?.();
                });
                refresh();
                return box;
            };
            if (this.controls) {
                box.setAttribute("role", "group");
                const expand = createFoldButton(!current.open);
                const saveStatus = document.createElement("span");
                saveStatus.className = "cm-textfile-save-status";
                saveStatus.setAttribute("role", "status");
                const errorIcon = gitIcon("Validation errors");
                errorIcon.removeAttribute("aria-hidden");
                errorIcon.setAttribute("role", "img");
                saveStatus.append(errorIcon);
                const retry = document.createElement("button");
                retry.type = "button";
                retry.className = "pbtn cm-textfile-retry";
                retry.innerHTML = reloadIcon;
                box.append(expand, saveStatus, retry);
                if (remote) {
                    const reload = document.createElement("button");
                    reload.type = "button";
                    reload.className = "pbtn";
                    reload.title = reload.ariaLabel = t("Reload file");
                    reload.dataset.i18nTitle = reload.dataset.i18nAriaLabel = "Reload file";
                    reload.innerHTML = reloadIcon;
                    reload.onclick = () => void load(this.file, current);
                    box.append(reload);
                }
                expand.addEventListener("click", () => {
                    current.open = !current.open;
                    notify(current);
                    if (current.open && !current.state) void load(this.file, current);
                });
                retry.addEventListener("click", () => {
                    current.error = "";
                    current.changedExternally = false;
                    if (dirty(current)) void save(this.file, current);
                    else void load(this.file, current);
                });
                return subscribe(() => {
                    box.setAttribute(
                        "aria-label",
                        `${t(remote ? "View remote text file" : "Edit text file")}: ${this.file}`,
                    );
                    expand.setAttribute("aria-expanded", String(current.open));
                    const foldLabel = current.open ? "Collapse section" : "Expand section";
                    expand.dataset.i18nTitle = expand.dataset.i18nAriaLabel = foldLabel;
                    expand.title = t(foldLabel);
                    expand.setAttribute("aria-label", expand.title);
                    const errorLabel = t(
                        current.errorAction === "save" ? "Auto-save paused" : "Reload failed",
                    );
                    saveStatus.hidden = !current.error;
                    saveStatus.title = current.error ? `${errorLabel}\n${current.error}` : "";
                    errorIcon.setAttribute("aria-label", errorLabel);
                    retry.title = retry.ariaLabel = t("Retry");
                    // Rejected content would fail again until edited; remote files have Reload.
                    retry.hidden =
                        !current.error ||
                        remote ||
                        (!!current.invalid && current.errorAction === "save");
                    retry.disabled = !!current.operation;
                });
            }
            const host = document.createElement("div");
            host.className = "cm-textfile-editor";
            const status = document.createElement("div");
            status.className = "cm-textfile-status";
            status.setAttribute("role", "status");
            box.append(host, status);
            let inner: EditorView | undefined;
            let reveal = this.line;
            return subscribe(
                () => {
                    box.hidden = !current.open;
                    const preview = previews[this.file];
                    const validation = fileValidationState(current.validation, preview);
                    status.textContent =
                        current.error ||
                        current.validationMessage ||
                        (preview?.state === "error" && preview.message) ||
                        t(
                            current.operation === "read" && !current.state
                                ? "Working…"
                                : current.base === null
                                  ? remote
                                      ? "File not found"
                                      : "File not found — editing will create it automatically."
                                  : "",
                        );
                    status.hidden = !status.textContent;
                    status.classList.toggle("error", !!current.error || validation === "error");
                    if (current.open && current.state) {
                        if (!inner) inner = new EditorView({ state: current.state, parent: host });
                        else if (inner.state !== current.state) inner.setState(current.state);
                        inner.contentDOM.ariaLabel = `${t(remote ? "View remote text file" : "Edit text file")}: ${this.file}`;
                        if (reveal !== undefined) {
                            const line = Math.max(1, Math.min(inner.state.doc.lines, reveal));
                            reveal = undefined;
                            inner.dispatch({
                                selection: { anchor: inner.state.doc.line(line).from },
                                scrollIntoView: true,
                            });
                            inner.focus();
                        }
                    }
                    outer?.requestMeasure();
                },
                () => inner?.destroy(),
            );
        }
        override destroy(dom: HTMLElement): void {
            cleanup.get(dom)?.();
        }
        override ignoreEvent(): boolean {
            return true;
        }
    }
    const decorations = (state: EditorState): DecorationSet =>
        Decoration.set(
            textfileLines(
                state.doc.toString(),
                state.field(previewSettingsState, false),
                state.field(fileOriginState, false),
            ).flatMap(({ line, file }) => {
                const position = state.doc.line(line).to;
                const controls = Decoration.widget({
                    widget: new FileWidget(file, true),
                    side: 2,
                }).range(position);
                return [
                    controls,
                    Decoration.widget({
                        widget: new FileWidget(file, false),
                        block: true,
                        side: 3,
                    }).range(position),
                ];
            }),
        );
    return {
        mount: (
            file: string,
            parent: HTMLElement,
            outer?: Pick<EditorView, "requestMeasure">,
            line?: number,
        ): (() => void) => {
            const controls = new FileWidget(file, true);
            const buttons = controls.toDOM(outer);
            const draft = drafts.get(file) as FileDraft;
            draft.open = true;
            buttons.querySelector<HTMLElement>(".cm-inline-fold")?.setAttribute("hidden", "");
            const editor = new FileWidget(file, false, line);
            const content = editor.toDOM(outer);
            parent.append(buttons, content);
            notify(draft);
            if (!draft.state) void load(file, draft);
            return () => {
                controls.destroy(buttons);
                editor.destroy(content);
            };
        },
        content: (file: string): string | undefined => drafts.get(file)?.state?.sliceDoc(),
        openFileBase: (file: string): string | undefined => {
            const draft = drafts.get(file);
            return draft?.open && draft.listeners.size ? (draft.base ?? undefined) : undefined;
        },
        snapshot: (file: string) => {
            const draft = draftFor(file);
            return { content: draft.state?.sliceDoc(), dirty: dirty(draft), error: draft.error };
        },
        subscribe: (file: string, listener: () => void): (() => void) => {
            const draft = draftFor(file);
            draft.listeners.add(listener);
            listener();
            if (!draft.state && !draft.operation) void load(file, draft);
            return () => draft.listeners.delete(listener);
        },
        update: (file: string, content: string): void => {
            const draft = draftFor(file);
            if (
                readOnly ||
                isRemoteTextfile(file) ||
                !draft.state ||
                draft.state.sliceDoc() === content
            )
                return;
            draft.state = draft.state.update({
                changes: { from: 0, to: draft.state.doc.length, insert: content },
                annotations: isolateHistory.of("full"),
                userEvent: "input",
            }).state;
            if (draft.invalid) {
                draft.error = "";
                draft.invalid = false;
            }
            draft.validation = "pending";
            draft.validationMessage = "";
            notify(draft);
            onRefresh(file);
            scheduleSave(file, draft);
        },
        save: async (file: string): Promise<void> => save(file, draftFor(file)),
        hasUnsavedChanges: () =>
            [...drafts.values()].some(
                (draft) =>
                    dirty(draft) ||
                    hasSubformatFormDraft(draft.state) ||
                    draft.operation === "save" ||
                    draft.operation === "conflict",
            ),
        setPreviews: (next: Record<string, FilePreview>): void => {
            previews = next;
            for (const draft of drafts.values()) for (const listener of draft.listeners) listener();
        },
        flush: async (reviewConflicts = false): Promise<void> => {
            for (const [file, draft] of drafts) {
                if (isRemoteTextfile(file)) continue;
                let review = reviewConflicts;
                while (draft.operation || (dirty(draft) && (!draft.error || review))) {
                    if (draft.operation)
                        await new Promise<void>((resolve) => {
                            const done = () => {
                                if (draft.operation) return;
                                draft.listeners.delete(done);
                                resolve();
                            };
                            draft.listeners.add(done);
                        });
                    if (!draft.error || (review && draft.errorAction === "save"))
                        await save(file, draft, !reviewConflicts);
                    review = false;
                }
            }
        },
        previewFiles: (): Record<string, string> =>
            Object.fromEntries(
                [...drafts].flatMap(([file, draft]) =>
                    draft.state && dirty(draft) && !isRemoteTextfile(file)
                        ? [[file, draft.state.sliceDoc()]]
                        : [],
                ),
            ),
        refreshGitBases,
        openLocalFiles: () =>
            [...drafts].flatMap(([file, draft]) =>
                draft.state && !isRemoteTextfile(file) && !dirty(draft) ? [file] : [],
            ),
        reloadChanged: async (files: string[]): Promise<void> => {
            if (files.includes(".git/HEAD")) await refreshGitBases();
            for (const [file, draft] of drafts) {
                if (draft.state && files.includes(file)) await syncExternal(file, draft);
            }
        },
        extension: StateField.define<DecorationSet>({
            create: decorations,
            update: (value, transaction) =>
                transaction.docChanged ||
                transaction.effects.some(
                    (effect) => effect.is(setPreviewSettings) || effect.is(setFileOrigin),
                )
                    ? decorations(transaction.state)
                    : value,
            provide: (field) => EditorView.decorations.from(field),
        }),
    };
};
