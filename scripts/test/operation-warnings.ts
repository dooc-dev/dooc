import { expect, onTestFinished, vi } from "vitest";
import { terminal } from "../../packages/server/src/terminal.js";

// A rejected write must log only the operation, never the request body or credentials.
export function expectOperationWarnings(...expected: string[]) {
    const messages: string[] = [];
    const warn = vi.spyOn(terminal, "warn").mockImplementation((message) => {
        messages.push(message);
    });
    onTestFinished(() => {
        warn.mockRestore();
        expect(messages).toEqual(expected);
    });
}
