import { LLM_MAX_CHARS, type LlmConnection, type LlmMessage, requestLlm } from "./llm.js";

export interface LlmScope {
    label: string;
    read(): string;
    write?(content: string): void;
}

export const runLlmAgent = async (
    connection: LlmConnection,
    history: LlmMessage[],
    scope: LlmScope | undefined,
    signal: AbortSignal,
    show: (message: LlmMessage) => void,
    request: typeof fetch = fetch,
): Promise<void> => {
    let read = false;
    for (let turn = 0; turn < 6; turn++) {
        const answer = await requestLlm(
            connection,
            history,
            signal,
            request,
            scope?.write ? "write" : scope ? "read" : undefined,
        );
        signal.throwIfAborted();
        history.push(answer);
        if (answer.content) show(answer);
        if (!answer.tool_calls?.length) return;
        for (const call of answer.tool_calls) {
            const result: LlmMessage = {
                role: "tool",
                tool_call_id: call.id,
                action: call.function.name,
                content: "",
            };
            try {
                signal.throwIfAborted();
                if (!scope) throw new Error("No section is selected for agent actions.");
                let args: unknown;
                try {
                    args = JSON.parse(call.function.arguments);
                } catch {
                    throw new Error("Invalid section action.");
                }
                if (!args || typeof args !== "object" || Array.isArray(args))
                    throw new Error("Invalid section action.");
                if (call.function.name === "read_section" && !Object.keys(args).length) {
                    read = false;
                    const content = scope.read();
                    if (content.length > LLM_MAX_CHARS)
                        throw new Error("Context is too large. Select fewer files or lines.");
                    result.content = JSON.stringify({ label: scope.label, content });
                    read = true;
                } else if (
                    call.function.name === "write_section" &&
                    Object.keys(args).length === 1 &&
                    "content" in args &&
                    typeof args.content === "string" &&
                    args.content.length <= LLM_MAX_CHARS
                ) {
                    if (!read) throw new Error("Read the section before editing it.");
                    if (!scope.write) throw new Error("This section is read-only.");
                    scope.write(args.content);
                    result.content = JSON.stringify({ updated: scope.label });
                    read = false;
                } else throw new Error("Invalid section action.");
            } catch (error) {
                result.error = true;
                result.content = JSON.stringify({
                    error: signal.aborted
                        ? "Cancelled"
                        : error instanceof Error
                          ? error.message
                          : "The section could not be updated.",
                });
            }
            history.push(result);
            show(result);
        }
        signal.throwIfAborted();
    }
    throw new Error("Agent step limit reached. Review the changes and send a follow-up.");
};
