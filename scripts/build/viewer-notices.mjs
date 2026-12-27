import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const read = (file) => readFileSync(file, "utf8").trim();
const fromPackage = (entry, path = "../LICENSE") => read(new URL(path, import.meta.resolve(entry)));
const modelText = (file) =>
    read(new URL(`../../packages/frontend/src/file-viewers/model/${file}`, import.meta.url));

// Attach each notice to the actual module so it travels with standalone and ZIP exports.
function notices(name) {
    switch (name) {
        case "dooc-model-viewer":
            return [
                "Three.js, meshoptimizer (Copyright 2016-2026 Arseny Kapoulkine) and fflate (Copyright 2020 Arjun Barrett) under MIT",
                "Chevrotain (Copyright SAP SE), ktx-parse and zstddec (Copyright Don McCurdy) under MIT",
                fromPackage("three"),
                "@arcue/blend",
                fromPackage("@arcue/blend", "../../LICENSE"),
                "fzstd (bundled in @arcue/blend)",
                fromPackage("@arcue/blend", "../vendor/fzstd/LICENSE"),
                modelText("dm-sans-LICENSE.txt"),
                "Draco (Google) and Basis Universal (Binomial) under Apache 2.0. Bundled without changes.",
                modelText("Apache-2.0.txt"),
            ];
        case "calendar": {
            const { version } = JSON.parse(fromPackage("ical.js", "../package.json"));
            return [
                `ical.js ${version}, portions Copyright (C) Philipp Kewisch, Mozilla Public License 2.0`,
                `Source code: https://registry.npmjs.org/ical.js/-/ical.js-${version}.tgz`,
                fromPackage("ical.js"),
                "Week number calculation by Julian Bucknall (MIT), adapted by ical.js.",
                read(new URL("../../LICENSE", import.meta.url)),
            ];
        }
        case "map":
            return [
                "@tmcw/togeojson",
                fromPackage("@tmcw/togeojson"),
                "topojson-client",
                fromPackage("topojson-client"),
                "world-atlas (Natural Earth land data)",
                fromPackage("world-atlas/land-110m.json", "./LICENSE"),
                "fflate",
                fromPackage("fflate"),
            ];
        case "lottie":
            return [
                "lottie-web and BezierEasing (Gaëtan Renaudeau 2014-2015, MIT)",
                fromPackage("lottie-web", "../../LICENSE.md"),
                "fflate",
                fromPackage("fflate"),
            ];
        case "psd": {
            const require = createRequire(import.meta.resolve("ag-psd"));
            const pako = dirname(require.resolve("pako/package.json"));
            // The Zlib portion of pako carries its notice in the source header.
            const zlib = read(join(pako, "lib/zlib/inflate.js")).split(/\r?\n\r?\n/)[1];
            if (!zlib?.includes("Gailly and Mark Adler")) {
                throw new Error("Could not read pako's Zlib notice.");
            }
            return [
                "ag-psd",
                fromPackage("ag-psd"),
                "JPEG decoder (Copyright 2011 notmasteryet) and pdf.js coefficients under Apache 2.0",
                modelText("Apache-2.0.txt"),
                "base64-js",
                read(join(dirname(require.resolve("base64-js/package.json")), "LICENSE")),
                "pako",
                read(join(pako, "LICENSE")),
                zlib,
            ];
        }
        default:
            return [];
    }
}

export function viewerNotices(name) {
    const text = notices(name).join("\n\n").replaceAll("*/", "* /");
    return text ? `/*!\n${text}\n*/\n` : "";
}
