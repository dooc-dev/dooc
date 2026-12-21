import { beforeAll } from "vitest";

// Load the selected adapter even in core-only tests. Let the suite install
// its platform mocks before importing the host and its network dependencies.
beforeAll(async () => {
    await import("../../packages/engine/src/compiler/host.js");
});
