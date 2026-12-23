/**
 * Public entry point of `av-render-grid` — the virtualization engine under `av-grid`.
 *
 * `RenderGrid` is the headline export: it lays out a two-axis grid of absolutely positioned
 * cells and draws only the ones in view, so a list or a grid of 100,000 rows costs what its
 * viewport costs.
 *
 * ```js
 * import { RenderGrid, applyCellStyle } from "av-render-grid";
 * const grid = new RenderGrid(host, {
 *     rowCount: 100_000,
 *     height: "100%",
 *     columnCount: 1,
 *     rowHeight: 24,
 *     columnWidth: () => "100%",
 *     renderCell: (p) => {
 *         const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
 *         applyCellStyle(el, p.style);
 *         el.textContent = `Row ${p.row}`;
 *         return el;
 *     },
 * });
 * ```
 *
 * The engine has no stylesheet and no dependencies. `av-grid` depends on this package at the
 * same version and re-exports everything below except `minColumnWidth`, `getLength` and `getStarts`.
 *
 * Everything reachable from this file is public API and documented in `docs/api.md` of this
 * package. Everything else is internal and may change without notice.
 */

// --- the engine -----------------------------------------------------------

export { RenderGrid } from "./render/RenderGrid";
export type {
    RenderGridShellOptions,
    RenderGridStats,
} from "./render/RenderGrid";

export {
    RenderGridModel,
    defaultRowHeight,
    defaultColumnWidth,
} from "./render/RenderGridModel";
export type {
    RenderGridOptions,
    RenderGridElements,
    RenderGridState,
} from "./render/RenderGridModel";

export { CellPool } from "./render/CellPool";
export type { CellPoolStats } from "./render/CellPool";

export {
    calcRenderInfo,
    calcScrollOffset,
    calcScrollOffsetX,
    calcScrollOffsetY,
    renderInfoInitialState,
    whiteSpace,
    minColumnWidth,
    getLength,
    getStarts,
} from "./render/renderInfo";
export { prepareRerender } from "./render/rerender-check";
export { applyCellStyle } from "./render/cellStyle";

// --- measured row heights (opt-in companion over the engine) ---------------

export { MeasuredRowGrid } from "./measured/MeasuredRowGrid";
export type {
    MeasuredRowGridOptions,
    MeasuredRowCellFunc,
    MeasuredRowCellParams,
} from "./measured/MeasuredRowGrid";
export {
    MeasuredRowHeights,
    MEASURED_ROW_DEBOUNCE_MS,
    DEFAULT_MIN_ROW_HEIGHT,
} from "./measured/MeasuredRowHeights";
export type {
    MeasuredRowHeightOptions,
    MeasuredRowGeometry,
} from "./measured/MeasuredRowHeights";

// --- primitives -----------------------------------------------------------

export { Observable, Model } from "./core/observable";
export type { Unsubscribe, Listener, StateUpdate } from "./core/observable";
export { AsyncRef } from "./core/AsyncRef";

export * from "./render/types";

/** Bumped on release, in lockstep with `av-grid`; `scripts/sync-version.mjs` writes it. */
export const version = "2.16.1";
