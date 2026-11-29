import { LLM_PROVIDERS, type LlmConnection, parseLlmConnection } from "./llm.js";

export const LLM_STORAGE = "dooc:llm-providers";
type Cache = Pick<Storage, "getItem" | "setItem">;

export const readLlmProviders = (cache: Cache, legacy?: Cache): LlmConnection[] => {
    const saved = cache.getItem(LLM_STORAGE);
    if (saved !== null) {
        const values: unknown = JSON.parse(saved);
        if (!Array.isArray(values) || values.length > Object.keys(LLM_PROVIDERS).length)
            throw new Error("Invalid saved providers.");
        const connections = values.map(parseLlmConnection);
        if (new Set(connections.map((c) => c.provider)).size !== connections.length)
            throw new Error("Invalid saved providers.");
        return connections;
    }
    const old = legacy?.getItem("dooc:llm-connections");
    if (!old) return [];
    const values: unknown = JSON.parse(old);
    if (!Array.isArray(values)) throw new Error("Invalid saved providers.");
    const migrated = new Map<string, LlmConnection>();
    for (const value of values.slice(0, 20)) {
        try {
            const c = parseLlmConnection(value);
            if (value.injectKey === true && value.endpoint === LLM_PROVIDERS[c.provider].endpoint)
                migrated.set(c.provider, c);
        } catch {
            // Keep unsupported legacy connections in their original tab cache.
        }
    }
    const connections = [...migrated.values()];
    cache.setItem(LLM_STORAGE, JSON.stringify(connections));
    return connections;
};

export const saveLlmProvider = (
    cache: Cache,
    provider: LlmConnection["provider"],
    apiKey: string,
    model: string,
): LlmConnection[] => {
    const connections = readLlmProviders(cache).filter((c) => c.provider !== provider);
    if (apiKey.trim()) connections.push(parseLlmConnection({ provider, apiKey, model }));
    cache.setItem(LLM_STORAGE, JSON.stringify(connections));
    return connections;
};
