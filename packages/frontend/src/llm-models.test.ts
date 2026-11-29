import { expect, it, vi } from "vitest";
import { fetchLlmModels, llmModelChoices, llmModelKey } from "./llm-models.js";

const entry = {
    id: "example/chat",
    name: "Example Chat",
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    supported_parameters: ["tools"],
    endpoints: ["/api/v1/chat/completions"],
};

it("loads the public catalog without credentials, a referrer, or conversation data", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [entry] }));
    expect(await fetchLlmModels(request)).toEqual([
        { provider: "openrouter", id: "example/chat", name: "Example Chat" },
    ]);
    expect(request).toHaveBeenCalledWith("https://openrouter.ai/api/v1/models", {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: expect.any(AbortSignal),
    });
});

it("keeps text models with tools and skips malformed or incompatible entries", async () => {
    const data = [
        null,
        { ...entry, id: "<unsafe>" },
        { ...entry, name: " " },
        { ...entry, architecture: { input_modalities: "text", output_modalities: ["text"] } },
        { ...entry, architecture: { input_modalities: ["text"], output_modalities: ["image"] } },
        { ...entry, supported_parameters: [] },
        { ...entry, endpoints: ["/api/v1/batch"] },
        entry,
        { ...entry, id: "example/legacy", endpoints: undefined },
    ];
    const models = await fetchLlmModels(async () => Response.json({ data }));
    expect(models.map((model) => model.id)).toEqual(["example/chat", "example/legacy"]);
});

it.each([
    {},
    { data: [] },
    { data: Array(5001).fill(entry) },
])("rejects empty, malformed, or excessive catalogs", async (data) => {
    await expect(fetchLlmModels(async () => Response.json(data))).rejects.toThrow(
        "Invalid model list.",
    );
});

it("bounds streamed catalog size and rejects unsuccessful requests", async () => {
    await expect(
        fetchLlmModels(async () => new Response(new Uint8Array(8_000_001))),
    ).rejects.toThrow("Model list is too large.");
    await expect(
        fetchLlmModels(async () => new Response("Access denied", { status: 401 })),
    ).rejects.toThrow("Model list unavailable.");
});

it("offers every provider without keys and preserves saved custom models without duplicates", () => {
    expect(new Set(llmModelChoices([], []).map((model) => model.provider))).toEqual(
        new Set(["openai", "anthropic", "gemini", "openrouter"]),
    );
    const models = llmModelChoices(
        [{ provider: "openrouter", id: "example/chat", name: "Example Chat" }],
        [
            { provider: "openrouter", model: "example/chat", apiKey: "local-key" },
            { provider: "openai", model: "custom/model", apiKey: "another-key" },
        ],
    );
    const keys = models.map(llmModelKey);
    expect(keys).toContain("openai:custom/model");
    expect(keys.filter((key) => key === "openrouter:example/chat")).toHaveLength(1);
    expect(models.find((model) => model.id === "example/chat")?.name).toBe("Example Chat");
    expect(JSON.stringify(models)).not.toContain("local-key");
});
