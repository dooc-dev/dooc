export interface LinkPoint {
    x: number;
    y: number;
}

/** Pack nearby spring positions together, leaving each dot and label its own cell. */
export function fitLinkGraph(points: LinkPoint[], viewportWidth: number, viewportHeight: number) {
    // A crowded pane fits the whole network initially and reveals full-size labels on zoom.
    const density = Math.max(
        1,
        100 / viewportWidth,
        52 / viewportHeight,
        Math.sqrt((points.length * 84 * 48) / (viewportWidth * viewportHeight)),
    );
    const width = viewportWidth * density;
    const height = viewportHeight * density;
    const inset = Math.min(width / 5, 50 * density);
    const nodes = points.map(() => ({ x: 0, y: 0, labelWidth: 0 }));
    const indexed = points.map((point, index) => ({ ...point, index }));
    const pack = (group: typeof indexed, left: number, top: number, w: number, h: number): void => {
        const first = group[0];
        if (!first) return;
        if (group.length === 1) {
            const labelWidth = Math.max(1, Math.min(100, w - 5));
            const x = inset + first.x * (width - inset - 4);
            const y = 6 + first.y * (height - 12);
            nodes[first.index] = {
                x: Math.round(
                    Math.min(left + w - labelWidth / 2, Math.max(left + labelWidth / 2, x)),
                ),
                y: Math.round(Math.min(top + h - 26, Math.max(top + 9, y))),
                labelWidth: Math.round(labelWidth),
            };
            return;
        }
        const across = w / 98 >= h / 54;
        const axis = across ? "x" : "y";
        group.sort((a, b) => a[axis] - b[axis] || a.index - b.index);
        const middle = Math.ceil(group.length / 2);
        const fraction = middle / group.length;
        const dx = across ? w * fraction : 0;
        const dy = across ? 0 : h * fraction;
        pack(group.slice(0, middle), left, top, across ? dx : w, across ? h : dy);
        pack(group.slice(middle), left + dx, top + dy, w - dx, h - dy);
    };
    pack(indexed, inset, 6, Math.max(1, width - inset - 4), height - 12);
    return { width, height, nodes };
}

/** Clip arrows to the circles, with opposite arcs for bidirectional links. */
export function linkGraphPath(a: LinkPoint, b: LinkPoint, reciprocal: boolean): string {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const bend = reciprocal ? Math.min(20, length / 5) : 0;
    const cx = (a.x + b.x) / 2 - (dy / length) * bend;
    const cy = (a.y + b.y) / 2 + (dx / length) * bend;
    const trim = (point: LinkPoint, radius: number): string => {
        const scale = radius / (Math.hypot(cx - point.x, cy - point.y) || 1);
        return `${(point.x + (cx - point.x) * scale).toFixed(1)} ${(point.y + (cy - point.y) * scale).toFixed(1)}`;
    };
    return `M${trim(a, 8)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${trim(b, 10)}`;
}
