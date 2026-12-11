export const clientOrigin = (value: string): string => {
    const url = new URL(value);
    if (
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
    )
        throw new Error("Client origin must be an HTTP(S) origin without a path or credentials");
    return url.origin;
};
