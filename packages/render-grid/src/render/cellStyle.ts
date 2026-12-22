import type { CellStyle } from "./types";

/**
 * Put a cell where the engine wants it: the first thing a `renderCell` does with its element.
 *
 * ```js
 * const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
 * applyCellStyle(el, p.style);
 * ```
 *
 * The engine computes the geometry and does not write it, because the element is the renderer's. A
 * cell without it lies in normal flow, which looks right at the top of a list and nowhere else.
 *
 * Written property by property with a read-before-write guard: assigning an unchanged value still
 * marks the element dirty for style recalculation in some engines, and the comparison is far
 * cheaper than the recalc. `position` is written with the first `left` alone, so a cell that is
 * drawn again pays nothing for it. `display` is the host's.
 */
export function applyCellStyle(el: HTMLElement, style: CellStyle): void {
    const s = el.style;

    const left = `${style.left}px`;
    if (s.left !== left) setLeft(s, left);

    const top = `${style.top}px`;
    if (s.top !== top) s.top = top;

    const width = `${style.width}px`;
    if (s.width !== width) s.width = width;

    const height = `${style.height}px`;
    if (s.height !== height) s.height = height;
}

/**
 * A function of its own, because the one above runs for every cell of every repaint: with this branch
 * inside it a full repaint measured 10 to 20 % slower.
 */
function setLeft(s: CSSStyleDeclaration, left: string): void {
    if (!s.left) s.position = "absolute";
    s.left = left;
}
