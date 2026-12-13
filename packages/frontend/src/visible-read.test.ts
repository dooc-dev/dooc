import { afterEach, expect, it, vi } from "vitest";
import { readWithVisibleRetry } from "./visible-read.js";

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function setup() {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", globalThis);
    const disconnect = vi.fn();
    let intersect: (ratio: number) => void;
    vi.stubGlobal(
        "IntersectionObserver",
        class {
            constructor(
                callback: (
                    entries: { isIntersecting: boolean; intersectionRatio: number }[],
                ) => void,
            ) {
                intersect = (ratio) =>
                    callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]);
            }
            observe() {
                intersect(1);
            }
            disconnect = disconnect;
        },
    );
    const host = { isConnected: true } as HTMLElement;
    const controller = new AbortController();
    const read = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("Offline"));
    const unavailable = vi.fn();
    const result = readWithVisibleRetry(host, controller.signal, read, unavailable);
    return {
        controller,
        doc,
        disconnect,
        read,
        result,
        unavailable,
        visible: (ratio: number) => intersect(ratio),
    };
}

it("pauses retries outside the viewport and in hidden tabs, then returns the recovered content", async () => {
    const { read, result, visible, doc, disconnect } = setup();
    await vi.advanceTimersByTimeAsync(300);
    visible(0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).toHaveBeenCalledTimes(1);
    doc.hidden = true;
    visible(0.5);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValueOnce("Recovered");
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(800);
    expect(await result).toBe("Recovered");
    expect(read).toHaveBeenCalledTimes(2);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
});

it("backs off repeated failures and stops when the owning view closes", async () => {
    const { read, controller, result, unavailable } = setup();
    for (const delay of [800, 1600, 3200, 6400, 12800, 25600, 30000, 30000]) {
        const attempts = read.mock.calls.length;
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(read).toHaveBeenCalledTimes(attempts);
        await vi.advanceTimersByTimeAsync(1);
        expect(read).toHaveBeenCalledTimes(attempts + 1);
    }
    expect(unavailable).toHaveBeenCalledOnce();
    controller.abort();
    expect(await result).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
});
