// RFC 5334. Ogg can carry audio alone, or multiple streams with a video track.
export function hasOggVideo(header: Uint8Array): boolean {
    const ascii = new TextDecoder();
    for (let page = 0; page + 27 <= header.length; ) {
        if (
            ascii.decode(header.subarray(page, page + 4)) !== "OggS" ||
            !((header[page + 5] ?? 0) & 2)
        )
            break;
        const segments = page + 27;
        const data = segments + (header[page + 26] ?? 0);
        const codec = ascii.decode(header.subarray(data, data + 8));
        if (/^(?:.theora|.video|BBCD\0|OVP80)/.test(codec)) return true;
        page = data;
        for (const length of header.subarray(segments, data)) page += length;
    }
    return false;
}

// One envelope for all channels. Averaging first would erase out-of-phase stereo.
export function waveformPath(buffer: AudioBuffer): string {
    const bars = 320;
    const peaks = new Float32Array(bars);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel);
        for (let bar = 0; bar < bars; bar++) {
            const start = Math.floor((bar * samples.length) / bars);
            const end = Math.ceil(((bar + 1) * samples.length) / bars);
            let peak = peaks[bar] ?? 0;
            for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(samples[i] ?? 0));
            peaks[bar] = peak;
        }
    }
    const scale = 48 / Math.max(0.01, ...peaks);
    return Array.from(peaks, (peak, bar) => {
        const height = Math.max(1, Math.round(peak * scale));
        return `M${bar * 3 + 1} ${50 - height}V${50 + height}`;
    }).join("");
}
