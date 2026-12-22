import library = require("av-grid");
import engine = require("av-render-grid");

const grid = library.AVGrid.create("#host", { rows: [{ id: 1 }] });

// @ts-expect-error: a string, so the types are there and not `any`.
export const width: number = grid.getState().version;
// @ts-expect-error: the same.
export const style: number = engine.applyCellStyle;
