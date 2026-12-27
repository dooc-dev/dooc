import { expect, it } from "vitest";
import { hasOggVideo, waveformPath } from "./audio-data.js";

function stream(codec: string) {
    const bytes = Uint8Array.from(codec, (c) => c.charCodeAt(0));
    const page = new Uint8Array(28 + bytes.length);
    page.set(new TextEncoder().encode("OggS"));
    page[5] = 2;
    page.set([1, bytes.length], 26);
    page.set(bytes, 28);
    return page;
}

it("detects video even when Ogg starts with a separate audio stream", () => {
    const audio = stream("\x01vorbis");
    const video = stream("\x80theora");
    expect(hasOggVideo(audio)).toBe(false);
    expect(hasOggVideo(stream("OpusHead"))).toBe(false);
    expect(hasOggVideo(Uint8Array.from([...audio, ...video]))).toBe(true);
    expect(hasOggVideo(video.slice(0, 28))).toBe(false);
});

it("draws opposite stereo phases and silence without dropping short buffers", () => {
    const path = waveformPath({
        numberOfChannels: 2,
        getChannelData: (channel: number) => Float32Array.of(channel ? 1 : -1, 0),
    } as AudioBuffer);
    expect(path).toContain("M1 2V98");
    expect(path).toContain("M958 49V51");
    expect(path).not.toContain("NaN");
});
