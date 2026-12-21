import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        // Core-only tests normally have no platform imports. In adapter runs,
        // load the same opt-in Node host used by the compiler and CLI.
        setupFiles: ["native", "wasm", "auto"].includes(process.env.DOOC_ENGINE ?? "")
            ? ["scripts/test/engine-setup.ts"]
            : [],
        include: ["packages/**/*.test.ts", "plugins/**/*.test.ts", "scripts/**/*.test.ts"],
        exclude: ["**/node_modules/**", "**/dist/**"],
    },
});
