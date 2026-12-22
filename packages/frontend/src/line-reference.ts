/** One-based, inclusive line ranges shared by editor conversations. */
export const lineReference = (token: string) => {
    const lines = /^@L(\d+)(?:-L?(\d+))?$/.exec(token);
    if (!lines) return;
    const start = Number(lines[1]);
    const end = Number(lines[2] ?? lines[1]);
    if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start)
        return { start, end };
};
