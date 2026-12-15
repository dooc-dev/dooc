/** Repository paths distributed with the product handbook. */
export const handbookSources = ["dooc.yaml", "README.md", "dooc-docs/contents", "themes"] as const;

export const isHandbookSource = (file: string): boolean => {
    const path = file.toLowerCase();
    return handbookSources.some((source) => {
        const name = source.toLowerCase();
        return path === name || path.startsWith(`${name}/`);
    });
};
