// Grid geometry is in integer cells. One empty cell separates neighbors.
export const MIN_WIDTH = 13;
export const MIN_HEIGHT = 7;
export const MAX_HEIGHT = 80;
const MAX_TOP = 3000;
export const DOCKS = ['free', 'left', 'right', 'full'];

const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)));

export function fit(rect, columns, from = columns) {
    const dock = DOCKS.includes(rect.dock) ? rect.dock : 'free';
    const half = Math.floor((columns - 1) / 2);
    const width = dock === 'full' ? columns : dock === 'left' ? half : dock === 'right' ? columns - half - 1
        : clamp(rect.w * columns / from, MIN_WIDTH, columns);
    const x = dock === 'right' ? half + 1 : dock === 'free' ? clamp(rect.x * columns / from, 0, columns - width) : 0;
    return { ...rect, x, w: width, y: clamp(rect.y, 0, MAX_TOP), h: clamp(rect.h, MIN_HEIGHT, MAX_HEIGHT), dock };
}

const overlaps = (a, b) => a.x < b.x + b.w + 1 && a.x + a.w + 1 > b.x
    && a.y < b.y + b.h + 1 && a.y + a.h + 1 > b.y;

export function resolve(rects, priority) {
    const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
    const first = sorted.findIndex(r => r.id === priority);
    if (first > 0) sorted.unshift(...sorted.splice(first, 1));
    const placed = [];
    for (const rect of sorted) {
        const next = { ...rect };
        let blockers;
        while ((blockers = placed.filter(other => overlaps(next, other))).length) {
            next.y = Math.max(...blockers.map(other => other.y + other.h + 1));
        }
        placed.push(next);
    }
    return placed;
}

export function update(rects, id, patch, columns) {
    return resolve(rects.map(rect => rect.id === id ? fit({ ...rect, ...patch }, columns) : rect), id);
}

export function restore(saved, ids, columns) {
    if (!saved || !Number.isInteger(saved.columns) || saved.columns < MIN_WIDTH * 2 + 1 ||
        !Array.isArray(saved.rects) || saved.rects.length !== ids.length) return null;
    const rects = ids.map(id => saved.rects.find(rect => rect?.id === id));
    if (!rects.every(rect => rect && ['x', 'y', 'w', 'h'].every(key => Number.isFinite(rect[key])))) return null;
    return resolve(rects.map(rect => fit(rect, columns, saved.columns)));
}
