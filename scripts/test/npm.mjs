import { execFileSync } from "node:child_process";

// These checks use only local archives. Let npm read its own configuration instead
// of inheriting pnpm's npm_config_* settings and path to the pnpm global rc file.
export function runNpm(args, options) {
    const env = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)),
    );
    return execFileSync("npm", ["--offline", ...args], { ...options, env });
}
