/** Decode a local glTF data URI without a fetch, including in a standalone reader. */
export function inlineBuffer(uri: string): ArrayBuffer {
    const comma = uri.indexOf(",");
    if (comma < 0) throw new Error("Invalid glTF data URI.");
    const payload = uri
        .slice(comma + 1)
        .replace(/%([\da-f]{2})/gi, (_, octet: string) =>
            String.fromCharCode(Number.parseInt(octet, 16)),
        );
    const raw = /;base64$/i.test(uri.slice(0, comma)) ? atob(payload) : payload;
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes.buffer;
}
