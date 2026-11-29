import { describe, expect, it, vi } from "vitest";
import { LLM_MAX_CHARS, type LlmMessage } from "./llm.js";
import { type LlmScope, runLlmAgent } from "./llm-agent.js";

const connection = { provider: "openrouter" as const, model: "test", apiKey: "private-test-key" };
const call = (name: string, args: unknown = {}, id = name) => ({
    id,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
});
const reply = (tool_calls?: unknown[], content = "") =>
    Response.json({ choices: [{ message: { content, tool_calls } }] });
const history = (): LlmMessage[] => [{ role: "user", content: "Update this section." }];

describe("Section agent", () => {
    it("reads, edits, and continues with ordered tool outcomes in the same conversation", async () => {
        let content = "## Heading\nOld paragraph.";
        const scope: LlmScope = {
            label: "guide.md @L3-L4",
            read: () => content,
            write: (text) => {
                content = text;
            },
        };
        const updated = "## Heading\nNew paragraph.";
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(reply([call("read_section")], "I will read the section."))
            .mockResolvedValueOnce(reply([call("write_section", { content: updated })]))
            .mockResolvedValueOnce(reply(undefined, "Updated the paragraph."));
        const conversation = history(),
            visible: LlmMessage[] = [];
        await runLlmAgent(
            connection,
            conversation,
            scope,
            new AbortController().signal,
            (message) => visible.push(message),
            request,
        );
        expect(content).toBe(updated);
        expect(conversation.map((message) => message.role)).toEqual([
            "user",
            "assistant",
            "tool",
            "assistant",
            "tool",
            "assistant",
        ]);
        expect(visible.map((message) => message.action ?? message.content)).toEqual([
            "I will read the section.",
            "read_section",
            "write_section",
            "Updated the paragraph.",
        ]);
        const sent = JSON.parse(String(request.mock.calls[2]?.[1]?.body));
        expect(JSON.parse(sent.messages.at(-1).content)).toEqual({ updated: scope.label });
        expect(JSON.parse(sent.messages[3].content).content).toBe("## Heading\nOld paragraph.");
    });

    it.each([
        [call("write_section", { content: "New" }), "Read the section"],
        [call("write_section", { content: "New", file: "outside.md" }), "Invalid section action"],
        [call("read_section", { file: "outside.md" }), "Invalid section action"],
        [call("delete_file"), "Invalid section action"],
        [
            { ...call("write_section"), function: { name: "write_section", arguments: "{" } },
            "Invalid section action",
        ],
    ])("rejects invalid actions without editing the source (%#)", async (action, error) => {
        const write = vi.fn(),
            conversation = history();
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(reply([action]))
            .mockResolvedValueOnce(reply(undefined, "Cannot edit."));
        await runLlmAgent(
            connection,
            conversation,
            { label: "guide.md", read: () => "Old", write },
            new AbortController().signal,
            () => {},
            request,
        );
        expect(write).not.toHaveBeenCalled();
        expect(conversation[2]).toMatchObject({ role: "tool", error: true });
        expect(conversation[2]?.content).toContain(error);
    });

    it("reports read-only and stale-source failures to the agent instead of claiming a write", async () => {
        for (const scope of [
            { label: "guide.md", read: () => "Old" },
            {
                label: "guide.md",
                read: () => "Old",
                write: () => {
                    throw new Error("The source changed.");
                },
            },
        ]) {
            const request = vi
                .fn<typeof fetch>()
                .mockResolvedValueOnce(
                    reply([call("read_section"), call("write_section", { content: "New" })]),
                )
                .mockResolvedValueOnce(reply(undefined, "No edit was applied."));
            const conversation = history();
            await runLlmAgent(
                connection,
                conversation,
                scope,
                new AbortController().signal,
                () => {},
                request,
            );
            expect(conversation[3]).toMatchObject({ role: "tool", error: true });
            expect(conversation[3]?.content).toMatch(/read-only|source changed/);
        }
    });

    it("rejects oversized edits before writing", async () => {
        const write = vi.fn(),
            conversation = history();
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                reply([
                    call("read_section"),
                    call("write_section", { content: "x".repeat(LLM_MAX_CHARS + 1) }),
                ]),
            );
        await expect(
            runLlmAgent(
                connection,
                conversation,
                { label: "guide.md", read: () => "Old", write },
                new AbortController().signal,
                () => {},
                request,
            ),
        ).rejects.toThrow("Conversation is too large");
        expect(write).not.toHaveBeenCalled();
        expect(conversation.at(-1)).toMatchObject({ error: true });
    });

    it("retains actual writes and tool results if the following provider request fails", async () => {
        const write = vi.fn(),
            conversation = history();
        const request = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                reply([call("read_section"), call("write_section", { content: "New" })]),
            )
            .mockRejectedValueOnce(new TypeError("Network unavailable"));
        await expect(
            runLlmAgent(
                connection,
                conversation,
                { label: "guide.md", read: () => "Old", write },
                new AbortController().signal,
                () => {},
                request,
            ),
        ).rejects.toThrow("Network unavailable");
        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith("New");
        expect(conversation.at(-1)).toMatchObject({ role: "tool", action: "write_section" });
        expect(JSON.parse(conversation.at(-1)?.content ?? "")).toEqual({ updated: "guide.md" });
    });

    it("does not apply a delayed tool call after cancellation", async () => {
        const controller = new AbortController(),
            write = vi.fn();
        const request = vi.fn<typeof fetch>().mockImplementation(async () => {
            controller.abort();
            return reply([call("read_section"), call("write_section", { content: "New" })]);
        });
        const conversation = history();
        await expect(
            runLlmAgent(
                connection,
                conversation,
                { label: "guide.md", read: () => "Old", write },
                controller.signal,
                () => {},
                request,
            ),
        ).rejects.toThrow();
        expect(write).not.toHaveBeenCalled();
        expect(conversation).toHaveLength(1);
    });

    it("bounds repeated tool calls and keeps a complete history for a follow-up", async () => {
        const request = vi
            .fn<typeof fetch>()
            .mockImplementation(async () => reply([call("read_section")]));
        const conversation = history();
        await expect(
            runLlmAgent(
                connection,
                conversation,
                { label: "guide.md", read: () => "Old" },
                new AbortController().signal,
                () => {},
                request,
            ),
        ).rejects.toThrow("step limit");
        expect(request).toHaveBeenCalledTimes(6);
        expect(conversation.at(-1)?.role).toBe("tool");
    });
});
