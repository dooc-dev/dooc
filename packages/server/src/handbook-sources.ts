/** Repository paths distributed with the product handbook. */
export const handbookSources = ["dooc.yaml", "dooc-docs/contents", "themes"] as const;

export const isHandbookSource = (file: string): boolean =>
    handbookSources.some((source) => file === source || file.startsWith(`${source}/`));
