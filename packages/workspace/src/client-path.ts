declare global {
    var __doocClientBase: string | undefined;
    var __doocClientAssets: Record<string, string> | undefined;
    var __doocAppNavigation: { readonly page: URL; href(value: string | URL): string } | undefined;
}

export const clientPath = (path: string): string =>
    globalThis.__doocClientAssets?.[path] ??
    (path.startsWith("/") && !path.startsWith("//")
        ? `${globalThis.__doocClientBase ?? ""}${path}`
        : path);

export const workspacePath = (path: string): string => {
    const base = globalThis.__doocClientBase;
    return base && (path === base || path.startsWith(`${base}/`))
        ? path.slice(base.length) || "/"
        : path;
};

export const workspacePage = (): URL =>
    globalThis.__doocAppNavigation?.page ?? new URL(location.href);

export const workspaceLink = (link: HTMLAnchorElement): URL =>
    globalThis.__doocAppNavigation
        ? new URL(link.getAttribute("href") ?? "", workspacePage())
        : new URL(link.href);

export const applicationHref = (route: string | URL): string =>
    globalThis.__doocAppNavigation?.href(route) ?? String(route);
