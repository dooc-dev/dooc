import { describe, expect, it } from "vitest";
import { isOpenApiSource } from "./openapi.js";

describe("OpenAPI code blocks", () => {
    const yaml = "# API description\ninfo: {title: Notes, version: '1'}\nopenapi: 3.1.0\npaths: {}";
    it("recognizes JSON, YAML and explicit or unlabelled fences", () => {
        for (const language of ["yaml", "yml", "OpenAPI", undefined])
            expect(isOpenApiSource(yaml, language)).toBe(true);
        expect(isOpenApiSource('{"info":{"title":"Notes"},"swagger":"2.0"}', "json")).toBe(true);
    });
    it("keeps ordinary source, nested keys, malformed files and fragments in code view", () => {
        for (const source of [
            `example:\n  openapi: 3.0.0\n  info: {title: Sample}`,
            "openapi: 3.1.0",
            "info: [broken\nopenapi: 3.0.3",
            "swagger: other\ninfo: {title: Sample}",
        ])
            expect(isOpenApiSource(source, "yaml")).toBe(false);
        expect(isOpenApiSource(yaml, "js")).toBe(false);
        expect(isOpenApiSource(yaml, "json")).toBe(false);
    });
});
