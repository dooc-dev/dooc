import { LLM_PROVIDERS, type LlmConnection } from "./llm.js";

export interface LlmModel {
    provider: LlmConnection["provider"];
    id: string;
    name: string;
}

const nativeModels = {
    openai: [LLM_PROVIDERS.openai.model, "gpt-4.1-mini", "gpt-4.1", "gpt-4.1-nano"],
    anthropic: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
    gemini: [
        LLM_PROVIDERS.gemini.model,
        "gemini-4-hydrogen",
        "gemini-4-carbon",
        "gemini-4-neon",
        "gemini-4-argon",
    ],
    openrouter: ["openrouter/auto"],
};

export const LLM_MODELS: LlmModel[] = Object.entries(nativeModels).flatMap(([provider, ids]) =>
    ids.map((id) => ({ provider: provider as LlmModel["provider"], id, name: id })),
);

export const llmModelKey = (model: Pick<LlmModel, "provider" | "id">): string =>
    `${model.provider}:${model.id}`;

export const llmModelChoices = (catalog: LlmModel[], saved: LlmConnection[]): LlmModel[] => {
    const choices = new Map(
        [...LLM_MODELS, ...catalog].map((model) => [llmModelKey(model), model]),
    );
    for (const connection of saved) {
        const model = {
            provider: connection.provider,
            id: connection.model,
            name: connection.model,
        };
        if (!choices.has(llmModelKey(model))) choices.set(llmModelKey(model), model);
    }
    return [...choices.values()].sort(
        (a, b) =>
            LLM_PROVIDERS[a.provider].name.localeCompare(LLM_PROVIDERS[b.provider].name) ||
            a.name.localeCompare(b.name),
    );
};

/** This public catalog request never accepts credentials or conversation data. */
export const fetchLlmModels = async (request: typeof fetch = fetch): Promise<LlmModel[]> => {
    const response = await request("https://openrouter.ai/api/v1/models", {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error("Model list unavailable.");
    }
    const reader = response.body.getReader(),
        decoder = new TextDecoder();
    let text = "",
        bytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.length;
            if (bytes > 8_000_000) throw new Error("Model list is too large.");
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        await reader.cancel();
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (
        !data ||
        typeof data !== "object" ||
        !("data" in data) ||
        !Array.isArray(data.data) ||
        data.data.length > 5000
    )
        throw new Error("Invalid model list.");
    const models: LlmModel[] = [];
    for (const entry of data.data) {
        if (
            !entry ||
            typeof entry !== "object" ||
            typeof entry.id !== "string" ||
            !/^[\w./:-]{1,200}$/.test(entry.id) ||
            typeof entry.name !== "string" ||
            !entry.name.trim() ||
            entry.name.length > 200 ||
            !Array.isArray(entry.architecture?.input_modalities) ||
            !entry.architecture.input_modalities.includes("text") ||
            !Array.isArray(entry.architecture?.output_modalities) ||
            !entry.architecture.output_modalities.includes("text") ||
            !Array.isArray(entry.supported_parameters) ||
            !entry.supported_parameters.includes("tools") ||
            (entry.endpoints !== undefined &&
                (!Array.isArray(entry.endpoints) ||
                    !entry.endpoints.includes("/api/v1/chat/completions")))
        )
            continue;
        models.push({ provider: "openrouter", id: entry.id, name: entry.name });
    }
    if (!models.length) throw new Error("Invalid model list.");
    return models;
};
