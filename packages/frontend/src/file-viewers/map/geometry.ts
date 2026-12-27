import type { MapFeature, Position } from "./data.js";

const rad = Math.PI / 180;
const radius = 6_371_000;

// Use the same units on each Mercator axis and keep both poles finite.
export const northing = (lat: number) =>
    Math.asinh(Math.tan(Math.min(85.051129, Math.max(-85.051129, lat)) * rad)) / rad;
export const latitude = (y: number) => Math.atan(Math.sinh(y * rad)) / rad;
export const metresPerDegree = (lat: number) => radius * rad * Math.cos(lat * rad);
export const longitude = (lon: number, wrap: boolean) => (wrap && lon < 0 ? lon + 360 : lon);

export function bounds(features: MapFeature[]) {
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    let wrappedWest = Infinity;
    let wrappedEast = -Infinity;
    for (const feature of features) {
        for (const shape of feature.shapes) {
            for (const path of shape.paths) {
                for (const { lon, lat } of path) {
                    west = Math.min(west, lon);
                    east = Math.max(east, lon);
                    south = Math.min(south, lat);
                    north = Math.max(north, lat);
                    wrappedWest = Math.min(wrappedWest, longitude(lon, true));
                    wrappedEast = Math.max(wrappedEast, longitude(lon, true));
                }
            }
        }
    }
    // A short route across the date line should not span the entire world.
    const wrap = east - west > 180 && wrappedEast - wrappedWest < 180;
    if (wrap) {
        west = wrappedWest;
        east = wrappedEast;
    }
    const low = northing(south);
    const high = northing(north);
    return {
        x: (west + east) / 2,
        y: (low + high) / 2,
        width: east - west,
        height: high - low,
        wrap,
    };
}

function distance(a: Position, b: Position) {
    const h =
        Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
        Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
    return 2 * radius * Math.asin(Math.sqrt(Math.min(h, 1)));
}

export function track(feature: MapFeature) {
    let length = 0;
    let min = Infinity;
    let max = -Infinity;
    const profile: { distance: number; elevation: number; start: boolean }[] = [];
    for (const shape of feature.shapes) {
        if (shape.kind !== "LineString") continue;
        for (const path of shape.paths) {
            let previous: Position | undefined;
            for (const point of path) {
                if (previous) length += distance(previous, point);
                const { elevation } = point;
                if (elevation !== undefined) {
                    min = Math.min(min, elevation);
                    max = Math.max(max, elevation);
                    profile.push({
                        distance: length,
                        elevation,
                        start: previous?.elevation === undefined,
                    });
                }
                previous = point;
            }
        }
    }
    return { length, min, max, profile };
}

export const formatDistance = (m: number) =>
    m < 1000 ? `${Math.round(m)} m` : `${Number((m / 1000).toFixed(2))} km`;
