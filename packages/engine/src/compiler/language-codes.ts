import { iso6393To1 } from "iso-639-3";
import { languages } from "../core/language-list.js";

export { contentLanguageCode, isContentLanguage } from "../core/language.js";

export const contentLanguages = languages
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const webLanguage = (code: string): string => iso6393To1[code] ?? code;
