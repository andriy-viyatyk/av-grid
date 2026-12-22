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
 * 4. reports each cell exactly as typing does: `validate`, then `onInvalidEdit` or `onEdit`. What has
 *    changed in the end goes to `ChangeModel`.
 *
 * And when the `id` the grid took for the row key was written, the keys are looked at again: two rows
 * may share it now, and would be checked and deleted as one.
 *
 * What a column makes of a text is `cellValue.ts`'s to say, and when a copied value is written as it
 * is, `clipboardTable.ts`'s.
 */

import { parseValue, sameValue } from "../cellValue";
import { CopiedValue, takesCopiedValue } from "../clipboardTable";
import { isNullOrUndefined } from "../core/utils";
import { isEditableColumn } from "../gridUtils";
import type { CellEditEvent, Column, DataChangeReason, InvalidEditEvent } from "../types";
import { inferredKeyProperty } from "../validate";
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

/**
 * The raw value for one cell, before validation: a text, a value, a `CopiedValue`, or `undefined` to
 * clear it. `r` and `c` count within the block.
 */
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

    /** May this column be edited in this grid? */
    canEdit = (column: Column<R> | undefined): column is Column<R> =>
        Boolean(this.model.options.editable && column && isEditableColumn(column));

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
        reason: DataChangeReason = "edit",
        order: "rows" | "columns" = "rows",
    ): boolean => {
        if (this.model.disposed || !block.rows.length || !block.columns.length) return false;
        return this.model.models.changes.action(reason, () =>
            this.writeBlock(block, value, order),
        );
    };

    private writeBlock(
        { rows, columns }: CellBlock<R>,
        value: CellValue<R>,
        order: "rows" | "columns",
    ): boolean {
        const outcome: Outcome = { written: false, reported: false };
        const byRow = order === "rows";
        const outerCount = byRow ? rows.length : columns.length;
        const innerCount = byRow ? columns.length : rows.length;

        this.model.models.changes.follow(rows);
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
            if (outcome.reported) {
                const keyProperty = inferredKeyProperty(this.model.options.getRowKey);
                if (keyProperty !== undefined && columns.some((c) => c.key === keyProperty)) {
                    // Another row may have another key now, and show another checkbox.
                    this.model.models.rows.checkRowKeys(true);
                    this.model.update({ all: true });
                } else {
                    this.markRows(rows);
                }
            }
            release();
        }
        return outcome.written;
    }

    /** Empty the cells — what Delete and cut do. */
    clearCells = (block: CellBlock<R>, reason: "clear" | "cut" = "clear"): boolean =>
        this.writeCells(block, () => undefined, reason, "columns");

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
        const given = valueOf(row, column, r, c);
        const copied = given instanceof CopiedValue ? given : undefined;
        const rawValue = copied ? copied.text : given;
        const previousValue = (row as any)[column.key];

        // A copied value is one that a column held, so there is nothing to make of it.
        const exact = copied && !column.validate && takesCopiedValue(column, copied);
        const value = exact
            ? copied.value
            : column.validate
              ? column.validate(column, row, rawValue)
              : parseValue(column, rawValue, previousValue);

        // `parseValue` returns undefined for a value that is not one of the column's options —
        // the one case the reference beeped at. Clearing a cell passes undefined in deliberately,
        // and is not a rejection.
        if (value === undefined && !exact && rawValue !== undefined && rawValue !== "") {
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

        if (sameValue(previousValue, value)) return;
        // Clearing a cell that has nothing in it changes nothing.
        if (rawValue === undefined && isNullOrUndefined(previousValue) && isNullOrUndefined(value)) {
            return;
        }

        outcome.reported = true;
        // The key now, and not when the batch began: a paste may have written it one cell ago.
        const rowKey = this.model.options.getRowKey(row);
        const { rows, structure, changes } = this.model.models;
        const { onEdit } = this.model.options;
        // As it is before the write: the row may move, and its key may be what is edited.
        const edit: CellEditEvent<R> | undefined =
            onEdit || changes.recording
                ? {
                      value,
                      previousValue,
                      row,
                      column,
                      columnKey: at.key,
                      rowKey,
                      rowIndex: ref.index,
                      colIndex,
                  }
                : undefined;
        const report = changes.recording && edit ? { ...edit } : undefined;
        const accepted = rows.reportEdit(row, () => edit && onEdit?.(edit));

        // The host may have replaced the row object in there. When the new one already holds
        // something else in this cell, that is the host's own version of the edit, and it stands.
        const now = ref.gone ? row : ref.row;
        // Only an explicit `false` rejects: a callback that returns nothing is the common case.
        const written = accepted !== false;
        if (written) {
            if (now === row || Object.is((now as any)[column.key], previousValue)) {
                (now as any)[column.key] = value;
            }
            outcome.written = true;
        }

        // Asked of the row and not of the answer: a host that returns `false` may have written the
        // value itself.
        const changed = !sameValue((now as any)[column.key], previousValue);
        if (written || changed) structure.newRowWritten(rowKey, [ref]);
        else structure.newRowReported(rowKey, column, previousValue);
        if (report && changed) changes.cellEdited(ref, report);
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
