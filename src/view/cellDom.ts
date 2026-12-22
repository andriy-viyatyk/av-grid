/**
 * What every cell does to its element on every paint, besides the engine's `applyCellStyle`.
 *
 * Both functions exist to avoid an allocation. They look trivial; they are on the hottest path in
 * the library, called for each of the ~250 cells a full repaint touches.
 */

import type { ClassValue } from "../types";

/**
 * Append a class hook's return value to a class name being assembled.
 *
 * Returns the string it was given when the hook returned nothing, which is the common case for a
 * conditional hook — so a cell that does not match allocates no string at all. The whole class
 * name is assigned once, at the end, rather than through `classList` calls: see `DataCell`.
 */
export function appendClass(className: string, value: ClassValue): string {
    if (!value) return className;
    if (typeof value === "string") return `${className} ${value}`;
    let out = className;
    for (const part of value) if (part) out += ` ${part}`;
    return out;
}

/**
 * Set an element's text through its existing text node.
 *
 * `el.textContent = s` discards the child nodes and allocates a fresh text node — per cell,
 * per frame. Writing `nodeValue` on the node already there allocates nothing and does not
 * touch the child list at all.
 */
export function setText(el: HTMLElement, text: string): void {
    const first = el.firstChild;
    if (first && first.nodeType === 3 /* Node.TEXT_NODE */) {
        if (first.nodeValue !== text) first.nodeValue = text;
        // A previous custom renderer may have left siblings behind.
        while (first.nextSibling) el.removeChild(first.nextSibling);
    } else {
        el.textContent = "";
        el.appendChild(document.createTextNode(text));
    }
}
