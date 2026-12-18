/** ISO 639-3 code and English name. */
export type LanguageEntry = readonly [code: string, name: string];

type Loader = () => Promise<readonly LanguageEntry[]>;

let loader: Loader | undefined;
let pending: Promise<readonly LanguageEntry[]> | undefined;
let entries: readonly LanguageEntry[] | undefined;
const names = new Map<string, string>();

/**
 * The complete language list is thousands of entries, so pages carry only the languages of
 * the open document and the list is read when a picker needs it.
 */
export const setLanguageCatalogLoader = (next: Loader | undefined): void => {
    loader = next;
    pending = undefined;
    entries = undefined;
};

/** Drop the loaded list, for example after the manifest's declared languages changed. */
export const resetLanguageCatalog = (): void => {
    pending = undefined;
    entries = undefined;
};

export const rememberLanguageName = (code: string, name: string): void => {
    names.set(code, name);
};

export const knownLanguageName = (code: string): string | undefined => names.get(code);

/** The list once it has been loaded. */
export const languageCatalog = (): readonly LanguageEntry[] | undefined => entries;

export const loadLanguageCatalog = (): Promise<readonly LanguageEntry[]> => {
    if (!loader) return Promise.resolve([]);
    if (pending) return pending;
    const request: Promise<readonly LanguageEntry[]> = loader().then(
        (list) => {
            if (pending !== request) return list;
            entries = list;
            for (const [code, name] of list) names.set(code, name);
            return list;
        },
        (error) => {
            if (pending === request) pending = undefined;
            throw error;
        },
    );
    pending = request;
    return request;
};
