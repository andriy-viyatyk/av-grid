/**
 * Writing values into cells: typing, pasting, clearing, toggling.
 *
 * Every write in the library goes through `writeCells`, one cell included, and for one reason:
 * **host code runs between two cells.** `onEdit` may replace the row set, end up with the edited
 * row somewhere else, or throw. So a write names its rows and columns before the first value is
 * written — rows as tracked `RowRef`s, columns by key — and never reads "the row at index" again.
 *
 * Around the cells a batch does four things, whatever the host does in between:
 *
 * 1. holds the row order (`RowsModel.holdOrder`), so a filter or a sort does not pull rows out
 *    from under it;
 * 2. skips a row that has meanwhile been removed, and stops when the grid is destroyed;
 * 3. marks what it touched once at the end, not once per cell — also when a callback threw, or
 *    the cells already written would keep showing their old values;
 * 4. reports each cell exactly as typing does: `validate`, then `onInvalidEdit` or `onEdit`.
 */

import { defaultValidate, isChromeColumn } from "../gridUtils";
import type { Column, InvalidEditEvent } from "../types";
import type { AVGridModel } from "./AVGridModel";
import type { RowRef } from "./RowsModel";

/** A column of a block of cells. The key says which one; the index is only where to look first. */
export interface ColumnRef {
    readonly key: string;
    readonly index: number;
}

/** A rectangle of cells, remembered by what they are rather than by where they are. */
export interface CellBlock<R> {
    rows: RowRef<R>[];
    columns: ColumnRef[];
}

/** The raw value for one cell, before validation. `r` and `c` count within the block. */
export type CellValue<R> = (row: R, column: Column<R>, r: number, c: number) => any;

export class WriteModel<R> {
    readonly model: AVGridModel<R>;

    constructor(model: AVGridModel<R>) {
        this.model = model;
    }

    // -----------------------------------------------------------------------
    // Naming cells
    // -----------------------------------------------------------------------

    /** The cells in a rectangle of display indices. Rows and columns that do not exist are left out. */
    block = (
        rowRange: readonly [number, number],
        colRange: readonly [number, number],
    ): CellBlock<R> => {
        const columns: ColumnRef[] = [];
        for (let index = colRange[0]; index <= colRange[1]; index++) {
            const column = this.model.data.columns[index];
            if (column) columns.push({ key: String(column.key), index });
        }
        return { rows: this.model.models.rows.refs(...rowRange), columns };
    };

    /** The selected cells, or `undefined` when nothing is selected. */
    selectedCells = (): CellBlock<R> | undefined => {
        const count = this.model.models.focus.selectedCount;
        if (!count.rows || !count.columns) return undefined;
        const { minRow, minCol } = count;
        return this.block(
            [minRow, minRow + count.rows - 1],
            [minCol, minCol + count.columns - 1],
        );
    };

    /** Can this column be edited at all? Status columns are chrome, not data. */
    canEdit = (column: Column<R> | undefined): column is Column<R> =>
        Boolean(
            this.model.options.editable &&
                column &&
                !column.readonly &&
                !isChromeColumn(column),
        );

    // -----------------------------------------------------------------------
    // Writing
    // -----------------------------------------------------------------------

    /**
     * Write a block of cells. Returns whether the grid wrote anything — `false` too when every
     * value was the host's to write (`onEdit` returned `false`).
     *
     * `order` is the order the host hears about the cells in: along the rows, as a paste reads,
     * or down the columns.
     */
    writeCells = (
        block: CellBlock<R>,
        value: CellValue<R>,
        order: "rows" | "columns" = "rows",
    ): boolean => {
        const { rows, columns } = block;
        if (this.model.disposed || !rows.length || !columns.length) return false;

        const outcome: Outcome = { written: false, reported: false };
        const byRow = order === "rows";
        const outerCount = byRow ? rows.length : columns.length;
        const innerCount = byRow ? columns.length : rows.length;

        const untrack = this.model.models.rows.track(rows);
        const release = this.model.models.rows.holdOrder();
        try {
            for (let outer = 0; outer < outerCount; outer++) {
                for (let inner = 0; inner < innerCount; inner++) {
                    const r = byRow ? outer : inner;
                    const c = byRow ? inner : outer;
                    this.writeCell(rows[r], columns[c], value, r, c, outcome);
                    if (this.model.disposed) return outcome.written;
                }
            }
        } finally {
            untrack();
            // The one place where a batch is over, whichever gesture it came from.
            //
            // What the host was told about, not only what the grid wrote: a host that owns the
            // write has changed those cells itself.
            if (outcome.reported) this.markRows(rows);
            release();
        }
        return outcome.written;
    };

    /** Empty the cells — what Delete and cut do. */
    clearCells = (block: CellBlock<R>): boolean =>
        this.writeCells(block, () => undefined, "columns");

    /** Validate, report and write one cell. */
    private writeCell(
        ref: RowRef<R>,
        at: ColumnRef,
        valueOf: CellValue<R>,
        r: number,
        c: number,
        outcome: Outcome,
    ): void {
        if (ref.gone) return;
        const { column, index: colIndex } = this.resolveColumn(at);
        if (!this.canEdit(column)) return;

        const row = ref.row;
        const rowKey = ref.key;
        const rawValue = valueOf(row, column, r, c);
        const previousValue = (row as any)[column.key];

        const value = column.validate
            ? column.validate(column, row, rawValue)
            : this.coerce(column, row, rawValue, previousValue);

        // `defaultValidate` returns undefined for a value that is not one of the column's
        // options — the one case the reference beeped at. Clearing a cell passes undefined in
        // deliberately, and is not a rejection.
        if (value === undefined && rawValue !== undefined && rawValue !== "") {
            this.reportInvalid({
                value: rawValue,
                row,
                column,
                rowIndex: ref.index,
                colIndex,
                reason: "invalid",
            });
            return;
        }

        if (previousValue === value) return;

        outcome.reported = true;
        const accepted = this.model.models.rows.reportEdit(row, () =>
            this.model.options.onEdit?.({
                value,
                previousValue,
                row,
                column,
                columnKey: at.key,
                rowKey,
                rowIndex: ref.index,
                colIndex,
            }),
        );
        // Only an explicit `false` rejects: a callback that returns nothing is the common case.
        if (accepted === false) {
            this.model.models.structure.newRowReported(rowKey, column, previousValue);
            return;
        }

        // The host may have replaced the row object in there. When the new one already holds
        // something else in this cell, that is the host's own version of the edit, and it stands.
        const now = ref.gone ? row : ref.row;
        if (now === row || Object.is((now as any)[column.key], previousValue)) {
            (now as any)[column.key] = value;
        }
        outcome.written = true;

        this.model.models.structure.newRowWritten(rowKey);
    }

    /** Tell the host about a value that will not be written. */
    reportInvalid = (event: InvalidEditEvent<R>): void => {
        this.model.options.onInvalidEdit?.(event);
    };

    /**
     * The column now, and where it is displayed. A column the host has hidden is still a column of
     * the grid, at index `-1`; one it has removed is `undefined`.
     */
    resolveColumn = (at: ColumnRef): { column: Column<R> | undefined; index: number } => {
        const { columns } = this.model.data;
        const here = columns[at.index];
        // The common case, for free: this runs once per cell of a paste.
        if (here && String(here.key) === at.key) return { column: here, index: at.index };

        const index = this.model.models.columns.indexOfKey(at.key);
        return {
            column:
                index < 0 ? this.model.models.columns.columnByKey(at.key) : columns[index],
            index,
        };
    };

    /**
     * `defaultValidate`, plus one thing the reference did not do: a column with no declared
     * `dataType` whose cell *held* a number keeps holding one.
     *
     * An editor always hands back a string. Without this, one edit turns a numeric column into
     * a column of strings — after which it sorts lexicographically ("10" before "9"), aligns
     * left, and formats differently, all from a change the user cannot see. The reference lived
     * with that because Persephone's grids declare their types; a grid whose columns are
     * inferred cannot afford to.
     *
     * Only when the string really is a number: "n/a" typed into a number cell stays "n/a",
     * which is what a host that wanted a free-text column would expect.
     */
    private coerce(column: Column<R>, row: R, raw: any, previous: any): any {
        if (
            column.dataType === undefined &&
            typeof previous === "number" &&
            typeof raw === "string" &&
            raw.trim() !== "" &&
            Number.isFinite(Number(raw))
        ) {
            return Number(raw);
        }
        return defaultValidate(column, row, raw);
    }

    /**
     * The repaint after a write. One row marks that row; anything larger marks everything, which
     * repaints what is on screen, where a mark per cell would build a dirty set the size of the
     * selection.
     *
     * The row rather than the cell, because a computed column reads the whole row: editing
     * "lastName" changes what a "fullName" cell should say. There is no way to know which other
     * cells a host's `render` or `formatValue` depends on, and a row is the widest thing an edit
     * to one of its values can affect. ~10 cells against 1, still nothing beside the viewport.
     */
    markRows(rows: readonly RowRef<R>[]): void {
        if (rows.length > 1) {
            this.model.update({ all: true });
        } else if (rows.length && rows[0].index >= 0) {
            this.model.update({ rows: [this.model.dataRowToGridRow(rows[0].index)] });
        }
    }
}

interface Outcome {
    /** The grid wrote a value, or the host did and accepted the edit. */
    written: boolean;
    /** The host was told about at least one edit. */
    reported: boolean;
}
