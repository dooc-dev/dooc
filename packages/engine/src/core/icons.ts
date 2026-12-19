export const FOLDER_ICON_PATH = "M2 5h6l2 2h8v10H2Z";
export const SEARCH_ICON_PATH = "M14 14l4 4M15 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0";

// Split each branch at the crossing so the gap can pass from one to the other.
// Matching path commands let CSS interpolate the curves with both right ends fixed.
const mergeArrow = (upper: string, lower: string) =>
    upper +
    "H18.5M15 1.5l3.5 3.5-3.5 3.5" +
    lower +
    "M14 15a2.25 2.25 0 1 0 4.5 0 2.25 2.25 0 1 0-4.5 0Z";

export const MERGE_ARROW = {
    rest: mergeArrow(
        "M1.5 15H5C7.25 15 8.625 12.5 10 10M10 10C11.375 7.5 12.75 5 15 5",
        "M1.5 5H5C6.5 5 7.6 6.1 8.5 7.5M11.5 12.5C12.2 13.6 13 14.5 13.8 14.8",
    ),
    untwist: mergeArrow(
        "M1 14H2C4 14 5.5 11.5 6.5 10M6.5 10C8.5 7 9 5 13.5 5",
        "M2 6H2.5C3.5 6 4.25 6.75 4.8 7.5M8.2 12.5C9.5 14.5 11 15 14 15",
    ),
    rising: mergeArrow(
        "M1 10H1C2 9 3 8 4.5 7M4.5 7C7.5 5 9 5 14 5",
        "M4 11H4C5 12 6 13 8 14M8 14C10 15 12 15 14 15",
    ),
    parallel: mergeArrow(
        "M1.5 5H4C5 5 7 5 9 5M9 5C11 5 12 5 14 5",
        "M1.5 15H4C5 15 7 15 9 15M9 15C11 15 12 15 14 15",
    ),
    falling: mergeArrow(
        "M4 9H4C5 8 6 7 8 6M8 6C10 5 12 5 14 5",
        "M1 10H1C2 11 3 12 4.5 13M4.5 13C7.5 15 9 15 14 15",
    ),
    twist: mergeArrow(
        "M2 14H2.5C3.5 14 4.25 13.25 4.8 12.5M8.2 7.5C9.5 5.5 11 5 14 5",
        "M1 6H2C4 6 5.5 8.5 6.5 10M6.5 10C8.5 13 9 15 14 15",
    ),
    crossing: mergeArrow(
        "M1.5 15H5C7.25 15 8.625 12.5 10 10M10 10C11.375 7.5 12.75 5 15 5",
        "M1.5 5H5C7.25 5 8.625 7.5 10 10M10 10C11.375 12.5 12.75 15 14 15",
    ),
};

export const CHECK_ICON =
    '<svg class="ic-ok" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10 4 4 8-8"/></svg>';

export const PLUGINS_ICON =
    '<svg class="nav-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 2 4 2v5l-4 2-4-2V4Zm-4 2 4 2 4-2m-4 2v5M6 9l-4 2v5l4 2 4-2v-5m-8 0 4 2 4-2m-4 2v5m8-9 4 2v5l-4 2-4-2m0-5 4 2 4-2m-4 2v5"/></svg>';

const glyph = (paths: string): string =>
    `<svg class="nav-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const LLM_ICON = glyph(
    '<path d="m8 4 1.8 4.2L14 10l-4.2 1.8L8 16l-1.8-4.2L2 10l4.2-1.8ZM15 2v5m-2.5-2.5h5M16 13v4m-2-2h4"/>',
);

export const SUBFORMATS_ICON = glyph(
    '<path d="m6 6-4 4 4 4M14 6l4 4-4 4"/><circle cx="10" cy="10" r="2"/>',
);

/** One glyph per Library view, so views are told apart without reading their names. */
export const LIBRARY_ICONS: Readonly<Record<string, string>> = {
    codeblocks: glyph('<path d="m7 6-4 4 4 4M13 6l4 4-4 4"/>'),
    toc: glyph('<path d="M4 3v13m0-10h4m-4 5h4m-4 5h4m3-10h6m-6 5h6m-6 5h6"/>'),
    "link-graph": glyph(
        '<circle cx="4" cy="10" r="2"/><circle cx="14" cy="4" r="2"/><circle cx="15" cy="15" r="2"/><path d="m6 9 6-4m-6 6 7 3m1-8 1 7"/>',
    ),
    urls: glyph(
        '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l3-3a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-3 3a3 3 0 0 0 4.2 4.2l1-1"/>',
    ),
    "url-previews": glyph(
        '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8h14M6 12.5h5"/>',
    ),
    skills: glyph('<path d="M5 2.5h7l3 3v12H5ZM12 2.5V6h3M7.5 11l1.5 1.5 3.5-4"/>'),
    csv: glyph(
        '<rect x="3" y="4" width="14" height="12" rx="1"/><path d="M3 8h14M3 12h14M8 4v12"/>',
    ),
    tsv: glyph('<path d="M3 6h8M3 10h8M3 14h8M13.5 7l3 3-3 3M17 5v10"/>'),
    mermaid: glyph(
        '<rect x="3" y="3" width="6" height="4" rx="1"/><rect x="11" y="13" width="6" height="4" rx="1"/><path d="M6 7v6a2 2 0 0 0 2 2h3"/>',
    ),
    callouth: glyph('<path d="M4 4h12v9H9l-4 3v-3H4Z"/>'),
    schemath: glyph(
        '<ellipse cx="10" cy="5" rx="6" ry="2.5"/><path d="M4 5v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V5M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5"/>',
    ),
    graphth: glyph(
        '<circle cx="5" cy="10" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="15" cy="15" r="2"/><path d="m6.8 9.1 6.4-3.2M6.8 10.9l6.4 3.2"/>',
    ),
    termth: glyph('<path d="M5 3h10v14H5Z"/><path d="m8 12 2-5 2 5M8.7 10.5h2.6"/>'),
};
export const libraryIcon = (view: string): string | undefined =>
    Object.hasOwn(LIBRARY_ICONS, view) ? LIBRARY_ICONS[view] : undefined;

const num = (v: string | undefined): number | undefined => {
    const n = v == null ? Number.NaN : Number.parseFloat(v);
    return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * Normalize an SVG to 1:1 (padding is added automatically = the shorter side is widened, centered;
 * nothing is cropped). Builds a square viewBox from the root's viewBox (or width / height if it has
 * none) and removes fixed width / height (so it scales to the display box). Returns undefined for
 * SVGs whose dimensions can't be read.
 */
export const squareSvg = (svg: string): string | undefined => {
    const root = /<svg\b[^>]*>/i.exec(svg)?.[0];
    if (!root) {
        return undefined;
    }
    const attr = (name: string): string | undefined =>
        new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
    const vb = attr("viewBox")
        ?.trim()
        .split(/[\s,]+/)
        .map(Number);
    let [x, y, w, h] =
        vb && vb.length === 4 && vb.every(Number.isFinite)
            ? vb
            : [0, 0, num(attr("width")), num(attr("height"))];
    if (x == null || y == null || w == null || h == null || w <= 0 || h <= 0) {
        return undefined;
    }
    const side = Math.max(w, h);
    x -= (side - w) / 2;
    y -= (side - h) / 2;
    const round = (n: number): number => Math.round(n * 1000) / 1000;
    // Rendered via <img> (data URI), so it won't draw without xmlns — add it if missing.
    const xmlns = /\sxmlns\s*=/.test(root) ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    const next = root
        .replace(/\s(viewBox|width|height|preserveAspectRatio)\s*=\s*(["'])[^"']*\2/gi, "")
        .replace(
            /^<svg\b/i,
            `<svg${xmlns} viewBox="${[x, y, side, side].map(round).join(" ")}" preserveAspectRatio="xMidYMid meet"`,
        );
    return svg.replace(root, next);
};
// OpenAPI Initiative symbol, from the Simple Icons monochrome artwork (CC0).
export const OPENAPI_ICON =
    '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="currentColor"><path d="M21.039 0a2.959 2.959 0 00-2.65 4.274l-6.447 6.447a2.96 2.96 0 101.335 1.336l6.447-6.447A2.959 2.959 0 1021.04 0zM10.628 2.745c-.072 0-.143.003-.214.004-.072.002-.143.002-.215.005-.447.018-.893.064-1.335.138l-.03.005-.185.033-.105.02a7.718 7.718 0 00-.289.062l-.032.008a10.69 10.69 0 00-2.55.95l-.155.089c-.063.034-.125.07-.187.105-.046.027-.093.051-.14.079H5.19l-.01.005-.036.02v.002l.111.184 3.15 5.23a4.168 4.168 0 01.38-.202 4.294 4.294 0 011.628-.413c.071-.004.143-.008.214-.008zm.428.01v6.333c.325.034.647.103.96.209l4.66-4.66c-.173-.12-.348-.237-.528-.347l-.026-.015c-.056-.035-.112-.067-.168-.1l-.098-.056-.099-.055a12.735 12.735 0 00-.171-.092l-.027-.014a10.628 10.628 0 00-1.425-.617c-.69-.241-1.403-.41-2.128-.505l-.089-.012-.09-.01a6.56 6.56 0 00-.17-.019l-.049-.004-.204-.017a6.44 6.44 0 00-.255-.015c-.031-.003-.062-.003-.093-.004zM4.782 4.498a9.92 9.92 0 00-1.36 1.062l4.461 4.461.018.018c.049-.04.098-.078.149-.116l-.011-.018zm-1.67 1.36c-.05.05-.098.103-.147.154l-.149.155c-.33.357-.63.73-.902 1.118l-.039.056a10.588 10.588 0 00-.216.326 10.6 10.6 0 00-1.65 5.276l-.006.215-.003.214h6.317c0-.072.007-.143.01-.214.005-.072.006-.144.013-.215.081-.822.399-1.625.952-2.3.045-.055.096-.106.144-.16.048-.052.093-.107.144-.158zm16.255 1.464l-4.663 4.663c.106.312.175.634.21.959h6.332l-.004-.094a11.579 11.579 0 00-.032-.456l-.005-.052a13.044 13.044 0 00-.026-.241v-.009l-.033-.24v-.009a10.618 10.618 0 00-.327-1.493l-.003-.01a15.839 15.839 0 00-.07-.228l-.01-.03a14.111 14.111 0 00-.069-.204l-.02-.055a5.65 5.65 0 00-.153-.405 7.84 7.84 0 00-.093-.227 16.67 16.67 0 00-.063-.144l-.037-.081a13.776 13.776 0 00-.08-.171l-.024-.052-.096-.194-.014-.027a11.2 11.2 0 00-.112-.212l-.004-.008a10.615 10.615 0 00-.604-.98zm-4.43 6.05c0 .071-.006.142-.01.214-.003.072-.005.143-.012.214a4.29 4.29 0 01-.952 2.301c-.045.055-.096.107-.144.16-.048.053-.093.108-.144.159l4.467 4.467c.051-.051.099-.104.148-.155.05-.052.1-.103.148-.155.331-.358.633-.733.905-1.122l.032-.046.098-.144.085-.13.04-.063a10.597 10.597 0 001.647-5.272c.003-.071.004-.143.006-.214.001-.071.004-.143.004-.214zM.01 13.8l.004.093.01.179.005.076.017.206.005.046c.007.076.015.153.024.228l.003.022a9.605 9.605 0 00.033.248c.072.505.182 1.005.327 1.497l.002.006c.022.077.047.154.071.23l.004.014.005.014a15.737 15.737 0 00.153.439l.03.08.059.148a7.702 7.702 0 00.093.228l.062.14.038.084.078.169.027.054a10.677 10.677 0 00.225.441l.025.043 5.408-3.258.02-.012a4.314 4.314 0 01-.395-1.414h-.025zm.505 2.846l-.206.058.002.005zm6.425-1.052l-5.415 3.262c.083.139.17.273.259.406l.008.014.004.005.008.014h.001c.007.012.014.022.022.032l.001.002v.001a10.634 10.634 0 00.298.417l.006.008a9.963 9.963 0 00.29.368l.033.04c.043.052.086.103.13.153l.057.065.112.127.064.069.029.031.083.09.035.035c.049.051.098.103.149.153L7.58 16.42a3.86 3.86 0 01-.285-.321 4.422 4.422 0 01-.356-.505zm6.416 1.111c-.05.04-.1.079-.15.116l.011.018 3.257 5.407c.151-.099.3-.2.446-.307.315-.232.62-.484.914-.756l-4.46-4.46zm-5.457.003l-.015.015-4.46 4.46a8.966 8.966 0 00.195.176c.022.02.043.04.065.058l.152.13a10.622 10.622 0 00.215.174l.023.017.191.148.008.005c.268.2.547.389.834.564l.03.018.164.097.101.057a5.458 5.458 0 00.27.148c.008.004.016.01.025.013.162.085.327.164.493.24l.158-.385 2.243-5.448.009-.02a4.328 4.328 0 01-.701-.467zm4.951.353c-.061.037-.124.07-.187.104a4.318 4.318 0 01-3.271.336c-.069-.02-.135-.047-.203-.071-.067-.024-.136-.044-.202-.072l-2.242 5.444-.088.213-.075.183v.001l.017.007a.137.137 0 00.019.007l.005.003c.052.021.106.04.159.06.067.027.133.053.2.077l.102.04c.702.247 1.43.42 2.168.518l.087.012.09.01.172.019a7.173 7.173 0 00.252.022c.023.001.048.001.071.003l.184.011.112.005a7.06 7.06 0 00.358.007h.05a10.667 10.667 0 001.793-.15l.185-.034.105-.02.109-.023.18-.04.032-.008a10.684 10.684 0 002.55-.95c.052-.028.104-.06.156-.089.063-.034.125-.07.187-.105.043-.024.087-.047.13-.073h.001l.002-.002.002-.001.002-.001.007-.004.042-.025-.11-.183-.11-.184zm3.262 5.414l-.042.025.042-.024zm-.05.029zm-.005.004h-.002z"/></svg>';
