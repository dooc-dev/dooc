import { describe, expect, it, vi } from "vitest";
import {
    LLM_MAX_CHARS,
    LLM_PROVIDERS,
    type LlmConnection,
    type LlmMessage,
    llmLines,
    llmPrompt,
    llmReferences,
    parseLlmConnection,
    requestLlm,
} from "./llm.js";

const connection = (provider: LlmConnection["provider"] = "openrouter"): LlmConnection => ({
    provider,
    model: "test-model",
    apiKey: "private-test-key",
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
        { provider: "custom" },
        { provider: "__proto__" },
        { provider: {} },
        { apiKey: "" },
        { apiKey: "key\r\nHeader: injected" },
        { model: " " },
        { apiKey: "x".repeat(4097) },
    ])("rejects invalid credentials before any request: %j", async (value) => {
        const request = vi.fn<typeof fetch>();
        expect(() => parseLlmConnection({ ...connection(), ...value })).toThrow();
        await expect(
            requestLlm(
                { ...connection(), ...value } as LlmConnection,
                messages,
                new AbortController().signal,
                request,
            ),
        ).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
    });
    it("uses the catalog endpoint even when stored data supplies another destination", async () => {
        const request = vi.fn<typeof fetch>().mockResolvedValue(reply());
        const untrusted = { ...connection(), endpoint: "https://other.test/chat", name: "Unused" };
        await requestLlm(untrusted, messages, new AbortController().signal, request);
        expect(request.mock.calls[0]?.[0]).toBe(LLM_PROVIDERS.openrouter.endpoint);
        expect(parseLlmConnection(untrusted)).toEqual(connection());
    });
    it.each([
        "openrouter",
        "openai",
        "gemini",
    ] as const)("sends only the selected %s key to its fixed endpoint", async (provider) => {
        const request = vi.fn<typeof fetch>().mockResolvedValue(reply());
        expect(
            await requestLlm(connection(provider), messages, new AbortController().signal, request),
        ).toMatchObject({ role: "assistant", content: "Reviewed." });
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
        ).toMatchObject({ role: "assistant", content: "Hello\nworld" });
        const options = request.mock.calls[0]?.[1];
        expect(options?.headers).toMatchObject({
            "x-api-key": "private-test-key",
            "anthropic-version": "2023-06-01",
        });
        expect(options?.headers).not.toHaveProperty("Authorization");
        expect(JSON.parse(String(options?.body)).max_tokens).toBe(4096);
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
    it("accepts text responses with an explicitly empty tool list", async () => {
        const request = vi.fn<typeof fetch>().mockResolvedValue(
            Response.json({
                choices: [{ message: { content: "Reviewed.", tool_calls: null } }],
            }),
        );
        await expect(
            requestLlm(connection(), messages, new AbortController().signal, request),
        ).resolves.toMatchObject({ content: "Reviewed." });
    });
    it("keeps tool IDs and provider metadata while excluding local activity fields", async () => {
        const call = {
            id: "read-1",
            type: "function" as const,
            function: { name: "read_section", arguments: "{}" },
            extra_content: { google: { thought_signature: "signature" } },
        };
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                Response.json({ choices: [{ message: { tool_calls: [call] } }] }),
            )
            .mockResolvedValueOnce(reply());
        const signal = new AbortController().signal;
        const answer = await requestLlm(connection("gemini"), messages, signal, request, "write");
        expect(answer.tool_calls).toEqual([call]);
        await requestLlm(
            connection("gemini"),
            [
                ...messages,
                answer,
                {
                    role: "tool",
                    tool_call_id: "read-1",
                    content: "Section text",
                    action: "read_section",
                },
            ],
            signal,
            request,
            "write",
        );
        const body = JSON.parse(String(request.mock.calls[1]?.[1]?.body));
        expect(body.messages[2].tool_calls).toEqual([call]);
        expect(body.messages[3]).toEqual({
            role: "tool",
            content: "Section text",
            tool_call_id: "read-1",
        });
        expect(
            body.tools.map((tool: { function: { name: string } }) => tool.function.name),
        ).toEqual(["read_section", "write_section"]);
    });
    it("preserves Anthropic blocks and groups tool results into one user turn", async () => {
        const blocks = [
            { type: "thinking", thinking: "Private reasoning", signature: "signature" },
            { type: "tool_use", id: "a", name: "read_section", input: {} },
            { type: "tool_use", id: "b", name: "read_section", input: {} },
        ];
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(Response.json({ content: blocks }))
            .mockResolvedValueOnce(Response.json({ content: [{ type: "text", text: "Read." }] }));
        const signal = new AbortController().signal;
        const answer = await requestLlm(connection("anthropic"), messages, signal, request, "read");
        expect(answer.content).toBe("");
        const results: LlmMessage[] = [
            { role: "tool", tool_call_id: "a", content: "Source" },
            { role: "tool", tool_call_id: "b", content: "Unavailable", error: true },
        ];
        await requestLlm(
            connection("anthropic"),
            [...messages, answer, ...results],
            signal,
            request,
            "read",
        );
        const body = JSON.parse(String(request.mock.calls[1]?.[1]?.body));
        expect(body.messages[1]).toEqual({ role: "assistant", content: blocks });
        expect(body.messages[2]).toEqual({
            role: "user",
            content: [
                { type: "tool_result", tool_use_id: "a", content: "Source" },
                { type: "tool_result", tool_use_id: "b", content: "Unavailable", is_error: true },
            ],
        });
        expect(body.tools).toHaveLength(1);
        expect(body.tools[0]).toMatchObject({
            name: "read_section",
            input_schema: { type: "object" },
        });
    });
    it("rejects malformed or duplicate tool calls before any action", async () => {
        const call = {
            id: "a",
            type: "function",
            function: { name: "read_section", arguments: "{}" },
        };
        for (const calls of [
            [call, call],
            [{ ...call, id: "" }],
            [{ ...call, function: null }],
            "invalid",
        ]) {
            const request = vi
                .fn<typeof fetch>()
                .mockResolvedValue(
                    Response.json({ choices: [{ message: { tool_calls: calls } }] }),
                );
            await expect(
                requestLlm(connection(), messages, new AbortController().signal, request, "write"),
            ).rejects.toThrow("invalid tool calls");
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
