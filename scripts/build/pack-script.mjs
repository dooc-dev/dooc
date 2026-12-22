import { brotliCompressSync, constants } from "node:zlib";

export const packScript = (data) =>
    brotliCompressSync(data, {
        params: {
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
            [constants.BROTLI_PARAM_QUALITY]: 9,
            [constants.BROTLI_PARAM_LGWIN]: 24,
        },
    });
