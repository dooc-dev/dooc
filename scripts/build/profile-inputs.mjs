import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Hash and stage the same source files for the compiler and the independent build checks.
export const sources = [
    "LICENSE",
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "tsconfig.build.json",
    "scripts/build",
    "scripts/release/install.sh",
    "dooc.yaml",
    "dooc-docs/contents/skills",
    "plugins/src",
    "plugins/package.json",
    ...["engine", "workspace", "frontend", "server"].flatMap((pkg) => [
        `packages/${pkg}/src`,
        `packages/${pkg}/package.json`,
    ]),
];
export const rustSources = [
    "rust/Cargo.toml",
    "rust/Cargo.lock",
    "rust/rust-toolchain.toml",
    "rust/engine",
    "rust/native",
    "rust/wasm",
];

export function hashFiles(inputs, root = ".", skip) {
    const hash = createHash("sha256");
    function add(file) {
        const bytes = readFileSync(file);
        hash.update(`${relative(root, file)}\0${bytes.length}\0`).update(bytes);
    }
    for (const input of inputs) {
        if (statSync(input).isFile()) add(input);
        else
            for (const name of readdirSync(input, { recursive: true, withFileTypes: true })
                .filter((d) => d.isFile())
                .map((d) => join(d.parentPath, d.name))
                .sort())
                if (name !== skip) add(name);
    }
    return hash.digest("hex");
}

export const bindingInputs = () => hashFiles([...rustSources, "scripts/build/rust.mjs"]);
