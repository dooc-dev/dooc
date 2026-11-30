import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { CHECK_ICON, LLM_ICON } from "../../engine/src/core/icons.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { workspaceFetch, workspaceId } from "../../workspace/src/connection.js";
import { t } from "./i18n.js";
import { mountSelectPickers } from "./language-picker.js";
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
import {
    fetchLlmModels,
    LLM_MODELS,
    type LlmModel,
    llmModelChoices,
    llmModelKey,
} from "./llm-models.js";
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
const KEY_MISSING = icon("M12 3a4 4 0 1 1-2.8 6.8L3 16v-3l2-2h2l2.2-2.2A4 4 0 0 1 12 3ZM3 3l14 14");
const REMOVE = icon("M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8 8v6m4-6v6");
const button = (label: string, glyph: string, attributes = "") =>
    `<button type="button" class="pbtn" title="${escapeHtml(t(label))}" aria-label="${escapeHtml(t(label))}" data-i18n-title="${label}" data-i18n-aria-label="${label}" ${attributes}>${glyph}</button>`;

export const mountLlm = (editor: LlmEditor): void => {
    if (document.getElementById("llm-chat")) return;
    const style = document.createElement("style");
    style.textContent = LLM_CSS;
    document.head.append(style);
    const h = (key: string) => escapeHtml(t(key));
    const panel = document.createElement("aside");
    panel.id = "llm-chat";
    panel.hidden = true;
    panel.setAttribute("aria-label", t("LLM chat"));
    panel.dataset.i18nAriaLabel = "LLM chat";
    panel.innerHTML = `
      <header class="llm-header"><div class="llm-grip" role="button" tabindex="-1" aria-disabled="true" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" title="${h("Move conversation")}" aria-label="${h("Move conversation")}" data-i18n-title="Move conversation" data-i18n-aria-label="Move conversation"><span class="llm-scope" data-scope></span></div>${button("Move to sidebar", icon("M3 4h14v12H3ZM13 4v12M7 7l3 3-3 3"), "data-dock hidden")}${button("New chat", icon("M10 4v12M4 10h12"), "data-new")}${button("Close", CLOSE, "data-close")}</header>
      <div class="llm-messages" role="log" aria-live="polite" aria-label="${h("Conversation")}"></div>
      <form class="llm-compose">
      <div class="llm-context" aria-label="${h("Selected context")}"></div>
      <div class="llm-input"><textarea id="llm-message" rows="3" required aria-label="${h("Message")}" data-i18n-aria-label="Message"></textarea>
      <div class="llm-suggestions" aria-label="${h("References")}"></div>
      <div class="llm-actions"><div class="llm-model"><select id="llm-model" data-model data-placeholder="" aria-label="${h("Model")}" data-i18n-aria-label="Model"></select>${button("API key missing", KEY_MISSING, 'data-llm-settings aria-haspopup="dialog" aria-expanded="false" aria-controls="llm-provider-overlay"')}</div>${button("Cancel", icon("M5 5h10v10H5Z"), "data-cancel hidden")}<button type="submit" class="pbtn" title="${h("Send")}" aria-label="${h("Send")}" data-i18n-title="Send" data-i18n-aria-label="Send">${SEND}</button></div></div>
      <p class="llm-status" data-status role="status"></p></form>`;
    document.body.append(panel);
    const settingsOverlay = document.createElement("section");
    settingsOverlay.id = "llm-provider-overlay";
    settingsOverlay.className = "llm-page llm-settings-overlay";
    settingsOverlay.popover = "auto";
    settingsOverlay.setAttribute("role", "dialog");
    settingsOverlay.setAttribute("aria-label", t("Providers"));
    settingsOverlay.dataset.i18nAriaLabel = "Providers";
    panel.append(settingsOverlay);
    const get = <T extends HTMLElement>(selector: string) => panel.querySelector<T>(selector) as T;
    const model = get<HTMLSelectElement>("[data-model]");
    const keyButton = get<HTMLButtonElement>("[data-llm-settings]");
    const sendButton = get<HTMLButtonElement>('[type="submit"]');
    const compose = get<HTMLFormElement>(".llm-compose");
    const message = get<HTMLTextAreaElement>("#llm-message");
    const status = get<HTMLParagraphElement>("[data-status]");
    const messages = get<HTMLDivElement>(".llm-messages");
    const contextList = get<HTMLDivElement>(".llm-context");
    const suggestions = get<HTMLDivElement>(".llm-suggestions");
    let connections: LlmConnection[] = [];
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
    let catalog: LlmModel[] = [];
    let choices = llmModelChoices(catalog, []);
    let modelsLoaded = false;
    let loadingModels: Promise<void> | undefined;
    const selectedModel = () =>
        choices.find((item) => llmModelKey(item) === model.value) ?? (LLM_MODELS[0] as LlmModel);
    const connection = () => connections.find((item) => item.provider === selectedModel().provider);

    const load = (migrate = false) => {
        try {
            connections = readLlmProviders(localStorage, migrate ? sessionStorage : undefined);
            cacheError = "";
        } catch {
            cacheError = t("Saved providers could not be loaded. Check browser storage.");
        }
    };
    load(true);
    const updateConnections = () => {
        const current = model.value;
        const selected = choices.find((item) => llmModelKey(item) === current);
        choices = llmModelChoices(selected ? [selected, ...catalog] : catalog, connections);
        model.replaceChildren(
            ...choices.map((item) => {
                const option = new Option(
                    `${LLM_PROVIDERS[item.provider].name} · ${item.name}`,
                    llmModelKey(item),
                );
                option.dataset.provider = item.provider;
                option.dataset.keyMissing = String(
                    !connections.some((c) => c.provider === item.provider),
                );
                return option;
            }),
        );
        const preferred =
            current ||
            (connections[0]
                ? llmModelKey({ provider: connections[0].provider, id: connections[0].model })
                : llmModelKey(LLM_MODELS[0] as LlmModel));
        model.value = choices.some((item) => llmModelKey(item) === preferred)
            ? preferred
            : llmModelKey(LLM_MODELS[0] as LlmModel);
        model.disabled = !!controller;
        const ready = !!connection();
        keyButton.innerHTML = ready ? KEY : KEY_MISSING;
        keyButton.dataset.i18nTitle = keyButton.dataset.i18nAriaLabel = ready
            ? "Providers"
            : "API key missing";
        keyButton.title = t(keyButton.dataset.i18nTitle);
        keyButton.setAttribute("aria-label", keyButton.title);
        keyButton.dataset.keyMissing = String(!ready);
        sendButton.disabled = !!controller || !ready;
        for (const card of document.querySelectorAll<HTMLElement>(".llm-provider")) {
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
    const loadModels = () => {
        if (modelsLoaded || loadingModels) return;
        loadingModels = fetchLlmModels()
            .then((items) => {
                catalog = items;
                modelsLoaded = true;
                get(".llm-model input").removeAttribute("aria-description");
                updateConnections();
            })
            .catch(() => {
                get(".llm-model input").setAttribute(
                    "aria-description",
                    t("Model list unavailable. Using local choices."),
                );
            })
            .finally(() => {
                loadingModels = undefined;
            });
    };
    model.addEventListener("docs:picker-open", loadModels);
    const save = (provider: LlmConnection["provider"], apiKey: string, modelId: string) => {
        const old = connection()?.apiKey;
        connections = saveLlmProvider(localStorage, provider, apiKey, modelId);
        if (old !== connection()?.apiKey) controller?.abort();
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
        for (const host of [
            ...document.querySelectorAll<HTMLElement>(".pane-resource .llm-page #llm-providers"),
            settingsOverlay,
        ]) {
            if (host.dataset.mounted) continue;
            host.dataset.mounted = "true";
            host.innerHTML = `<header class="llm-page-header"><h1>LLM</h1>${host === settingsOverlay ? button("Close", CLOSE, "data-settings-close") : button("Open chat", CHAT, 'data-llm-open aria-controls="llm-chat"')}</header><div class="llm-providers">${Object.entries(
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
            for (const card of host.querySelectorAll<HTMLElement>("[data-llm-provider]")) {
                const provider = card.dataset.llmProvider as LlmConnection["provider"];
                const input = card.querySelector<HTMLInputElement>("input") as HTMLInputElement;
                const feedback = card.querySelector<HTMLElement>(".llm-status") as HTMLElement;
                const commit = () => {
                    try {
                        save(
                            provider,
                            input.value,
                            selectedModel().provider === provider
                                ? selectedModel().id
                                : (connections.find((c) => c.provider === provider)?.model ??
                                      LLM_PROVIDERS[provider].model),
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
                (
                    card.querySelector<HTMLButtonElement>("[data-forget]") as HTMLButtonElement
                ).onclick = () => {
                    input.value = "";
                    commit();
                    input.focus();
                };
            }
            host.querySelector<HTMLButtonElement>("[data-settings-close]")?.addEventListener(
                "click",
                () => settingsOverlay.hidePopover(),
            );
            updateConnections();
        }
    };
    const openSettings = () => {
        mountProviders();
        settingsOverlay.showPopover();
        settingsOverlay
            .querySelector<HTMLInputElement>(
                `[data-llm-provider="${selectedModel().provider}"] input`,
            )
            ?.focus();
    };
    keyButton.onclick = openSettings;
    settingsOverlay.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            settingsOverlay.hidePopover();
        }
    });
    settingsOverlay.addEventListener("toggle", () => {
        const visible = settingsOverlay.matches(":popover-open");
        keyButton.setAttribute("aria-expanded", String(visible));
    });
    model.onchange = () => {
        const c = connection();
        if (!c) {
            updateConnections();
            return;
        }
        try {
            save(c.provider, c.apiKey, selectedModel().id);
            status.textContent = "";
        } catch (error) {
            status.textContent = storageError(error);
            status.dataset.error = "true";
        }
    };
    window.addEventListener("storage", (event) => {
        if (event.storageArea !== localStorage || (event.key !== LLM_STORAGE && event.key !== null))
            return;
        const old = connection()?.apiKey;
        load();
        if (old !== connection()?.apiKey) controller?.abort();
        updateConnections();
        status.textContent = cacheError;
    });
    updateConnections();
    mountSelectPickers(t, [model], {
        minWidth: 320,
        onAction: openSettings,
        renderOption: (item, option) => {
            item.classList.add("llm-model-option");
            const label = document.createElement("span");
            label.textContent = option.text;
            item.replaceChildren(label);
            const missing = option.dataset.keyMissing === "true";
            const state = document.createElement("span");
            state.className = "llm-model-key";
            state.dataset.pickerAction = "";
            state.dataset.keyMissing = String(missing);
            state.innerHTML = missing ? KEY_MISSING : KEY;
            state.title = t(missing ? "API key missing" : "Providers");
            state.setAttribute("aria-hidden", "true");
            item.setAttribute(
                "aria-description",
                `${state.title}. ${t("Enter to select; Ctrl+Enter to configure")}`,
            );
            item.append(state);
        },
    });
    get(".llm-model").onclick = (event) => {
        if (event.target !== event.currentTarget) return;
        const input = get<HTMLInputElement>(".llm-model input");
        input.focus();
        input.click();
    };

    const showContext = () => {
        contextList.replaceChildren();
        for (const item of referenced) {
            const row = document.createElement("div"),
                details = document.createElement("details"),
                summary = document.createElement("summary"),
                code = document.createElement("pre");
            summary.textContent = `${item.label} · ${item.content.length.toLocaleString()} ${t("characters")}`;
            code.textContent = item.content;
            details.append(summary, code);
            row.append(details);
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
        loadModels();
        message.focus();
    };
    get("[data-close]").onclick = () => {
        if (settingsOverlay.matches(":popover-open")) settingsOverlay.hidePopover();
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
        llmPrompt(text, contexts);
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
        let selectedConnection = connection();
        if (!selectedConnection) {
            openSettings();
            return;
        }
        try {
            selectedConnection = parseLlmConnection({
                ...selectedConnection,
                model: selectedModel().id,
            });
            save(selectedConnection.provider, selectedConnection.apiKey, selectedConnection.model);
        } catch (error) {
            status.textContent = storageError(error);
            status.dataset.error = "true";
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
            ...compose.querySelectorAll<
                HTMLButtonElement | HTMLTextAreaElement | HTMLSelectElement | HTMLInputElement
            >("button, textarea, select, input"),
        ];
        for (const control of controls)
            control.disabled =
                !control.hasAttribute("data-cancel") && !control.hasAttribute("data-llm-settings");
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
            const contexts = refs.filter((c) => c.label !== activeScope?.label);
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
        loadModels();
        message.focus();
    };
    document.addEventListener("docs:llm-context", (event) => {
        const detail = (event as CustomEvent<{ context: LlmSelection; anchor: HTMLElement }>)
            .detail;
        if (detail?.anchor && detail.context) prompt(detail.anchor, detail.context);
    });
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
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
            ".preview-pane.active .section-fold, .preview-pane.active .codeblk-head, .preview-pane.active article:not(.git-page) summary, .preview-pane.active .doc-title, .preview-pane.active [data-toc-target], .preview-pane.active .resource-download-tools, .preview-pane.active .res-file-page > h1, #nav-docs .nav-row",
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
