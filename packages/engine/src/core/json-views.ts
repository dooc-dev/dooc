/** Pick a potential alternate view cheaply. Full validation stays with the viewer. */
export function jsonView(source: string) {
    if (source.length > 16 * 1024 * 1024) return;
    try {
        const data = JSON.parse(source);
        if (!data || typeof data !== "object") return;
        if (
            Array.isArray(data.layers) &&
            [data.w, data.h, data.fr].every((n) => Number.isFinite(n) && n > 0) &&
            Number.isFinite(data.ip) &&
            Number.isFinite(data.op) &&
            data.ip < data.op
        )
            return { name: "lottie", label: "Lottie" } as const;
        if (
            (data.type === "FeatureCollection" && Array.isArray(data.features)) ||
            (data.type === "Feature" && data.geometry?.type) ||
            (data.type === "GeometryCollection" && Array.isArray(data.geometries)) ||
            (/^(Multi)?(Point|Polygon|LineString)$/.test(data.type) &&
                Array.isArray(data.coordinates))
        )
            return { name: "map", label: "Map" } as const;
    } catch {
        // Incomplete JSON remains editable as ordinary code.
    }
}
