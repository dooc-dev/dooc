import { iso6393, iso6393To1 } from "iso-639-3";

export { contentLanguageCode, isContentLanguage } from "../core/language.js";

export const contentLanguages = iso6393
    .map(({ iso6393: code, name }) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const webLanguage = (code: string): string => iso6393To1[code] ?? code;
