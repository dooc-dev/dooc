import { iso6393 } from "iso-639-3";

// The workspace build embeds the same projection as data.
export const languages = /* @__PURE__ */ iso6393.map(
    ({ iso6393: code, name }) => [code, name] as const,
);
