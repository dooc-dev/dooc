// Rendering metrics and SVG namespaces shared by both diagram types.

/** Coordinates are rounded to one decimal place (keeps the SVG stable and short). */
export const round1 = (v: number): number => Math.round(v * 10) / 10;

// Full-width characters (CJK / full-width symbols) count as double width. Approximates 12px mono
// (font metrics can't be measured, so this is an estimate = deterministic).
const charW = (code: number): number => (code > 0x2e7f ? 12 : 6.7);

/** Estimated rendered width (px) of a string. scale = actual font size / 12. */
export const textW = (s: string, scale = 1): number =>
    [...s].reduce((sum, ch) => sum + charW(ch.codePointAt(0) ?? 0) * scale, 0);

/**
 * String → deterministic short id (djb2). Callers pass the model serialized as JSON; the result
 * namespaces SVG classes / marker ids (= multiple graphs on the same page don't collide).
 */
export const hashId = (src: string): string => {
    let hash = 5381;
    for (let i = 0; i < src.length; i += 1) {
        hash = (hash * 33 + src.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(36);
};
