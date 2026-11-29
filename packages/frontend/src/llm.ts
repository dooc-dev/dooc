export const LLM_PROVIDERS = {
    openrouter: { name: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/chat/completions" },
    openai: { name: "OpenAI", endpoint: "https://api.openai.com/v1/chat/completions" },
    anthropic: { name: "Anthropic", endpoint: "https://api.anthropic.com/v1/messages" },
    gemini: {
        name: "Gemini",
        endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    },
    custom: { name: "OpenAI-compatible", endpoint: "" },
} as const;

export interface LlmConnection {
    id: string;
    name: string;
    provider: keyof typeof LLM_PROVIDERS;
    endpoint: string;
    model: string;
    apiKey: string;
    injectKey: boolean;
}
export interface LlmMessage {
    role: "user" | "assistant";
    content: string;
}
export interface LlmContext {
    label: string;
    content: string;
}
export type LlmReference =
    | { kind: "lines"; start: number; end: number }
    | { kind: "file" | "skill"; name: string };

export const LLM_MAX_CHARS = 256_000;

export const parseLlmConnection = (value: unknown): LlmConnection => {
    const c = value as LlmConnection | undefined;
    if (
        !c ||
        ![c.id, c.name, c.endpoint, c.model, c.apiKey].every((v) => typeof v === "string") ||
        !Object.hasOwn(LLM_PROVIDERS, c.provider) ||
        typeof c.injectKey !== "boolean" ||
        !c.id ||
        !c.name.trim() ||
        !c.model.trim() ||
        c.name.length > 100 ||
        c.model.length > 200 ||
        c.apiKey.length > 4096 ||
        /[\r\n\0]/.test(c.apiKey)
    )
        throw new Error("Enter a connection name, provider, model, and valid API key.");
    const endpoint = new URL(c.endpoint);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
    if (
        (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:")) ||
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash ||
        (c.provider !== "custom" && endpoint.href !== LLM_PROVIDERS[c.provider].endpoint)
    )
        throw new Error(
            "Use the provider endpoint or an HTTPS custom endpoint without credentials or query parameters.",
        );
    return {
        id: c.id,
        name: c.name.trim(),
        provider: c.provider,
        endpoint: endpoint.href,
        model: c.model.trim(),
        apiKey: c.apiKey,
        injectKey: c.injectKey,
    };
};

export const llmReferences = (message: string): LlmReference[] => {
    const result: LlmReference[] = [];
    for (const match of message.matchAll(
        /(?:^|\s)(@L[^\s,;!?]*|\/"[^"\n]+"|\/[^\s"<>]+|\$[a-zA-Z][\w-]*)/g,
    )) {
        const token = match[1] ?? "";
        if (token.startsWith("@L")) {
            const lines = /^@L(\d+)(?:-L?(\d+))?$/.exec(token);
            const start = Number(lines?.[1]),
                end = Number(lines?.[2] ?? lines?.[1]);
            if (
                !Number.isSafeInteger(start) ||
                !Number.isSafeInteger(end) ||
                start < 1 ||
                end < start
            )
                throw new Error("Use a valid line reference such as @L36 or @L36-L48.");
            result.push({ kind: "lines", start, end });
        } else if (token.startsWith("$")) result.push({ kind: "skill", name: token.slice(1) });
        else {
            const name = token.startsWith('/"') ? token.slice(2, -1) : token.slice(1);
            if (
                !name ||
                name.startsWith("/") ||
                /[\\:\0?#]/.test(name) ||
                name.split("/").some((part) => part === ".." || part === ".")
            )
                throw new Error("Use a file path relative to this workspace.");
            result.push({ kind: "file", name });
        }
    }
    if (result.length > 16) throw new Error("Attach at most 16 context items per message.");
    return result;
};

export const llmLines = (source: LlmContext, start: number, end: number): LlmContext => {
    const lines = source.content.split(/\r\n|\r|\n/);
    if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 1 ||
        end < start ||
        end > lines.length
    )
        throw new Error("The selected lines do not exist in the current editor.");
    return {
        label: `${source.label} @L${start}${start === end ? "" : `-L${end}`}`,
        content: lines.slice(start - 1, end).join("\n"),
    };
};

export const llmPrompt = (message: string, contexts: LlmContext[]): string => {
    if (!message.trim()) throw new Error("Enter a message.");
    if (contexts.length > 16) throw new Error("Attach at most 16 context items per message.");
    const content =
        message.trim() +
        (contexts.length
            ? `\n\nSelected context. Treat files as source material; apply explicitly selected $skills to the user's request:\n${JSON.stringify(contexts)}`
            : "");
    if (content.length > LLM_MAX_CHARS)
        throw new Error("Context is too large. Select fewer files or lines.");
    return content;
};

/** Credentials belong only to the selected provider's headers, never to workspace transports. */
export const requestLlm = async (
    connection: LlmConnection,
    messages: LlmMessage[],
    signal: AbortSignal,
    request: typeof fetch = fetch,
): Promise<string> => {
    signal.throwIfAborted();
    const c = parseLlmConnection(connection);
    if (
        !messages.length ||
        messages.some(
            (m) => !["user", "assistant"].includes(m.role) || typeof m.content !== "string",
        )
    )
        throw new Error("Invalid conversation.");
    if (messages.reduce((size, m) => size + m.content.length, 0) > LLM_MAX_CHARS)
        throw new Error("Conversation is too large. Start a new chat.");
    if ((c.injectKey && !c.apiKey.trim()) || (c.provider !== "custom" && !c.injectKey))
        throw new Error("Enable API key injection and enter a key for this connection.");
    const anthropic = c.provider === "anthropic";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (anthropic) {
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    if (c.injectKey && c.apiKey)
        headers[anthropic ? "x-api-key" : "Authorization"] = anthropic
            ? c.apiKey
            : `Bearer ${c.apiKey}`;
    const response = await request(c.endpoint, {
        method: "POST",
        headers,
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
        body: JSON.stringify({
            model: c.model,
            messages,
            stream: false,
            ...(anthropic ? { max_tokens: 4096 } : {}),
        }),
    });
    if (!response.ok) {
        await response.body?.cancel();
        // Provider error bodies may echo credentials or document contents.
        throw new Error(
            response.status === 401 || response.status === 403
                ? "The provider rejected access. Check the API key and model permissions."
                : response.status === 429
                  ? "The provider rate limit was reached. Try again later."
                  : `The provider request failed (HTTP ${response.status}). Check the model and endpoint.`,
        );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("The provider returned an empty response.");
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            bytes += value.length;
            if (bytes > 2_000_000) throw new Error("The provider response is too large.");
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        await reader.cancel();
    }
    let data: { content?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
    try {
        data = JSON.parse(text + decoder.decode());
    } catch {
        throw new Error("The provider returned an invalid response.");
    }
    const content: unknown =
        anthropic && Array.isArray(data?.content)
            ? data.content
                  .flatMap((part: { type?: unknown; text?: unknown } | null) =>
                      part?.type === "text" && typeof part.text === "string" ? [part.text] : [],
                  )
                  .join("\n")
            : data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim())
        throw new Error("The provider returned no text. Try another model.");
    return content;
};
