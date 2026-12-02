import { parse } from "yaml";

/** Recognize complete API descriptions without treating ordinary YAML or JSON as API docs. */
export const isOpenApiSource = (source: string, language = "text"): boolean => {
    if (
        !/^(?:text|plain(?:text)?|ya?ml|json|openapi|swagger)$/i.test(language) ||
        (!source.includes("openapi") && !source.includes("swagger"))
    )
        return false;
    try {
        const spec =
            language.toLowerCase() === "json"
                ? JSON.parse(source)
                : parse(source, { logLevel: "silent" });
        return (
            typeof spec?.info?.title === "string" &&
            (spec.swagger === "2.0" ||
                (typeof spec.openapi === "string" &&
                    /^3\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(spec.openapi)))
        );
    } catch {
        return false;
    }
};
