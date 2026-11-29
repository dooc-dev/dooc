import { describe, expect, it } from "vitest";
import { LLM_PROVIDERS } from "./llm.js";
import { LLM_STORAGE, readLlmProviders, saveLlmProvider } from "./llm-store.js";

const cache = () => {
    const data = new Map<string, string>();
    return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => {
            data.set(key, value);
        },
    };
};

describe("browser-only provider cache", () => {
    it("saves and removes keys without losing providers written by another tab", () => {
        const storage = cache();
        expect(readLlmProviders(storage)).toEqual([]);
        saveLlmProvider(storage, "openai", "first-key", "model-a");
        saveLlmProvider(storage, "anthropic", "second-key", "model-b");
        expect(saveLlmProvider(storage, "openai", " ", "model-a")).toEqual([
            { provider: "anthropic", apiKey: "second-key", model: "model-b" },
        ]);
        expect(storage.getItem(LLM_STORAGE)).not.toContain("first-key");
    });
    it("migrates trusted enabled presets once and retains unsupported legacy data", () => {
        const storage = cache(),
            legacy = cache();
        const old = {
            provider: "openai",
            apiKey: "old-key",
            model: "chosen-model",
            endpoint: LLM_PROVIDERS.openai.endpoint,
            injectKey: true,
        };
        const values = JSON.stringify([
            old,
            { ...old, provider: "custom", endpoint: "https://custom.test" },
            {
                ...old,
                provider: "gemini",
                endpoint: LLM_PROVIDERS.gemini.endpoint,
                injectKey: false,
            },
            { ...old, endpoint: "https://other.test", apiKey: "untrusted" },
        ]);
        legacy.setItem("dooc:llm-connections", values);
        expect(readLlmProviders(storage, legacy)).toEqual([
            { provider: "openai", apiKey: "old-key", model: "chosen-model" },
        ]);
        expect(legacy.getItem("dooc:llm-connections")).toBe(values);
        saveLlmProvider(storage, "openai", "", "chosen-model");
        expect(readLlmProviders(storage, legacy)).toEqual([]);
    });
    it("rejects corrupt caches without overwriting credentials", () => {
        for (const value of [
            "not json",
            "{}",
            '[{"provider":"custom"}]',
            JSON.stringify(Array(2).fill({ provider: "openai", apiKey: "key", model: "model" })),
        ]) {
            const storage = cache();
            storage.setItem(LLM_STORAGE, value);
            expect(() => saveLlmProvider(storage, "openai", "replacement", "model")).toThrow();
            expect(storage.getItem(LLM_STORAGE)).toBe(value);
        }
    });
    it("does not report a save when browser storage is unavailable", () => {
        const storage = {
            ...cache(),
            setItem: () => {
                throw new Error("Quota exceeded");
            },
        };
        expect(() => saveLlmProvider(storage, "openai", "key", "model")).toThrow("Quota exceeded");
        expect(readLlmProviders(storage)).toEqual([]);
    });
});
