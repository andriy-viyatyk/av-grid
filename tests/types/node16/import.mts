import { AVGrid, type Column } from "av-grid";
import { AVGrid as Component, type AVGridInstance } from "av-grid/react";
import { RenderGrid } from "av-render-grid";

const columns: Column<{ id: number }>[] = [{ key: "id" }];
const grid = AVGrid.create("#host", { rows: [{ id: 1 }], columns });

// @ts-expect-error: a string, so the types are there and not `any`.
export const width: number = grid.getState().version;
// @ts-expect-error: the same.
export const engine: number = new RenderGrid(grid.element, { rowCount: 1, columnCount: 1, columnWidth: 9, renderCell: () => undefined }).stats;
export const instance: AVGridInstance<{ id: number }> = grid;
export { Component };
