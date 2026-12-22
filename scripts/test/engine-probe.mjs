// Executed in an offline workspace worker via Playwright, before initialize.
// Only instrument the shared engine. Other viewers can instantiate Wasm too.
export function observeWorkerEngine(mode = "healthy") {
    const stats = {
        instances: 0,
        calls: 0,
        releases: 0,
        allocations: 0,
        input_bytes: 0,
        output_bytes: 0,
        memory_bytes: 0,
        errors: 0,
        operations: {},
    };
    self.engineCounts = stats;
    const decoder = new TextDecoder();
    WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
        construct(target, args) {
            if (!WebAssembly.Module.exports(args[0]).some(({ name }) => name === "reserve"))
                return Reflect.construct(target, args);
            stats.instances++;
            if (mode === "blocked") throw new Error("Wasm blocked by policy");
            const { exports } = Reflect.construct(target, args);
            let input;
            const header = (ptr, size) =>
                decoder.decode(new Uint8Array(exports.memory.buffer, ptr, Math.min(80, size)));
            return {
                exports: {
                    ...exports,
                    reserve(length) {
                        stats.allocations++;
                        if (mode === "exhausted" && stats.allocations === 1) return 0;
                        stats.input_bytes += length;
                        const ptr = exports.reserve(length);
                        input = { ptr, length };
                        return ptr;
                    },
                    execute() {
                        stats.calls++;
                        if (mode === "trap" && stats.calls === 2)
                            throw new WebAssembly.RuntimeError("Simulated worker failure");
                        const text = header(input.ptr, input.length);
                        const operation = /"op":\{"(\w+)":/.exec(text)?.[1] ?? text.slice(0, 4);
                        stats.operations[operation] = (stats.operations[operation] ?? 0) + 1;
                        const ptr = exports.execute();
                        const size = exports.length();
                        if (!ptr || !size || /^\{"v":\d+,"error":/.test(header(ptr, size)))
                            stats.errors++;
                        stats.output_bytes += size;
                        stats.memory_bytes = Math.max(
                            stats.memory_bytes,
                            exports.memory.buffer.byteLength,
                        );
                        return ptr;
                    },
                    release() {
                        stats.releases++;
                        exports.release();
                    },
                },
            };
        },
    });
}

export async function observeNextWorkspaceWorker(page, open, mode = "healthy") {
    // Hold the first request so the test observes the original worker
    // before it opens any documents. The shipped script is left intact.
    await page.evaluate(() => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (...args) {
            if (args[0]?.op !== "initialize") return send.apply(this, args);
            Worker.prototype.postMessage = send;
            window.initializeWorker = () => send.apply(this, args);
        };
    });
    const pending = page.waitForEvent("worker");
    await open();
    const worker = await pending;
    await worker.evaluate(observeWorkerEngine, mode);
    await page.waitForFunction(() => !!window.initializeWorker);
    await page.evaluate(() => window.initializeWorker());

    return worker;
}
