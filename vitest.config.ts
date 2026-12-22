import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        setupFiles: ["scripts/test/engine-setup.ts"],
        include: ["packages/**/*.test.ts", "plugins/**/*.test.ts", "scripts/**/*.test.ts"],
        exclude: ["**/node_modules/**", "**/dist/**"],
    },
});
