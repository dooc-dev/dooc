import { defaultFontFile, readerFontFace } from "../../frontend/src/font-settings.js";
import { readReaderAsset } from "./assets.js";

const font = readReaderAsset(`fonts/${defaultFontFile}`);
const license = readReaderAsset("fonts/LICENSE.txt");
let embedded: string | undefined;

export const readFont = (name: string): Buffer | undefined =>
    name === defaultFontFile ? font : name === "LICENSE.txt" ? license : undefined;

export function fontCss(inline: boolean): string {
    if (!inline) return readerFontFace(`/assets/fonts/${defaultFontFile}`);
    embedded ??= readerFontFace(
        `data:font/woff2;base64,${font.toString("base64")}`,
        license.toString("utf8"),
    );
    return embedded;
}
