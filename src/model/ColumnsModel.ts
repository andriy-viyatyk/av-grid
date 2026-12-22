/**
 * Column state: what is displayed, how wide, in what order.
 *
 * Ported from `AVGrid/model/ColumnsModel.ts`. One structural change, the same one made in
 * every model in this directory: the reference pushed a column change *up* to the host
 * (`props.setColumns`) and waited for it to come back down through `useEffect`. Here the grid
 * owns its columns, mutates them, and *reports* the change. A host that wants control calls
 * `grid.setColumns()`; the code path is identical either way.
 */

import { minColumnWidth } from "av-render-grid";
import { range } from "../core/utils";
import { columnsEqual, gatherByGroup, isChromeColumn, isPinnedLeft, trailingPinnedRight } from "../gridUtils";
import type { Column } from "../types";
import { createSelectColumn } from "../view/SelectColumn";
import type { AVGridModel } from "./AVGridModel";

export const defaultColumnWidth = 140;

export class ColumnsModel<R> {
    readonly model: AVGridModel<R>;

    /**
     * The checkbox column, built on first use and then kept.
     *
     * Stable identity matters: `AVGridData.columns` compares by identity, so a fresh object
     * per `updateColumnsData` would be another column to a search — and therefore re-run the row
     * pipeline — every time anything touched the column set. Lazy because the column's hooks
     * read `model.models.selected`, which does not exist yet while this constructor runs.
     */
    private _selectColumn?: Column<R>;

    /** What the drag that is going on has made of a column. */
    private resized?: { columnKey: string; width: number };

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.events.onColumnResize.subscribe(this.onColumnResize);
        this.model.events.onColumnResizeEnd.subscribe(this.onColumnResizeEnd);
        this.model.events.onColumnsReorder.subscribe(this.onColumnsReorder);
    }

    get columnCount(): number {
        return this.model.data.columns.length;
    }

    /** The first column an edit can land in — skips read-only and chrome columns. */
    get firstEditable(): { col: Column<R>; index: number } | undefined {
        const index = this.model.data.columns.findIndex(
            (c) => !c.readonly && !isChromeColumn(c),
        );
        return index === -1
            ? undefined
            : { col: this.model.data.columns[index], index };
    }

    getColumnWidth = (idx: number): number | `${number}%` => {
        const width = this.model.data.columns[idx]?.width;
        return width ?? defaultColumnWidth;
    };

    indexOfKey = (columnKey: string): number =>
        this.model.data.columns.findIndex((c) => String(c.key) === columnKey);

    /**
     * The column a filter or a sort *names*, looked up over the **full** column set —
     * `options.columns`, `hidden` ones included.
     *
     * This is the identity lookup; `data.columns` and `indexOfKey` are the geometry. A filter on
     * a column the host has hidden is still a filter on that column: it validates, it matches by
     * the column's own `formatValue` / `filter` definition, and its chip still reads by the
     * definition's `label`. Resolving identity against the visible set made `hidden` — a
     * presentation flag — silently semantic: the same `{ columns, filters }` a host had been
     * echoing back was rejected the moment one column went hidden. Never returns the checkbox
     * column, which is not in `options.columns` and is never a filter target.
     */
    columnByKey = (columnKey: string): Column<R> | undefined =>
        this.model.options.columns.find((c) => String(c.key) === columnKey);

    /**
     * Replace the column set. The single funnel every column change goes through.
     *
     * Columns equal to the current ones are applied but not reported. Not reported, so that a host
     * echoing `onColumnsChange` straight back does not loop. Still applied, because a host may
     * change a column object in place and pass the same array again, and that change is invisible
     * to any comparison made here.
     */
    setColumns = (columns: Column<R>[]): void => {
        // Same-group columns are gathered together, stably — the grouped order *is* the
        // column order, so `getColumns()`, `onColumnsChange` and the render all agree on it.
        columns = gatherByGroup(columns);
        const changed = !columnsEqual(columns, this.model.options.columns);
        this.model.options.columns = columns;
        this.updateColumnsData(columns);
        try {
            if (changed) {
                this.model.options.onColumnsChange?.(columns, this.model.models.changes.source);
            }
        } finally {
            // The column of the open editor may be gone, hidden or read-only by now.
            this.model.models.editing.settle();
        }
    };

    updateColumns = (updateFunc: (columns: Column<R>[]) => Column<R>[]): void => {
        this.setColumns(updateFunc(this.model.options.columns));
    };

    get selectColumn(): Column<R> {
        if (!this._selectColumn) {
            this._selectColumn = createSelectColumn<R>(this.model);
        }
        return this._selectColumn;
    }

    /**
     * Recompute what the render layer sees: the checkbox column prepended when the option is
     * on, hidden columns dropped, and the index of the last status column, which becomes the
     * engine's `stickyLeft`.
     *
     * The checkbox is added *here* rather than in `setColumns`, so it never reaches
     * `options.columns`. A host therefore sees only its own columns in `getColumns()` and
     * cannot accidentally duplicate or delete the grid's, whatever it passes to
     * `setColumns()`.
     */
    updateColumnsData = (columns: Column<R>[]): void => {
        const all = this.model.options.selectColumn
            ? [this.selectColumn, ...columns]
            : columns;

        // Pin runs are computed over the *visible* columns, because the counts become the
        // engine's sticky band sizes and those index into what is rendered. A hidden pinned
        // column simply shortens its run.
        const visible = all.filter((c) => !c.hidden);

        let lastIsStatusIndex = -1;
        visible.forEach((c, idx) => {
            if (isPinnedLeft(c)) lastIsStatusIndex = idx;
        });

        // Where keyboard focus may land: past the leading chrome run, which is *not* the
        // sticky band — a pinned-left data column is focusable. Clamped so an all-chrome
        // grid (only the checkbox) still has a valid index.
        const firstData = visible.findIndex((c) => !isChromeColumn(c));
        this.model.data.firstDataColumnIndex =
            firstData === -1 ? Math.max(0, visible.length - 1) : firstData;

        this.model.data.lastIsStatusIndex = lastIsStatusIndex;
        this.model.data.stickyRightCount = trailingPinnedRight(visible);
        this.model.data.hasGroups = visible.some((c) => c.group !== undefined);
        this.model.data.columns = visible;
        this.model.data.change();
    };

    private onColumnResize = ({
        columnKey,
        width,
    }: {
        columnKey: string;
        width: number;
    }): void => {
        // Any narrower and the resize grip has nothing left to grab. The engine resolves a
        // percentage width by the same limit.
        if (width < minColumnWidth) return;

        this.updateColumns((columns) =>
            columns.map((c) =>
                String(c.key) === columnKey ? { ...c, width } : c,
            ),
        );
        this.resized = { columnKey, width };
        this.model.options.onColumnResize?.(columnKey, width);
    };

    /** Not for a press on the grip that moved nothing, and not for a column that is gone by now. */
    private onColumnResizeEnd = ({ columnKey }: { columnKey: string }): void => {
        const { resized } = this;
        this.resized = undefined;
        if (resized?.columnKey !== columnKey) return;
        const column = this.columnByKey(columnKey);
        if (!column) return;
        // The host may have changed it meanwhile, to a step of its own for example.
        const width = typeof column.width === "number" ? column.width : resized.width;
        this.model.options.onColumnResizeEnd?.(columnKey, width);
    };

    private onColumnsReorder = ({
        sourceKey,
        targetKey,
    }: {
        sourceKey: string;
        targetKey: string;
    }): void => {
        if (sourceKey === targetKey) return;

        this.updateColumns((columns) => {
            const sourceColumnIndex = columns.findIndex(
                (c) => String(c.key) === sourceKey,
            );
            const targetColumnIndex = columns.findIndex(
                (c) => String(c.key) === targetKey,
            );
            if (sourceColumnIndex < 0 || targetColumnIndex < 0) return columns;

            const reordered = [...columns];
            reordered.splice(
                targetColumnIndex,
                0,
                reordered.splice(sourceColumnIndex, 1)[0],
            );

            // Only the columns between source and target actually moved — everything outside
            // that span keeps its index and must not be repainted.
            this.model.update({
                columns: range(sourceColumnIndex, targetColumnIndex),
            });

            return reordered;
        });
        this.model.options.onColumnsReorder?.(sourceKey, targetKey);
    };
}
