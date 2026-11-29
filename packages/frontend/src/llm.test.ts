import { describe, expect, it, vi } from "vitest";
import {
    LLM_MAX_CHARS,
    LLM_PROVIDERS,
    type LlmConnection,
    llmLines,
    llmPrompt,
    llmReferences,
    parseLlmConnection,
    requestLlm,
} from "./llm.js";

const connection = (provider: LlmConnection["provider"] = "openrouter"): LlmConnection => ({
    id: "test",
    name: "Review",
    provider,
    endpoint: LLM_PROVIDERS[provider].endpoint,
    model: "test-model",
    apiKey: "private-test-key",
    injectKey: true,
});
const messages = [{ role: "user" as const, content: "Review the selected paragraph." }];
const reply = () => Response.json({ choices: [{ message: { content: "Reviewed." } }] });

describe("LLM context", () => {
    it("recognizes line ranges, workspace files with spaces, and named skills without treating URLs or email as attachments", () => {
        expect(
            llmReferences(
                'Review @L36 @L40-L48 /icons/info.svg /"notes/my file.md" $review-docs https://example.com/a person@L36.test',
            ),
        ).toEqual([
            { kind: "lines", start: 36, end: 36 },
            { kind: "lines", start: 40, end: 48 },
            { kind: "file", name: "icons/info.svg" },
            { kind: "file", name: "notes/my file.md" },
            { kind: "skill", name: "review-docs" },
        ]);
    });
    it.each([
        "@L0",
        "@L5-L2",
        "@Labc",
        "@L9007199254740992",
        "/../secret",
        "/a/../../secret",
        "//host/file",
        "/C:/secret",
    ])("rejects invalid scope %s", (text) => {
        expect(() => llmReferences(text)).toThrow();
    });
    it("selects exactly the current buffer's lines and rejects missing lines", () => {
        const source = { label: "draft.md", content: "first\r\nunsaved\r\nlast" };
        expect(llmLines(source, 2, 2)).toEqual({ label: "draft.md @L2", content: "unsaved" });
        expect(llmLines(source, 2, 3).content).toBe("unsaved\nlast");
        expect(() => llmLines(source, 2, 4)).toThrow("do not exist");
        expect(llmPrompt("Review", [])).toBe("Review");
        expect(llmPrompt("Review", [llmLines(source, 2, 2)])).not.toContain("first");
    });
    it("bounds attachment count and size without silently truncating source", () => {
        expect(() => llmReferences(Array(17).fill("@L1").join(" "))).toThrow("16");
        expect(() =>
            llmPrompt("Review", [{ label: "large", content: "x".repeat(LLM_MAX_CHARS) }]),
        ).toThrow("too large");
        expect(() => llmPrompt(" ", [])).toThrow("message");
    });
});

describe("LLM provider boundary", () => {
    it.each([
        "http://example.com/chat",
        "https://user:password@example.com/chat",
        "https://example.com/chat?key=secret",
        "https://example.com/chat#token",
        "file:///tmp/chat",
        "javascript:alert(1)",
    ])("rejects unsafe custom endpoint %s", (endpoint) => {
        expect(() =>
            parseLlmConnection({ ...connection(), provider: "custom", endpoint }),
        ).toThrow();
    });
    it("pins built-in destinations and accepts explicitly configured loopback APIs", () => {
        expect(() =>
            parseLlmConnection({ ...connection(), endpoint: "https://other.test/chat" }),
        ).toThrow();
        expect(
            parseLlmConnection({
                ...connection(),
                provider: "custom",
                endpoint: "http://localhost:11434/v1/chat/completions",
            }).endpoint,
        ).toContain("localhost");
        expect(() =>
            parseLlmConnection({ ...connection(), apiKey: "key\r\nHeader: injected" }),
        ).toThrow();
    });
    it.each([
        "openrouter",
        "openai",
        "gemini",
    ] as const)("sends only the selected %s key to its fixed endpoint", async (provider) => {
        const request = vi.fn<typeof fetch>().mockResolvedValue(reply());
        expect(
            await requestLlm(connection(provider), messages, new AbortController().signal, request),
        ).toBe("Reviewed.");
        const [url, options] = request.mock.calls[0] ?? [];
        expect(url).toBe(LLM_PROVIDERS[provider].endpoint);
        expect(options).toMatchObject({
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
            headers: { Authorization: "Bearer private-test-key" },
        });
        expect(options?.body).not.toContain("private-test-key");
        expect(JSON.parse(String(options?.body)).messages).toEqual(messages);
    });
    it("uses Anthropic authentication and joins text blocks only", async () => {
        const request = vi.fn<typeof fetch>().mockResolvedValue(
            Response.json({
                content: [
                    { type: "thinking", thinking: "hidden" },
                    { type: "text", text: "Hello" },
                    { type: "text", text: "world" },
                ],
            }),
        );
        expect(
            await requestLlm(
                connection("anthropic"),
                messages,
                new AbortController().signal,
                request,
            ),
        ).toBe("Hello\nworld");
        const options = request.mock.calls[0]?.[1];
        expect(options?.headers).toMatchObject({
            "x-api-key": "private-test-key",
            "anthropic-version": "2023-06-01",
        });
        expect(options?.headers).not.toHaveProperty("Authorization");
        expect(JSON.parse(String(options?.body)).max_tokens).toBe(4096);
    });
    it("never injects a disabled key and blocks authenticated presets before sending", async () => {
        const request = vi.fn<typeof fetch>().mockImplementation(async () => reply());
        await expect(
            requestLlm(
                { ...connection(), injectKey: false },
                messages,
                new AbortController().signal,
                request,
            ),
        ).rejects.toThrow("Enable API key");
        expect(request).not.toHaveBeenCalled();
        await requestLlm(
            {
                ...connection(),
                provider: "custom",
                endpoint: "https://custom.test/chat",
                injectKey: false,
            },
            messages,
            new AbortController().signal,
            request,
        );
        expect(request.mock.calls[0]?.[1]?.headers).toEqual({ "Content-Type": "application/json" });
    });
    it("does not echo provider error bodies or malformed JSON into the UI", async () => {
        for (const response of [
            new Response("secret-key", { status: 403 }),
            new Response("secret-key"),
        ]) {
            const request = vi.fn<typeof fetch>().mockResolvedValue(response);
            await expect(
                requestLlm(connection(), messages, new AbortController().signal, request),
            ).rejects.not.toThrow("secret-key");
        }
    });
    it("bounds responses and rejects missing text", async () => {
        for (const [response, error] of [
            [new Response("x".repeat(2_000_001)), "too large"],
            [Response.json({ choices: [] }), "no text"],
        ] as const) {
            await expect(
                requestLlm(
                    connection(),
                    messages,
                    new AbortController().signal,
                    vi.fn<typeof fetch>().mockResolvedValue(response),
                ),
            ).rejects.toThrow(error);
        }
    });
    it("does not call providers after cancellation or with an oversized conversation", async () => {
        const request = vi.fn<typeof fetch>(),
            controller = new AbortController();
        controller.abort();
        await expect(
            requestLlm(connection(), messages, controller.signal, request),
        ).rejects.toThrow();
        await expect(
            requestLlm(
                connection(),
                [{ role: "user", content: "x".repeat(LLM_MAX_CHARS + 1) }],
                new AbortController().signal,
                request,
            ),
        ).rejects.toThrow("Conversation is too large");
        expect(request).not.toHaveBeenCalled();
    });
});
