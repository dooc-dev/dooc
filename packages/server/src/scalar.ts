import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { prebuilt, readReaderAsset } from "./assets.js";

export const bundleScalar = (
    license = new URL("./scalar-LICENSE.txt", import.meta.url),
): string => {
    const dist = dirname(createRequire(import.meta.url).resolve("@scalar/api-reference"));
    const notices = [license, join(dist, "../THIRD_PARTY_NOTICES")]
        .map((file) => readFileSync(file, "utf8").replaceAll("*/", "* /"))
        .join("\n\n");
    const js = readFileSync(join(dist, "browser/standalone.js"), "utf8").replace(
        /\n\/\/# sourceMappingURL=[^\n]*\s*$/,
        "",
    );
    return `/*! Scalar API Reference\n${notices}\n*/\n${js}`;
};

let cached: string | undefined;
export const scalarJs = (): string =>
    (cached ??= prebuilt ? readReaderAsset("scalar.js").toString("utf8") : bundleScalar());
