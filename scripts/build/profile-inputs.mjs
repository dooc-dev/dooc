// Hash and stage the same source files for the compiler and the independent build checks.
export const sources = [
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "tsconfig.build.json",
    "scripts/build",
    "scripts/release/install.sh",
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
