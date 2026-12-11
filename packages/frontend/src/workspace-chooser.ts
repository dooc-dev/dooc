import type { BrowserGitOptions } from "../../workspace/src/browser-git.js";

type LocalMethod = "folder" | "clone" | "new" | "saved";
type Method = LocalMethod | "server";
type WorkspaceChoice =
    | { method: "folder"; directory: FileSystemDirectoryHandle; git: BrowserGitOptions }
    | {
          method: "new" | "clone";
          name: string;
          directory?: FileSystemDirectoryHandle;
          git: BrowserGitOptions;
      }
    | { method: "saved"; id: string; git: BrowserGitOptions }
    | { method: "server"; address: string };

export type WorkspaceOpening = {
    signal: AbortSignal;
    chooseManifest: (paths: string[]) => Promise<string>;
    beginCommit: () => void;
};

type ChooserOptions = {
    local: boolean;
    readOnly: boolean;
    server: string;
    saved: { id: string; name: string; branch?: string }[];
    open: (choice: WorkspaceChoice, opening: WorkspaceOpening) => Promise<void>;
};

const actions: Record<Method, string> = {
    folder: "Choose folder",
    clone: "Clone repository",
    new: "Create workspace",
    saved: "Open workspace",
    server: "Connect",
};

const chooserStyles = `
#workspace-chooser { box-sizing: border-box; width: min(480px, calc(100vw - 24px)); }
#workspace-chooser h1 { margin-bottom: 14px; }
#workspace-chooser fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
#workspace-chooser [role=tabpanel] { display: grid; gap: 14px; }
#workspace-chooser .workspace-tabs { display: flex; border-bottom: 1px solid var(--c-line, #bcbcb6); margin-bottom: 18px; }
#workspace-chooser .workspace-tabs button { flex: 1; line-height: 1.3; border: 0; border-radius: 0; border-bottom: 2px solid transparent; background: transparent; padding: 8px 6px; }
#workspace-chooser .workspace-tabs [aria-selected=true] { color: var(--c-accent, #265997); border-bottom-color: currentColor; }
#workspace-chooser .workspace-tabs button:disabled { opacity: .55; }
#workspace-chooser p { margin: 0; }
#workspace-chooser .workspace-hint { color: var(--c-fg-muted, #5d6065); font-size: .92em; }
#workspace-chooser label, #workspace-chooser select { min-width: 0; max-width: 100%; }
#workspace-chooser :is(button, input, select, summary):focus-visible { outline: 2px solid var(--c-accent, #265997); outline-offset: 2px; }
#workspace-chooser button:enabled { cursor: pointer; }
#workspace-chooser [role=status]:empty { display: none; }
`;

function gitSettings(data: FormData): BrowserGitOptions {
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const url = field("url") || field("origin");
    const corsProxy = field("proxy");
    for (const value of [url, corsProxy].filter(Boolean)) {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password)
            throw new Error(
                "Git and proxy addresses must use HTTPS without credentials in the URL",
            );
    }
    const name = field("author");
    const email = field("email");
    if (!!name !== !!email) throw new Error("Enter both Git author name and email");
    return {
        ...(url && { url }),
        ...(corsProxy && { corsProxy }),
        ...(name && { author: { name, email } }),
        username: field("username"),
        token: String(data.get("token") ?? ""),
    };
}

export function showWorkspaceChooser(options: ChooserOptions, dialogStyle: string): void {
    const { readOnly, saved } = options;
    const picker = (
        window as Window & {
            showDirectoryPicker?: (options: {
                mode: "read" | "readwrite";
            }) => Promise<FileSystemDirectoryHandle & { keys(): AsyncIterableIterator<string> }>;
        }
    ).showDirectoryPicker;
    const local = options.local && (!!picker || !readOnly || saved.length > 0);
    const dialog = document.createElement("dialog");
    dialog.id = "workspace-chooser";
    dialog.className = "workspace-dialog";
    dialog.setAttribute("aria-labelledby", "workspace-chooser-title");
    const methods: [Method, string][] = [];
    if (local) {
        if (picker) methods.push(["folder", "Folder"]);
        if (!readOnly) methods.push(["clone", "Clone repository"], ["new", "New workspace"]);
        if (saved.length) methods.push(["saved", "Saved"]);
    }
    methods.push(["server", "Server"]);
    let method: Method = !local ? "server" : picker ? "folder" : saved.length ? "saved" : "new";
    dialog.innerHTML = `<style>${dialogStyle}${chooserStyles}</style>
        <h1 id="workspace-chooser-title">Open a workspace</h1>
        <form>
          <fieldset class="workspace-source">
            <div role="tablist" aria-label="Open a workspace" class="workspace-tabs"${methods.length > 1 ? "" : " hidden"}>
              ${methods.map(([id, label]) => `<button type="button" role="tab" data-method="${id}" id="workspace-tab-${id}" aria-controls="workspace-method-panel">${label}</button>`).join("")}
            </div>
            <section role="tabpanel" id="workspace-method-panel">
              <label data-methods="clone">Repository URL<input name="url" type="url" required placeholder="https://github.com/owner/repository.git"></label>
              <label data-methods="new clone"><span id="workspace-destination-label">Save in</span><select name="destination" aria-labelledby="workspace-destination-label">
                ${picker ? '<option value="device">Folder on this device</option>' : ""}
                <option value="browser">Browser storage</option>
              </select></label>
              <label data-methods="new" data-destination="browser">Workspace name<input name="name" value="My documents" maxlength="80"></label>
              <label data-methods="clone" data-destination="browser">Workspace name (optional)<input name="cloneName" maxlength="80" placeholder="Repository name"></label>
              <label data-methods="saved"><span id="workspace-saved-label">Saved workspace</span><select name="saved" aria-labelledby="workspace-saved-label"></select></label>
              <p data-methods="folder" class="workspace-hint">${readOnly ? "Open this folder with read-only access." : "Edits are saved directly to the folder you choose."}</p>
              <p data-methods="new clone" data-destination="device" class="workspace-hint">Choose an empty folder for the workspace files.</p>
              <p data-methods="new clone saved" data-destination="browser" class="workspace-hint">Stored in this browser. Clearing site data removes these files.</p>
              ${
                  readOnly
                      ? ""
                      : `<details data-methods="folder new clone saved"><summary>Git settings</summary><div>
                <label data-methods="new">Git remote URL (optional)<input name="origin" type="url" placeholder="https://github.com/owner/repository.git"></label>
                <label>Author name<input name="author" autocomplete="name"></label>
                <label>Author email<input name="email" type="email" autocomplete="email"></label>
                <label>Username<input name="username" autocomplete="off"></label>
                <label>Access token<input name="token" type="password" autocomplete="off"></label>
                <p class="workspace-hint">The token stays in memory until this page closes.</p>
                <label>Git CORS proxy URL (optional)<input name="proxy" type="url" placeholder="https://your-git-proxy.example"></label>
                <p class="workspace-hint">A Git proxy can receive repository data and credentials. Use one you trust.</p>
              </div></details>`
}
              <label data-methods="server">dooc server address<input name="server" type="url" required placeholder="ws://localhost:3000/"></label>
            </section>
          </fieldset>
          <label class="workspace-documents" hidden><span id="workspace-document-label">Choose a document</span><select name="document" aria-labelledby="workspace-document-label"></select></label>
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
    const destination = form.elements.namedItem("destination") as HTMLSelectElement;
    const savedSelect = form.elements.namedItem("saved") as HTMLSelectElement;
    for (const row of saved)
        savedSelect.add(new Option(`${row.name}${row.branch ? ` / ${row.branch}` : ""}`, row.id));
    input("server").value =
        options.server || localStorage.getItem("dooc.client.server") || "ws://localhost:3000/";
    if (!readOnly) {
        input("author").value = localStorage.getItem("dooc.git.author") || "";
        input("email").value = localStorage.getItem("dooc.git.email") || "";
    }
    const update = () => {
        for (const tab of tabs) {
            const active = tab.dataset.method === method;
            tab.setAttribute("aria-selected", String(active));
            tab.tabIndex = active ? 0 : -1;
            if (active) panel.setAttribute("aria-labelledby", tab.id);
        }
        for (const group of source.querySelectorAll<HTMLElement>("[data-methods]")) {
            const target = method === "saved" ? "browser" : destination.value;
            group.hidden =
                !group.dataset.methods?.split(" ").includes(method) ||
                (!!group.dataset.destination && group.dataset.destination !== target);
        }
        for (const field of source.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
            "input,select",
        ))
            field.disabled = !!field.closest("[hidden]");
        submit.textContent =
            destination.value === "device" && (method === "new" || method === "clone")
                ? method === "new"
                    ? "Create in folder"
                    : "Clone into folder"
                : actions[method];
        status.textContent = "";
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
    destination.onchange = update;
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
        if (action === "server") return { method: action, address: input("server").value.trim() };
        const git = gitSettings(new FormData(form));
        if (!readOnly) {
            localStorage.setItem("dooc.git.author", git.author?.name ?? "");
            localStorage.setItem("dooc.git.email", git.author?.email ?? "");
        }
        if (action === "saved") return { method: action, id: savedSelect.value, git };
        if (action === "folder" || destination.value === "device") {
            if (!picker) throw new Error("This browser does not support opening device folders.");
            const directory = await picker.call(window, { mode: readOnly ? "read" : "readwrite" });
            if (action === "folder") return { method: action, directory, git };
            if (!(await directory.keys().next()).done)
                throw new Error("Choose an empty folder for the workspace files.");
            return { method: action, name: directory.name, directory, git };
        }
        const name =
            action === "clone"
                ? input("cloneName").value.trim() ||
                  new URL(input("url").value).pathname
                      .split("/")
                      .filter(Boolean)
                      .at(-1)
                      ?.replace(/\.git$/, "")
                : input("name").value.trim();
        return { method: action, name: name || "Documents", git };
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
        status.textContent =
            method === "server"
                ? "Connecting…"
                : method === "clone"
                  ? "Cloning repository…"
                  : "Opening workspace…";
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
