import { expect, it } from "vitest";
import { inlineBuffer } from "./gltf-buffers.js";

it("reads embedded glTF geometry through memory without fetching a URL", () => {
    for (const uri of [
        "data:application/octet-stream;base64,AP8B",
        "data:application/gltf-buffer;base64,AP8%42",
        "data:application/octet-stream,%00%FF%01",
    ]) {
        expect([...new Uint8Array(inlineBuffer(uri))]).toEqual([0, 255, 1]);
    }
    expect(() => inlineBuffer("data:")).toThrow();
    expect(() => inlineBuffer("data:application/gltf-buffer;base64,????")).toThrow();
});
