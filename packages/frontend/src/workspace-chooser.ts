import type { BrowserGitOptions } from "../../workspace/src/browser-git.js";

type Method = "new" | "folder" | "clone";
type WorkspaceChoice =
    | { method: "folder"; directory: FileSystemDirectoryHandle; git: BrowserGitOptions }
    | {
          method: "new" | "clone";
          name: string;
          directory?: FileSystemDirectoryHandle;
          git: BrowserGitOptions;
      }
    | { method: "saved"; id: string; git: BrowserGitOptions };

export type WorkspaceOpening = {
    signal: AbortSignal;
    chooseManifest: (paths: string[]) => Promise<string>;
    beginCommit: () => void;
};

type ChooserOptions = {
    local: boolean;
    readOnly: boolean;
    saved: { id: string; name: string; branch?: string }[];
    open: (choice: WorkspaceChoice, opening: WorkspaceOpening) => Promise<void>;
};

const chooserStyles = `
#workspace-chooser {
    --project-top: max(12px, 50dvh - 190px);
    box-sizing: border-box; width: min(480px, calc(100vw - 24px));
    margin: var(--project-top) auto 0; max-height: calc(100dvh - var(--project-top) - 12px);
}
#workspace-chooser h1 { margin-bottom: 14px; }
#workspace-chooser fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
#workspace-chooser [role=tabpanel] { display: grid; gap: 14px; }
#workspace-chooser .workspace-tabs { display: flex; border-bottom: 1px solid var(--c-line, #bcbcb6); margin-bottom: 18px; }
#workspace-chooser .workspace-tabs button { flex: 1; line-height: 1.3; border: 0; border-radius: 0; border-bottom: 2px solid transparent; background: transparent; padding: 8px 6px; }
#workspace-chooser .workspace-tabs [aria-selected=true] { color: var(--c-accent, #265997); border-bottom-color: currentColor; }
#workspace-chooser .workspace-tabs button:disabled { opacity: .55; }
#workspace-chooser p { margin: 0; }
#workspace-chooser .project-destination { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; }
#workspace-chooser .project-save-in { padding: 0 3px 3px; border: 1px solid var(--c-line, #bcbcb6); border-radius: 4px; }
#workspace-chooser .project-save-in legend { margin-left: 4px; padding: 0 4px; color: var(--c-fg-muted, #5d6065); font-size: 11px; line-height: 14px; }
#workspace-chooser .project-destination label { position: relative; display: grid; place-items: center; border-radius: 4px; min-height: 32px; text-align: center; color: var(--c-fg-muted, #5d6065); }
#workspace-chooser .project-destination input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
#workspace-chooser .project-destination label:has(:checked) { background: var(--c-raised, #e6e7ea); color: var(--c-fg, #222); font-weight: 600; }
#workspace-chooser .project-destination label:has(:focus-visible) { outline: 2px solid var(--c-accent, #265997); }
#workspace-chooser .project-destination label:has(:disabled) { opacity: .5; }
#workspace-chooser .project-destination :disabled { cursor: default; }
#workspace-chooser label, #workspace-chooser select { min-width: 0; max-width: 100%; }
#workspace-chooser :is(button, input, select):focus-visible { outline: 2px solid var(--c-accent, #265997); outline-offset: 2px; }
#workspace-chooser button:enabled { cursor: pointer; }
#workspace-chooser [role=status]:empty { display: none; }
@media (max-width: 380px) {
    #workspace-chooser { padding: 16px; }
    #workspace-chooser .project-destination label { font-size: 12px; white-space: nowrap; }
}
`;

export function showWorkspaceChooser(options: ChooserOptions, dialogStyle: string): void {
    const { readOnly, saved } = options;
    const picker = (
        window as Window & {
            showDirectoryPicker?: (options: {
                mode: "read" | "readwrite";
            }) => Promise<FileSystemDirectoryHandle & { keys(): AsyncIterableIterator<string> }>;
        }
    ).showDirectoryPicker;
    const canOpenFolder = !!picker || saved.length > 0;
    const dialog = document.createElement("dialog");
    dialog.id = "workspace-chooser";
    dialog.className = "workspace-dialog";
    dialog.setAttribute("aria-labelledby", "workspace-chooser-title");
    const methods: [Method, string][] = readOnly
        ? [["folder", "Folder"]]
        : [
              ["new", "New"],
              ["folder", "Folder"],
              ["clone", "Clone"],
          ];
    let method: Method = readOnly || canOpenFolder ? "folder" : "new";
    dialog.innerHTML = `<style>${dialogStyle}${chooserStyles}</style>
        <h1 id="workspace-chooser-title">Open project</h1>
        <form>
          <fieldset class="workspace-source">
            <div role="tablist" aria-label="Open project" class="workspace-tabs"${methods.length > 1 ? "" : " hidden"}>
              ${methods.map(([id, label]) => `<button type="button" role="tab" data-method="${id}" id="workspace-tab-${id}" aria-controls="workspace-method-panel">${label}</button>`).join("")}
            </div>
            <section role="tabpanel" id="workspace-method-panel">
              <label class="titled-field" data-methods="clone"><span class="field-title">Repository URL</span><input name="url" type="url" required placeholder="https://github.com/owner/repository.git"></label>
              <fieldset class="project-save-in" data-methods="new clone">
                <legend>Save in</legend>
                <div class="project-destination">
                  <label><input type="radio" name="destination" value="device" ${picker ? "checked" : "disabled"}>This device</label>
                  <label><input type="radio" name="destination" value="browser" ${picker ? "" : "checked"}>Browser storage</label>
                </div>
              </fieldset>
              <label class="titled-field" data-methods="${saved.length ? "folder" : ""}"><span class="field-title" id="workspace-saved-label">Open from</span><select name="saved" aria-labelledby="workspace-saved-label"></select></label>
            </section>
          </fieldset>
          <label class="workspace-documents titled-field" hidden><span class="field-title" id="workspace-document-label">Choose a document</span><select name="document" aria-labelledby="workspace-document-label"></select></label>
          <p role="status" aria-live="polite"></p>
          <div class="workspace-actions">
            <button type="button" name="cancel">Cancel</button>
            <button type="submit"></button>
          </div>
        </form>`;
    const form = dialog.querySelector("form") as HTMLFormElement;
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const source = form.querySelector(".workspace-source") as HTMLFieldSetElement;
    const documents = form.querySelector(".workspace-documents") as HTMLLabelElement;
    const documentSelect = form.elements.namedItem("document") as HTMLSelectElement;
    const submit = form.querySelector("button[type=submit]") as HTMLButtonElement;
    const status = form.querySelector("[role=status]") as HTMLElement;
    const tabs = [...form.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    const panel = form.querySelector("[role=tabpanel]") as HTMLElement;
    const destination = form.elements.namedItem("destination") as RadioNodeList;
    const savedSelect = form.elements.namedItem("saved") as HTMLSelectElement;
    for (const row of saved)
        savedSelect.add(new Option(`${row.name}${row.branch ? ` / ${row.branch}` : ""}`, row.id));
    if (picker) savedSelect.add(new Option("Folder on this device", "", true, true));
    const update = () => {
        for (const tab of tabs) {
            const active = tab.dataset.method === method;
            tab.setAttribute("aria-selected", String(active));
            tab.tabIndex = active ? 0 : -1;
            if (active) panel.setAttribute("aria-labelledby", tab.id);
        }
        const stored = method === "folder" && !!savedSelect.value;
        for (const group of source.querySelectorAll<HTMLElement>("[data-methods]"))
            group.hidden = !group.dataset.methods?.split(" ").includes(method);
        input("url").disabled = method !== "clone";
        const actions: Record<Method, string> = {
            folder: stored ? "Open project" : "Choose folder",
            new: destination.value === "device" ? "Create in folder" : "Create project",
            clone: destination.value === "device" ? "Clone into folder" : "Clone repository",
        };
        submit.textContent = actions[method];
        submit.disabled = !options.local || (method === "folder" && !canOpenFolder);
        status.textContent = !options.local
            ? "Local projects are unavailable in this client."
            : method === "folder" && !canOpenFolder
              ? "This browser does not support opening device folders."
              : "";
        delete status.dataset.error;
    };
    tabs.forEach((tab, index) => {
        tab.onclick = () => {
            method = tab.dataset.method as Method;
            update();
        };
        tab.onkeydown = (event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next =
                tabs[
                    event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                            tabs.length
                ];
            next?.click();
            next?.focus();
        };
    });
    savedSelect.onchange = update;
    for (const radio of source.querySelectorAll<HTMLInputElement>('input[name="destination"]'))
        radio.onchange = update;
    const controller = new AbortController();
    const cancel = form.elements.namedItem("cancel") as HTMLButtonElement;
    const beginCommit = () => {
        controller.signal.throwIfAborted();
        cancel.disabled = true;
        status.textContent = "Opening document…";
    };
    let confirmDocument: ((path: string) => void) | undefined;
    const chooseManifest = async (paths: string[]): Promise<string> => {
        controller.signal.throwIfAborted();
        documentSelect.replaceChildren(...paths.map((path) => new Option(path, path)));
        source.hidden = true;
        documents.hidden = false;
        submit.textContent = "Open document";
        submit.disabled = false;
        status.textContent = "";
        documentSelect.focus();
        return new Promise<string>((resolve, reject) => {
            const abort = () => reject(controller.signal.reason);
            controller.signal.addEventListener("abort", abort, { once: true });
            confirmDocument = (path) => {
                controller.signal.removeEventListener("abort", abort);
                resolve(path);
            };
        });
    };
    const readChoice = async (): Promise<WorkspaceChoice> => {
        const action = method;
        const author = localStorage.getItem("dooc.git.author");
        const email = localStorage.getItem("dooc.git.email");
        const git: BrowserGitOptions = author && email ? { author: { name: author, email } } : {};
        if (action === "clone") {
            const url = new URL(input("url").value);
            if (url.protocol !== "https:" || url.username || url.password)
                throw new Error("Use an HTTPS repository URL without credentials.");
            git.url = url.href;
        }
        if (action === "folder" && savedSelect.value)
            return { method: "saved", id: savedSelect.value, git };
        if (action === "folder" || destination.value === "device") {
            if (!picker) throw new Error("This browser does not support opening device folders.");
            const directory = await picker.call(window, { mode: readOnly ? "read" : "readwrite" });
            if (action === "folder") return { method: action, directory, git };
            if (!(await directory.keys().next()).done)
                throw new Error("Choose an empty folder for the project files.");
            return { method: action, name: directory.name, directory, git };
        }
        const base = git.url
            ? new URL(git.url).pathname
                  .split("/")
                  .filter(Boolean)
                  .at(-1)
                  ?.replace(/\.git$/, "") || "Repository"
            : "My documents";
        let name = base;
        for (let n = 2; saved.some((project) => project.name === name); n++) name = `${base} ${n}`;
        return { method: action, name, git };
    };
    cancel.onclick = () => {
        controller.abort();
        dialog.close();
    };
    dialog.oncancel = (event) => {
        if (cancel.disabled) event.preventDefault();
        else controller.abort();
    };
    dialog.onclose = () => {
        controller.abort();
        dialog.remove();
    };
    form.onsubmit = async (event) => {
        event.preventDefault();
        if (confirmDocument) {
            confirmDocument(documentSelect.value);
            confirmDocument = undefined;
            documentSelect.disabled = submit.disabled = true;
            status.textContent = "Opening document…";
            return;
        }
        if (source.disabled) return;
        // Start the native picker on the submit gesture, before disabling the form or awaiting.
        const choice = readChoice();
        source.disabled = submit.disabled = true;
        status.textContent = method === "clone" ? "Cloning repository…" : "Opening project…";
        delete status.dataset.error;
        try {
            const selected = await choice;
            controller.signal.throwIfAborted();
            await options.open(selected, {
                signal: controller.signal,
                chooseManifest,
                beginCommit,
            });
            if (dialog.open) dialog.close();
        } catch (error) {
            if (!dialog.open) return;
            source.hidden =
                source.disabled =
                submit.disabled =
                documentSelect.disabled =
                cancel.disabled =
                    false;
            documents.hidden = true;
            update();
            if (!(error instanceof DOMException && error.name === "AbortError")) {
                status.textContent = error instanceof Error ? error.message : String(error);
                status.dataset.error = "true";
            }
            submit.focus();
        }
    };
    update();
    document.body.append(dialog);
    dialog.showModal();
}
