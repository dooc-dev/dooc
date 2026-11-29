import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { LLM_ICON } from "../../engine/src/core/icons.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceFetch, workspaceId } from "../../workspace/src/connection.js";
import { t } from "./i18n.js";
import {
    LLM_PROVIDERS,
    type LlmConnection,
    type LlmContext,
    type LlmMessage,
    llmLines,
    llmPrompt,
    llmReferences,
    parseLlmConnection,
    requestLlm,
} from "./llm.js";
import { LLM_CSS } from "./llm-style.js";

export interface LlmSource extends LlmContext {
    workspace: string;
}
export interface LlmEditor {
    current(): LlmSource | undefined;
    selection(): LlmContext | undefined;
    context(element: HTMLElement): LlmContext | undefined;
}

export const llmButton = (): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "llm-trigger";
    button.innerHTML = LLM_ICON;
    button.title = t("Ask LLM");
    button.setAttribute("aria-label", button.title);
    button.dataset.i18nTitle = button.dataset.i18nAriaLabel = "Ask LLM";
    return button;
};

const STORAGE = "dooc:llm-connections";
export const mountLlm = (editor: LlmEditor): void => {
    if (document.getElementById("llm-chat")) return;
    const style = document.createElement("style");
    style.textContent = LLM_CSS;
    document.head.append(style);
    const h = (key: string) => escapeHtml(t(key));
    const panel = document.createElement("aside");
    panel.id = "llm-chat";
    panel.hidden = true;
    panel.setAttribute("aria-label", "LLM chat");
    panel.innerHTML = `
      <header class="llm-header"><h2>LLM</h2><button type="button" data-new>${h("New chat")}</button><button type="button" data-close>${h("Close")}</button></header>
      <div class="llm-connection"><label>${h("Connection")}<select data-connection aria-label="${h("Connection")}"></select></label><small class="llm-destination"></small>
      <details class="llm-settings"><summary>${h("Connections and API keys")}</summary>
      <form><label>${h("Connection name")}<input name="name" required maxlength="100" autocomplete="off"></label>
      <label>${h("Provider")}<select name="provider">${Object.entries(LLM_PROVIDERS)
          .map(([key, value]) => `<option value="${key}">${value.name}</option>`)
          .join("")}</select></label>
      <label>${h("Endpoint")}<input name="endpoint" type="url" required autocomplete="off"></label>
      <label>${h("Model ID")}<input name="model" required maxlength="200" autocomplete="off" placeholder="provider/model"></label>
      <label>${h("API key")}<input name="apiKey" type="password" maxlength="4096" autocomplete="off" spellcheck="false"></label>
      <label class="llm-check"><input name="injectKey" type="checkbox" checked>${h("Inject API key")}</label>
      <label class="llm-check"><input name="remember" type="checkbox">${h("Remember connections in this tab")}</label>
      <p>${h("Keys stay in memory unless you remember this tab. They are sent only to the selected provider, never to document files.")}</p>
      <p>${h("Custom endpoints must allow browser requests.")}</p>
      <div class="llm-actions"><button type="button" data-add>${h("New connection")}</button><button type="button" data-forget>${h("Forget connection")}</button><button type="submit">${h("Save")}</button></div>
      <p class="llm-status" data-settings-status role="status"></p></form></details></div>
      <div class="llm-messages" role="log" aria-live="polite" aria-label="${h("Conversation")}"><p class="llm-help">${h("Choose a connection and ask about a document, section, or file.")}</p></div>
      <form class="llm-compose"><div class="llm-actions"><button type="button" data-document>${h("Current document")}</button><button type="button" data-selection>${h("Selected lines")}</button></div>
      <div class="llm-context" aria-label="${h("Selected context")}"></div>
      <label for="llm-message">${h("Message")}</label><textarea id="llm-message" rows="3" required placeholder="@L36  @L36-L48  /filepath  $skill-name" aria-describedby="llm-help"></textarea>
      <div class="llm-suggestions" aria-label="${h("References")}"></div>
      <p class="llm-help" id="llm-help">${h("Only selected context and this conversation are sent. Ctrl+Enter to send.")}</p>
      <p class="llm-status" data-status role="status"></p>
      <div class="llm-actions"><button type="button" data-cancel hidden>${h("Cancel")}</button><button type="submit">${h("Send")}</button></div></form>`;
    document.body.append(panel);
    const get = <T extends HTMLElement>(selector: string) => panel.querySelector<T>(selector) as T;
    const settings = get<HTMLDetailsElement>(".llm-settings");
    const form = get<HTMLFormElement>(".llm-settings form");
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const select = get<HTMLSelectElement>("[data-connection]");
    const compose = get<HTMLFormElement>(".llm-compose");
    const message = get<HTMLTextAreaElement>("#llm-message");
    const status = get<HTMLParagraphElement>("[data-status]");
    const settingsStatus = get<HTMLParagraphElement>("[data-settings-status]");
    const messages = get<HTMLDivElement>(".llm-messages");
    const contextList = get<HTMLDivElement>(".llm-context");
    const suggestions = get<HTMLDivElement>(".llm-suggestions");
    let connections: LlmConnection[] = [];
    let editing = "";
    let attached: LlmContext[] = [];
    let referenced: LlmContext[] = [];
    let history: LlmMessage[] = [];
    let chatWorkspace = workspaceId();
    let controller: AbortController | undefined;
    let previous: HTMLElement | null = null;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        const saved = sessionStorage.getItem(STORAGE);
        if (saved) {
            const values = JSON.parse(saved);
            if (Array.isArray(values)) connections = values.slice(0, 20).map(parseLlmConnection);
            field("remember").checked = true;
        }
    } catch {
        settingsStatus.textContent = t(
            "Saved connections could not be loaded. Add a connection again.",
        );
    }

    const persist = () => {
        try {
            if (field("remember").checked)
                sessionStorage.setItem(STORAGE, JSON.stringify(connections));
            else sessionStorage.removeItem(STORAGE);
        } catch {
            settingsStatus.textContent = t(
                "Browser storage is unavailable. Connections are kept in memory.",
            );
        }
    };
    const destination = () => {
        const c = connections.find((item) => item.id === select.value);
        get(".llm-destination").textContent = c
            ? `${c.model} · ${new URL(c.endpoint).host} · ${t(c.injectKey ? "Key injection on" : "Key injection off")}`
            : "";
    };
    const fill = (c?: LlmConnection) => {
        editing = c?.id ?? "";
        field("name").value = c?.name ?? "";
        field("provider").value = c?.provider ?? "openrouter";
        field("endpoint").value = c?.endpoint ?? LLM_PROVIDERS.openrouter.endpoint;
        field("endpoint").readOnly = (c?.provider ?? "openrouter") !== "custom";
        field("model").value = c?.model ?? "";
        field("apiKey").value = c?.apiKey ?? "";
        field("injectKey").checked = c?.injectKey ?? true;
        get<HTMLButtonElement>("[data-forget]").disabled = !c;
    };
    const updateConnections = (id = select.value) => {
        select.replaceChildren(...connections.map((c) => new Option(c.name, c.id)));
        if (!connections.length) select.add(new Option(t("Add a connection to start."), ""));
        if (connections.some((c) => c.id === id)) select.value = id;
        destination();
        fill(connections.find((c) => c.id === select.value));
    };
    field("provider").addEventListener("change", () => {
        const provider = field("provider").value as LlmConnection["provider"];
        field("endpoint").value = LLM_PROVIDERS[provider].endpoint;
        field("endpoint").readOnly = provider !== "custom";
        field("apiKey").value = "";
    });
    field("endpoint").addEventListener("input", () => {
        field("apiKey").value = "";
    });
    select.addEventListener("change", () => {
        destination();
        fill(connections.find((c) => c.id === select.value));
    });
    get("[data-add]").onclick = () => {
        fill();
        field("name").focus();
    };
    get("[data-forget]").onclick = () => {
        connections = connections.filter((c) => c.id !== editing);
        persist();
        updateConnections();
    };
    field("remember").onchange = persist;
    form.onsubmit = (event) => {
        event.preventDefault();
        settingsStatus.textContent = "";
        try {
            if (!editing && connections.length >= 20)
                throw new Error("Keep at most 20 connections.");
            const c = parseLlmConnection({
                id: editing || crypto.randomUUID(),
                name: field("name").value,
                provider: field("provider").value,
                endpoint: field("endpoint").value,
                model: field("model").value,
                apiKey: field("apiKey").value,
                injectKey: field("injectKey").checked,
            });
            connections = [...connections.filter((item) => item.id !== c.id), c];
            persist();
            updateConnections(c.id);
            settings.open = false;
            message.focus();
        } catch (error) {
            settingsStatus.textContent = t(
                error instanceof Error ? error.message : "Invalid connection.",
            );
        }
    };
    updateConnections();

    const showContext = () => {
        contextList.replaceChildren();
        for (const [index, item] of [...attached, ...referenced].entries()) {
            const row = document.createElement("div"),
                details = document.createElement("details"),
                summary = document.createElement("summary"),
                code = document.createElement("pre");
            summary.textContent = `${item.label} · ${item.content.length.toLocaleString()} ${t("characters")}`;
            code.textContent = item.content;
            details.append(summary, code);
            row.append(details);
            if (index < attached.length) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.textContent = t("Remove");
                remove.setAttribute("aria-label", `${t("Remove")} ${item.label}`);
                remove.onclick = () => {
                    if (controller) return;
                    attached.splice(index, 1);
                    showContext();
                };
                row.append(remove);
            }
            contextList.append(row);
        }
    };
    const reset = () => {
        controller?.abort();
        controller = undefined;
        for (const control of compose.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>(
            "button, textarea",
        ))
            control.disabled = false;
        get("[data-cancel]").hidden = true;
        revision++;
        clearTimeout(timer);
        attached = [];
        referenced = [];
        history = [];
        message.value = "";
        messages.replaceChildren();
        suggestions.replaceChildren();
        status.textContent = "";
        showContext();
    };
    const checkWorkspace = () => {
        if (chatWorkspace !== workspaceId()) {
            reset();
            chatWorkspace = workspaceId();
        }
    };
    const open = () => {
        checkWorkspace();
        previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        panel.hidden = false;
        if (!connections.length) {
            settings.open = true;
            field("name").focus();
        } else message.focus();
    };
    get("[data-close]").onclick = () => {
        panel.hidden = true;
        previous?.focus();
    };
    get("[data-new]").onclick = () => {
        reset();
        message.focus();
    };
    get("[data-cancel]").onclick = () => controller?.abort();
    const attach = (item?: LlmContext) => {
        checkWorkspace();
        if (controller) return;
        if (!item) {
            status.textContent = t("Open a source file or select lines first.");
            return;
        }
        if (!attached.some((c) => c.label === item.label && c.content === item.content))
            attached.push({ label: item.label, content: item.content });
        showContext();
    };
    get("[data-document]").onclick = () => attach(editor.current());
    get("[data-selection]").onclick = () => attach(editor.selection());

    const json = async (url: string, workspace: string, init?: RequestInit) => {
        const response = await workspaceFetch(url, init, workspace);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || t("Context could not be read."));
        return data;
    };
    const readFile = async (
        file: string,
        workspace: string,
        source = editor.current(),
    ): Promise<LlmContext> => {
        if (source?.workspace === workspace && source.label === file)
            return { label: file, content: source.content };
        const data = await json("/api/textfile", workspace, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "read", file }),
        });
        if (typeof data.content !== "string") throw new Error(`${t("File unavailable.")} ${file}`);
        return { label: file, content: data.content };
    };
    const resolve = async (text: string, workspace: string): Promise<LlmContext[]> => {
        const source = editor.current();
        const contexts: LlmContext[] = [];
        for (const ref of llmReferences(text)) {
            let item: LlmContext;
            if (ref.kind === "lines") {
                if (!source || source.workspace !== workspace)
                    throw new Error("Open a source file or select lines first.");
                item = llmLines(source, ref.start, ref.end);
            } else if (ref.kind === "file") item = await readFile(ref.name, workspace, source);
            else {
                const data = await json(
                    `/api/llm-skills?name=${encodeURIComponent(ref.name)}`,
                    workspace,
                );
                item = { label: `$${ref.name}`, content: data.content };
            }
            if (!contexts.some((c) => c.label === item.label)) contexts.push(item);
        }
        llmPrompt(text, [...attached, ...contexts]);
        return contexts;
    };
    const complete = async () => {
        const before = message.value.slice(0, message.selectionStart);
        const token = /(?:^|\s)([/$][^\s]*)$/.exec(before)?.[1];
        suggestions.replaceChildren();
        if (!token) return;
        const workspace = chatWorkspace;
        try {
            const candidates: string[] = token.startsWith("/")
                ? await pageWorkspace(workspace).request("files", {
                      action: "complete",
                      prefix: token.slice(1).replace(/^"/, ""),
                  })
                : (await json("/api/llm-skills", workspace)).skills
                      .map((skill: { name: string }) => skill.name)
                      .filter((name: string) => name.startsWith(token.slice(1)));
            if (
                workspace !== chatWorkspace ||
                before !== message.value.slice(0, message.selectionStart)
            )
                return;
            for (const candidate of candidates.slice(0, 8)) {
                const option = document.createElement("button");
                option.type = "button";
                option.textContent = token[0] + candidate;
                option.onclick = () => {
                    const value = token.startsWith("/")
                        ? `/${/\s/.test(candidate) ? `"${candidate}"` : candidate}`
                        : `$${candidate}`;
                    message.setRangeText(
                        value + (candidate.endsWith("/") ? "" : " "),
                        before.length - token.length,
                        message.selectionStart,
                        "end",
                    );
                    suggestions.replaceChildren();
                    message.focus();
                    message.dispatchEvent(new Event("input"));
                };
                suggestions.append(option);
            }
            if (!candidates.length) suggestions.textContent = t("No matching files or skills.");
        } catch {
            /* A failed completion never authorizes extra context. */
        }
    };
    message.addEventListener("input", () => {
        checkWorkspace();
        const version = ++revision,
            text = message.value,
            workspace = chatWorkspace;
        clearTimeout(timer);
        void complete();
        timer = setTimeout(() => {
            if (!text.trim()) {
                referenced = [];
                showContext();
                status.textContent = "";
                return;
            }
            void resolve(text, workspace)
                .then((items) => {
                    if (version !== revision) return;
                    referenced = items;
                    showContext();
                    status.textContent = "";
                })
                .catch((error) => {
                    if (version !== revision) return;
                    referenced = [];
                    showContext();
                    status.textContent = t(error.message);
                });
        }, 250);
    });
    message.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
            event.preventDefault();
            compose.requestSubmit();
        }
        if (event.key === "ArrowDown" && suggestions.firstElementChild) {
            event.preventDefault();
            (suggestions.firstElementChild as HTMLElement).focus();
        }
        if (event.key === "Escape") {
            suggestions.replaceChildren();
            message.focus();
        }
    });
    suggestions.addEventListener("keydown", (event) => {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement)) return;
        if (event.key === "Escape") {
            suggestions.replaceChildren();
            message.focus();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            (
                (event.key === "ArrowDown"
                    ? focused.nextElementSibling
                    : focused.previousElementSibling) as HTMLElement | null
            )?.focus();
        }
    });
    const appendMessage = (role: string, text: string, context: LlmContext[] = []) => {
        messages.querySelector(":scope > .llm-help")?.remove();
        const item = document.createElement("div"),
            heading = document.createElement("strong"),
            body = document.createElement("div");
        item.className = "llm-message";
        heading.textContent = role;
        body.textContent = text;
        item.append(heading, body);
        if (context.length) {
            const details = document.createElement("details"),
                summary = document.createElement("summary"),
                pre = document.createElement("pre");
            summary.textContent = t("Sent context");
            pre.textContent = context.map((c) => `${c.label}\n${c.content}`).join("\n\n");
            details.append(summary, pre);
            item.append(details);
        }
        messages.append(item);
        messages.scrollTop = messages.scrollHeight;
    };
    compose.onsubmit = (event) => {
        event.preventDefault();
        if (controller) return;
        checkWorkspace();
        const connection = connections.find((c) => c.id === select.value);
        if (!connection) {
            settings.open = true;
            field("name").focus();
            status.textContent = t("Add a connection to start.");
            return;
        }
        const text = message.value,
            workspace = chatWorkspace;
        const pending = new AbortController();
        controller = pending;
        revision++;
        clearTimeout(timer);
        suggestions.replaceChildren();
        const controls = [
            ...compose.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>(
                "button, textarea",
            ),
        ];
        for (const control of controls) control.disabled = !control.hasAttribute("data-cancel");
        get("[data-cancel]").hidden = false;
        status.dataset.error = "false";
        status.textContent = t("Sending…");
        void (async () => {
            const refs = await resolve(text, workspace);
            pending.signal.throwIfAborted();
            if (workspace !== workspaceId())
                throw new Error("Workspace changed. Start a new chat.");
            referenced = refs;
            showContext();
            const contexts = [...attached, ...refs];
            const next: LlmMessage[] = [
                ...history,
                { role: "user", content: llmPrompt(text, contexts) },
            ];
            const answer = await requestLlm(connection, next, pending.signal);
            pending.signal.throwIfAborted();
            if (workspace !== workspaceId()) return;
            history = [...next, { role: "assistant", content: answer }];
            appendMessage(t("You"), text, contexts);
            appendMessage(connection.name, answer);
            message.value = "";
            attached = [];
            referenced = [];
            showContext();
            status.textContent = "";
        })()
            .catch((error) => {
                if (workspace !== chatWorkspace || controller !== pending) return;
                status.dataset.error = String(!pending.signal.aborted);
                status.textContent = pending.signal.aborted
                    ? t("Cancelled")
                    : error instanceof TypeError
                      ? t("Could not reach the provider. Check the connection and browser access.")
                      : t(error.message);
            })
            .finally(() => {
                if (controller !== pending) return;
                controller = undefined;
                for (const control of controls) control.disabled = false;
                get("[data-cancel]").hidden = true;
            });
    };

    const prompt = (anchor: HTMLElement, context: LlmContext) => {
        checkWorkspace();
        if (controller) {
            open();
            return;
        }
        document.querySelector(".llm-prompt")?.remove();
        const popup = document.createElement("div");
        popup.className = "llm-prompt app-dialog";
        popup.popover = "auto";
        popup.setAttribute("role", "dialog");
        popup.setAttribute("aria-label", t("Ask LLM"));
        popup.innerHTML = `<strong></strong><form><textarea aria-label="${h("Message")}" required placeholder="${h("Ask about this context")}"></textarea><div class="llm-actions"><button type="button">${h("Add to chat")}</button><button type="submit">${h("Send")}</button></div></form>`;
        (popup.querySelector("strong") as HTMLElement).textContent = context.label;
        document.body.append(popup);
        popup.showPopover();
        const rect = anchor.getBoundingClientRect();
        popup.style.left = `${Math.max(8, Math.min(rect.right - popup.offsetWidth, innerWidth - popup.offsetWidth - 8))}px`;
        popup.style.top = `${Math.max(8, Math.min(rect.bottom + 6, innerHeight - popup.offsetHeight - 8))}px`;
        const input = popup.querySelector("textarea") as HTMLTextAreaElement;
        input.focus();
        const workspace = chatWorkspace;
        const add = () => {
            if (workspace !== workspaceId()) {
                popup.hidePopover();
                return false;
            }
            open();
            attach(context);
            if (input.value.trim()) message.value = input.value;
            popup.hidePopover();
            return true;
        };
        (popup.querySelector("button") as HTMLButtonElement).onclick = add;
        (popup.querySelector("form") as HTMLFormElement).onsubmit = (event) => {
            event.preventDefault();
            if (add()) compose.requestSubmit();
        };
        popup.addEventListener("toggle", () => {
            if (!popup.matches(":popover-open")) popup.remove();
        });
    };
    document.addEventListener("docs:llm-context", (event) => {
        const detail = (event as CustomEvent<{ context: LlmContext; anchor: HTMLElement }>).detail;
        if (detail?.anchor && detail.context) prompt(detail.anchor, detail.context);
    });
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("[data-llm-open]")) {
            event.preventDefault();
            open();
        }
    });
    document.addEventListener(
        "click",
        (event) => {
            const button =
                event.target instanceof Element
                    ? event.target.closest<HTMLElement>(".llm-trigger[data-llm-context]")
                    : null;
            const parent = button?.parentElement;
            if (!button || !parent) return;
            event.preventDefault();
            event.stopPropagation();
            const workspace = workspaceId();
            void (async () => {
                const nav = parent.closest<HTMLElement>("[data-doc-id]");
                const link = parent.querySelector<HTMLAnchorElement>("a[data-resource-download]");
                const file = link ? new URL(link.href).searchParams.get("file") : undefined;
                const toc = parent.matches("li")
                    ? parent.querySelector<HTMLElement>("[data-toc-target]")?.dataset.tocTarget
                    : undefined;
                const heading = toc
                    ? parent.closest("article")?.querySelector<HTMLElement>(`#${CSS.escape(toc)}`)
                    : undefined;
                let context: LlmContext | undefined;
                if (file) context = await readFile(file, workspace);
                else if (nav?.dataset.docId) {
                    const data = await json(
                        `/api/doc?file=${encodeURIComponent(`${nav.dataset.docId}.md`)}`,
                        workspace,
                    );
                    context =
                        data.sourceFile === editor.current()?.label
                            ? editor.current()
                            : {
                                  label: data.sourceFile ?? `${nav.dataset.docId}.md`,
                                  content: data.body,
                              };
                } else context = editor.context(heading ?? parent);
                if (!context || typeof context.content !== "string")
                    throw new Error("Open a source file or select lines first.");
                if (workspace === workspaceId()) prompt(button, context);
            })().catch((error) => {
                open();
                status.textContent = t(error.message);
            });
        },
        true,
    );
    const mountActions = () => {
        checkWorkspace();
        for (const host of document.querySelectorAll<HTMLElement>(
            ".preview-pane.active .section-fold, .preview-pane.active .codeblk-head, .preview-pane.active article summary, .preview-pane.active .doc-title, .preview-pane.active [data-toc-target], .preview-pane.active .resource-download-tools, .preview-pane.active .res-file-page > h1, #nav-docs .nav-row",
        )) {
            const parent = host.matches(".section-fold, [data-toc-target]")
                ? host.parentElement
                : host;
            if (!parent || parent.querySelector(":scope > .llm-trigger")) continue;
            const button = llmButton();
            button.dataset.llmContext = "";
            parent.append(button);
        }
    };
    const observer = new MutationObserver(() => mountActions());
    observer.observe(document.querySelector("main") ?? document.body, {
        childList: true,
        subtree: true,
    });
    const nav = document.getElementById("nav-groups");
    if (nav) observer.observe(nav, { childList: true, subtree: true });
    document.addEventListener("docs:ui-refresh", mountActions);
    mountActions();
};
