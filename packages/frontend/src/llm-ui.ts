import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { CHECK_ICON, LLM_ICON } from "../../engine/src/core/icons.js";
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
} from "./llm.js";
import { type LlmScope, runLlmAgent } from "./llm-agent.js";
import { LLM_STORAGE, readLlmProviders, saveLlmProvider } from "./llm-store.js";
import { LLM_CSS } from "./llm-style.js";

export interface LlmSelection extends LlmContext {
    scope?: LlmScope;
}
export interface LlmSource extends LlmSelection {
    workspace: string;
}
export interface LlmEditor {
    current(): LlmSource | undefined;
    selection(): LlmSelection | undefined;
    context(element: HTMLElement): LlmSelection | undefined;
}

export const llmButton = (): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "llm-trigger";
    button.innerHTML = LLM_ICON;
    button.title = t("Open section agent");
    button.setAttribute("aria-label", button.title);
    button.dataset.i18nTitle = button.dataset.i18nAriaLabel = "Open section agent";
    return button;
};

const icon = (path: string) =>
    `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const CLOSE = icon("m5 5 10 10M15 5 5 15");
const CHAT = icon("M3 3h14v11H8l-5 3Z");
const SEND = icon("M10 16V4m-5 5 5-5 5 5");
const KEY = icon("M12 3a4 4 0 1 1-2.8 6.8L3 16v-3l2-2h2l2.2-2.2A4 4 0 0 1 12 3Z");
const REMOVE = icon("M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8 8v6m4-6v6");
const button = (label: string, glyph: string, attributes = "") =>
    `<button type="button" class="pbtn" title="${escapeHtml(t(label))}" aria-label="${escapeHtml(t(label))}" data-i18n-title="${label}" data-i18n-aria-label="${label}" ${attributes}>${glyph}</button>`;

export const mountLlm = (editor: LlmEditor): void => {
    if (document.getElementById("llm-chat")) return;
    const style = document.createElement("style");
    style.textContent = LLM_CSS;
    document.head.append(style);
    const h = (key: string) => escapeHtml(t(key));
    const settingsLink = `<a class="pbtn" href="/_llm" title="${h("Providers")}" aria-label="${h("Providers")}" data-i18n-title="Providers" data-i18n-aria-label="Providers" data-llm-settings>${KEY}</a>`;
    const panel = document.createElement("aside");
    panel.id = "llm-chat";
    panel.hidden = true;
    panel.setAttribute("aria-label", t("LLM chat"));
    panel.dataset.i18nAriaLabel = "LLM chat";
    panel.innerHTML = `
      <header class="llm-header"><div class="llm-grip" role="button" tabindex="-1" aria-disabled="true" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" title="${h("Move conversation")}" aria-label="${h("Move conversation")}" data-i18n-title="Move conversation" data-i18n-aria-label="Move conversation">${LLM_ICON}<span data-i18n="Agent">${h("Agent")}</span></div>${settingsLink}${button("Move to sidebar", icon("M3 4h14v12H3ZM7 4v12m6-9-3 3 3 3"), "data-dock hidden")}${button("New chat", icon("M10 4v12M4 10h12"), "data-new")}${button("Close", CLOSE, "data-close")}</header>
      <div class="llm-scope" data-scope></div>
      <div class="llm-messages" role="log" aria-live="polite" aria-label="${h("Conversation")}"></div>
      <form class="llm-compose">
      <div class="llm-context" aria-label="${h("Selected context")}"></div>
      <textarea id="llm-message" rows="3" required aria-label="${h("Message")}" data-i18n-aria-label="Message" placeholder="${h("Message the agent")}" data-i18n-placeholder="Message the agent" title="${h("Only selected context and this conversation are sent. Ctrl+Enter to send.")}" data-i18n-title="Only selected context and this conversation are sent. Ctrl+Enter to send."></textarea>
      <div class="llm-suggestions" aria-label="${h("References")}"></div>
      <div class="llm-model"><select data-connection aria-label="${h("Provider")}" data-i18n-aria-label="Provider"></select><input data-model aria-label="${h("Model ID")}" data-i18n-aria-label="Model ID" title="${h("Model ID")}" data-i18n-title="Model ID" maxlength="200" autocomplete="off" spellcheck="false" required></div>
      <p class="llm-status" data-status role="status"></p>
      <div class="llm-actions"><span class="llm-action-spacer"></span>${button("Current document", icon("M5 2h7l3 3v13H5ZM12 2v4h3M8 10h4m-4 3h4"), "data-document")}${button("Selected lines", icon("M2 4v12m16-12v12M5 6h10M5 10h10M5 14h10"), "data-selection")}${button("Cancel", icon("M5 5h10v10H5Z"), "data-cancel hidden")}<button type="submit" class="pbtn" title="${h("Send")}" aria-label="${h("Send")}" data-i18n-title="Send" data-i18n-aria-label="Send">${SEND}</button></div></form>`;
    document.body.prepend(panel);
    const get = <T extends HTMLElement>(selector: string) => panel.querySelector<T>(selector) as T;
    const select = get<HTMLSelectElement>("[data-connection]");
    const model = get<HTMLInputElement>("[data-model]");
    const compose = get<HTMLFormElement>(".llm-compose");
    const message = get<HTMLTextAreaElement>("#llm-message");
    const status = get<HTMLParagraphElement>("[data-status]");
    const messages = get<HTMLDivElement>(".llm-messages");
    const contextList = get<HTMLDivElement>(".llm-context");
    const suggestions = get<HTMLDivElement>(".llm-suggestions");
    let connections: LlmConnection[] = [];
    let attached: LlmContext[] = [];
    let referenced: LlmContext[] = [];
    let history: LlmMessage[] = [];
    let chatWorkspace = workspaceId();
    let controller: AbortController | undefined;
    let previous: HTMLElement | null = null;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let scope: LlmScope | undefined;
    let failedPrompt: string | undefined;
    let cacheError = "";
    let providerCards: HTMLElement[] = [];

    const load = (migrate = false) => {
        try {
            connections = readLlmProviders(localStorage, migrate ? sessionStorage : undefined);
            cacheError = "";
        } catch {
            cacheError = t("Saved providers could not be loaded. Check browser storage.");
        }
    };
    load(true);
    const updateConnections = (provider = select.value) => {
        select.replaceChildren(
            ...connections.map((c) => new Option(LLM_PROVIDERS[c.provider].name, c.provider)),
        );
        if (!connections.length) select.add(new Option(t("Add an API key"), ""));
        if (connections.some((c) => c.provider === provider)) select.value = provider;
        model.value = connections.find((c) => c.provider === select.value)?.model ?? "";
        model.disabled = select.disabled = !connections.length || !!controller;
        model.placeholder = t("Model ID");
        if (connections.length && status.textContent === t("Add an API key in Providers to start."))
            status.textContent = "";
        for (const card of providerCards) {
            const c = connections.find((c) => c.provider === card.dataset.llmProvider);
            const input = card.querySelector<HTMLInputElement>("input") as HTMLInputElement;
            if (input !== document.activeElement && input.getAttribute("aria-invalid") !== "true")
                input.value = c?.apiKey ?? "";
            const saved = card.querySelector<HTMLElement>("[data-saved]") as HTMLElement;
            saved.hidden = !c;
            (card.querySelector<HTMLButtonElement>("[data-forget]") as HTMLButtonElement).disabled =
                !c;
        }
    };
    const save = (provider: LlmConnection["provider"], apiKey: string, modelId: string) => {
        const old = connections.find((c) => c.provider === select.value)?.apiKey;
        connections = saveLlmProvider(localStorage, provider, apiKey, modelId);
        if (old !== connections.find((c) => c.provider === select.value)?.apiKey)
            controller?.abort();
        cacheError = "";
        updateConnections();
    };
    const storageError = (error: unknown) =>
        t(
            error instanceof Error && error.message === "Enter a valid API key and model."
                ? error.message
                : "Could not save. Check browser storage and try again.",
        );
    const mountProviders = () => {
        const host = document.querySelector<HTMLElement>(".pane-resource .llm-page #llm-providers");
        if (!host || host.dataset.mounted) return;
        host.dataset.mounted = "true";
        host.innerHTML = `<header class="llm-page-header"><h1>LLM</h1>${button("Open chat", CHAT, 'data-llm-open aria-controls="llm-chat"')}</header><div class="llm-providers">${Object.entries(
            LLM_PROVIDERS,
        )
            .map(
                ([provider, info]) =>
                    `<fieldset class="llm-provider" data-llm-provider="${provider}"><legend>${info.name}</legend><div class="llm-key">${KEY}<input type="password" aria-label="${info.name} ${h("API key")}" placeholder="${h("API key")}" data-i18n-placeholder="API key" maxlength="4096" autocomplete="off" spellcheck="false"><span data-saved role="img" title="${h("Saved in this browser")}" aria-label="${h("Saved in this browser")}" data-i18n-title="Saved in this browser" data-i18n-aria-label="Saved in this browser" hidden>${CHECK_ICON}</span>${button("Remove API key", REMOVE, "data-forget")}</div><p class="llm-status" role="status"></p></fieldset>`,
            )
            .join(
                "",
            )}</div><p class="llm-cache-note" data-i18n="Saved in this browser. Sent only to the provider.">${h("Saved in this browser. Sent only to the provider.")}</p><p class="llm-status" data-cache-status role="status"></p>`;
        (host.querySelector<HTMLElement>("[data-cache-status]") as HTMLElement).textContent =
            cacheError;
        providerCards = [...host.querySelectorAll<HTMLElement>("[data-llm-provider]")];
        for (const card of providerCards) {
            const provider = card.dataset.llmProvider as LlmConnection["provider"];
            const input = card.querySelector<HTMLInputElement>("input") as HTMLInputElement;
            const feedback = card.querySelector<HTMLElement>(".llm-status") as HTMLElement;
            const commit = () => {
                try {
                    save(
                        provider,
                        input.value,
                        connections.find((c) => c.provider === provider)?.model ??
                            LLM_PROVIDERS[provider].model,
                    );
                    feedback.textContent = "";
                    input.removeAttribute("aria-invalid");
                } catch (error) {
                    feedback.textContent = storageError(error);
                    feedback.dataset.error = "true";
                    input.setAttribute("aria-invalid", "true");
                }
            };
            input.addEventListener("input", commit);
            (card.querySelector<HTMLButtonElement>("[data-forget]") as HTMLButtonElement).onclick =
                () => {
                    input.value = "";
                    commit();
                    input.focus();
                };
        }
        updateConnections();
    };
    select.onchange = () => updateConnections();
    model.onchange = () => {
        const c = connections.find((c) => c.provider === select.value);
        if (!c) return;
        try {
            save(c.provider, c.apiKey, model.value);
            status.textContent = "";
        } catch (error) {
            status.textContent = storageError(error);
            status.dataset.error = "true";
        }
    };
    window.addEventListener("storage", (event) => {
        if (event.storageArea !== localStorage || (event.key !== LLM_STORAGE && event.key !== null))
            return;
        const old = connections.find((c) => c.provider === select.value)?.apiKey;
        load();
        if (old !== connections.find((c) => c.provider === select.value)?.apiKey)
            controller?.abort();
        updateConnections();
        status.textContent = cacheError;
    });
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
                remove.className = "pbtn";
                remove.innerHTML = CLOSE;
                remove.title = t("Remove");
                remove.setAttribute("aria-label", `${t("Remove")} ${item.label}`);
                remove.onclick = () => {
                    if (controller) return;
                    if (scope?.label === item.label) {
                        scope = undefined;
                        get("[data-scope]").textContent = "";
                    }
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
        for (const control of compose.querySelectorAll<
            HTMLButtonElement | HTMLTextAreaElement | HTMLSelectElement | HTMLInputElement
        >("button, textarea, select, input"))
            control.disabled = false;
        get("[data-cancel]").hidden = true;
        updateConnections();
        revision++;
        clearTimeout(timer);
        attached = [];
        referenced = [];
        history = [];
        scope = undefined;
        failedPrompt = undefined;
        get("[data-scope]").textContent = "";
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
        if (!panel.contains(document.activeElement))
            previous =
                document.activeElement instanceof HTMLElement ? document.activeElement : null;
        panel.hidden = false;
        if (cacheError) status.textContent = cacheError;
        if (!connections.length) {
            status.textContent ||= t("Add an API key in Providers to start.");
        }
        message.focus();
    };
    get("[data-close]").onclick = () => {
        if (panel.matches(":popover-open")) panel.hidePopover();
        panel.hidden = true;
        previous?.focus();
    };
    panel.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !suggestions.childElementCount) {
            event.preventDefault();
            event.stopPropagation();
            get<HTMLButtonElement>("[data-close]").click();
        }
    });
    get("[data-new]").onclick = () => {
        reset();
        message.focus();
    };
    get("[data-cancel]").onclick = () => controller?.abort();
    const attach = (item?: LlmSelection) => {
        checkWorkspace();
        if (controller) return;
        if (!item) {
            status.textContent = t("Open a source file or select lines first.");
            return;
        }
        if (item.scope) {
            scope = item.scope;
            get("[data-scope]").textContent = item.label;
            get("[data-scope]").title = t(scope.write ? "Read and write" : "Read only");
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
        if (event.key === "Escape" && suggestions.childElementCount) {
            event.stopPropagation();
            suggestions.replaceChildren();
            message.focus();
        }
    });
    suggestions.addEventListener("keydown", (event) => {
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement)) return;
        if (event.key === "Escape" && suggestions.childElementCount) {
            event.stopPropagation();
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
        item.dataset.role = role === t("You") ? "user" : "assistant";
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
        let connection = connections.find((c) => c.provider === select.value);
        if (!connection) {
            status.textContent = t("Add an API key in Providers to start.");
            get<HTMLAnchorElement>(".llm-header a").focus();
            return;
        }
        try {
            connection = parseLlmConnection({ ...connection, model: model.value });
            save(connection.provider, connection.apiKey, connection.model);
        } catch (error) {
            status.textContent = storageError(error);
            status.dataset.error = "true";
            return;
        }
        const selectedConnection = connection;
        const text = message.value,
            workspace = chatWorkspace;
        const pending = new AbortController();
        controller = pending;
        revision++;
        clearTimeout(timer);
        suggestions.replaceChildren();
        const controls = [
            ...compose.querySelectorAll<
                HTMLButtonElement | HTMLTextAreaElement | HTMLSelectElement | HTMLInputElement
            >("button, textarea, select, input"),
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
            const activeScope = scope;
            const contexts = [...attached, ...refs].filter((c) => c.label !== activeScope?.label);
            if (activeScope)
                contexts.unshift({ label: activeScope.label, content: activeScope.read() });
            const content = llmPrompt(text, contexts);
            if (failedPrompt !== content) {
                history.push({ role: "user", content });
                appendMessage(t("You"), text, contexts);
            }
            failedPrompt = content;
            const conversation = history;
            await runLlmAgent(
                selectedConnection,
                conversation,
                activeScope,
                pending.signal,
                (item) => {
                    if (workspace !== workspaceId() || controller !== pending) return;
                    if (item.role === "tool") {
                        const activity = document.createElement("div");
                        activity.className = "llm-activity";
                        activity.dataset.error = String(!!item.error);
                        activity.textContent = item.error
                            ? t(JSON.parse(item.content).error)
                            : t(
                                  item.action === "write_section"
                                      ? "Section updated"
                                      : "Section read",
                              );
                        messages.append(activity);
                        messages.scrollTop = messages.scrollHeight;
                    } else appendMessage(t("Agent"), item.content);
                },
            );
            pending.signal.throwIfAborted();
            if (workspace !== workspaceId()) return;
            failedPrompt = undefined;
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
                updateConnections();
            });
    };

    const grip = get<HTMLElement>(".llm-grip");
    const fit = (left: number, top: number) => {
        const viewport = window.visualViewport;
        const x = (viewport?.offsetLeft ?? 0) + 8,
            y = (viewport?.offsetTop ?? 0) + 8;
        const width = viewport?.width ?? innerWidth,
            height = viewport?.height ?? innerHeight;
        panel.style.maxWidth = `${Math.max(0, width - 16)}px`;
        panel.style.maxHeight = `${Math.max(0, Math.min(480, height - 16))}px`;
        panel.style.left = `${Math.max(x, Math.min(left, x + width - panel.offsetWidth - 16))}px`;
        panel.style.top = `${Math.max(y, Math.min(top, y + height - panel.offsetHeight - 16))}px`;
    };
    const refit = () => {
        if (panel.classList.contains("llm-floating")) {
            const rect = panel.getBoundingClientRect();
            fit(rect.left, rect.top);
        }
    };
    window.addEventListener("resize", refit);
    window.visualViewport?.addEventListener("resize", refit);
    window.visualViewport?.addEventListener("scroll", refit);
    new ResizeObserver(refit).observe(panel);
    let drag: { id: number; x: number; y: number; rect: DOMRect } | undefined;
    grip.addEventListener("pointerdown", (event) => {
        if (
            !panel.classList.contains("llm-floating") ||
            event.button !== 0 ||
            !event.isPrimary ||
            drag
        )
            return;
        event.preventDefault();
        drag = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            rect: panel.getBoundingClientRect(),
        };
        grip.setPointerCapture(event.pointerId);
        grip.classList.add("drag");
    });
    grip.addEventListener("pointermove", (event) => {
        if (drag?.id === event.pointerId)
            fit(drag.rect.left + event.clientX - drag.x, drag.rect.top + event.clientY - drag.y);
    });
    const stop = () => {
        drag = undefined;
        grip.classList.remove("drag");
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
        grip.addEventListener(event, stop);
    grip.addEventListener("keydown", (event) => {
        if (!panel.classList.contains("llm-floating") || !event.key.startsWith("Arrow")) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = panel.getBoundingClientRect(),
            step = event.shiftKey ? 40 : 10;
        fit(
            rect.left + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0),
            rect.top + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0),
        );
    });
    const dock = () => {
        stop();
        if (panel.matches(":popover-open")) panel.hidePopover();
        panel.removeAttribute("popover");
        panel.classList.remove("llm-floating");
        panel.style.cssText = "";
        grip.tabIndex = -1;
        grip.setAttribute("aria-disabled", "true");
        get("[data-dock]").hidden = true;
        open();
    };
    get("[data-dock]").onclick = dock;
    const prompt = (anchor: HTMLElement, context: LlmSelection) => {
        checkWorkspace();
        if (!controller) {
            scope = context.scope ?? { label: context.label, read: () => context.content };
            get("[data-scope]").textContent = scope.label;
            get("[data-scope]").title = t(scope.write ? "Read and write" : "Read only");
        }
        previous = anchor;
        panel.classList.add("llm-floating");
        panel.hidden = false;
        panel.popover = "manual";
        grip.tabIndex = 0;
        grip.setAttribute("aria-disabled", "false");
        get("[data-dock]").hidden = false;
        if (!panel.matches(":popover-open")) panel.showPopover();
        const rect = anchor.getBoundingClientRect();
        fit(rect.right - panel.offsetWidth, rect.bottom + 6);
        message.focus();
    };
    document.addEventListener("docs:llm-context", (event) => {
        const detail = (event as CustomEvent<{ context: LlmSelection; anchor: HTMLElement }>)
            .detail;
        if (detail?.anchor && detail.context) prompt(detail.anchor, detail.context);
    });
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("[data-llm-settings]")) {
            dock();
            if (matchMedia("(max-width: 1100px)").matches) panel.hidden = true;
        }
        if (target?.closest("[data-llm-open]")) {
            event.preventDefault();
            dock();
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
                    ? (
                          parent.closest(".preview-pane") ?? parent.closest("article")
                      )?.querySelector<HTMLElement>(`#${CSS.escape(toc)}`)
                    : undefined;
                let context: LlmSelection | undefined;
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
                if (workspace === workspaceId()) {
                    const anchor = toc
                        ? parent.closest(".in-toc")?.querySelector<HTMLElement>(".toc-current")
                        : undefined;
                    if (toc) parent.closest<HTMLElement>(".toc-options")?.hidePopover();
                    prompt(anchor ?? button, context);
                }
            })().catch((error) => {
                open();
                status.textContent = t(error.message);
            });
        },
        true,
    );
    const mountActions = () => {
        checkWorkspace();
        mountProviders();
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
