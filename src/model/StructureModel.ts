/**
 * Rows and columns added and removed — changes to the grid's *shape* rather than its values.
 *
 * This is where `AVGridActions.ts` finally landed. The reference class was deferred twice
 * (tasks 10 and 12) because everything else on it turned out to be direct event wiring; what
 * was left was `addRows` / `addNewRow` / `addNewColumns` / `deleteRows` / `deleteColumns`, and
 * those five are this file. `AVGridActions` itself is not ported: the name says "actions"
 * without saying which, and half its members already live where they belong.
 *
 * The semantics diverge from the reference in the same way `onEdit` does, and for the same
 * reason. There, `onAddRows` was the host *producing* rows for a grid that owned none:
 *
 * ```ts
 * onAddRows: (count, insertIndex) => R[]     // reference — the host makes the rows
 * ```
 *
 * Here the grid owns its rows, so it makes them and the callback *observes*, with `false` to
 * refuse:
 *
 * ```js
 * onAddRows: (e) => { e.rows.forEach(fill); }        // fill them in
 * onDeleteRows: (e) => confirm(`Delete ${e.rows.length}?`)   // or refuse
 * ```
 *
 * Every addition and deletion is an action of `ChangeModel`, which reports it once it is done.
 *
 * Three things every path through here has to get right:
 *
 * 1. **Adding while sorted or filtered freezes the row order.** A blank row inserted into a
 *    sorted grid sorts to wherever an empty field belongs — usually the top or the bottom,
 *    never where the user put it — and a filtered grid drops it outright, so the user clicks
 *    *add row* and nothing appears. `freezeRows()` holds the order until the sort,
 *    the search or a filter changes.
 * 2. **The index is a display index.** Everything public in this library counts displayed rows;
 *    `sourceIndex` translates once, at the boundary.
 * 3. **A deleted row is deselected.** Its key would otherwise sit in the checkbox selection
 *    matching nothing, and `getSelected().length` would stop agreeing with
 *    `getSelectedRows().length`.
 */

import { isCommandKey } from "../core/keys";
import { isChromeColumn, trailingPinnedRight } from "../gridUtils";
import type { AddRowsEvent, Column, DeleteRowsEvent } from "../types";
import { AVGridError, inferRowKeyProperty } from "../validate";
import type { AVGridModel } from "./AVGridModel";
import type { RowRef } from "./RowsModel";

export class StructureModel<R> {
    readonly model: AVGridModel<R>;

    /** Counter behind the default `newRow` / `newColumn` keys. Per grid, so it stays short. */
    private nextPlaceholder = 1;
    private rowKeyProperty?: string | null;

    /**
     * True for the duration of `addTrailingRow`.
     *
     * Adding rows re-validates the focus, and a re-validation that lands on the same cell can
     * still reach `dropUntouchedTrailingRow` — at a moment when the row has been added and the
     * focus has *not* yet moved onto it, so the drop would undo the add it is part of. The
     * reference never had to think about it: React had already finished the render before its
     * effect ran.
     */
    private addingTrailingRow = false;

    /** Edits of the blank trailing row whose write was left to the host. */
    private newRowReports: Array<{
        rowKey: string;
        key: keyof R | string;
        previousValue: unknown;
    }> = [];

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.events.content.onKeyDown.subscribe(this.onContentKeyDown);
    }

    // -----------------------------------------------------------------------
    // Rows
    // -----------------------------------------------------------------------

    /**
     * Insert rows at a display index, or append when the index is omitted.
     *
     * Returns the rows that were inserted — empty when `onAddRows` refused them.
     */
    addRows = (rows: R[], index?: number, withFocus = false, provisional = false): R[] => {
        if (!rows.length) return [];
        return this.model.models.changes.action("addRows", () =>
            this.insertRows(rows, index, withFocus, provisional),
        );
    };

    private insertRows(
        rows: R[],
        index: number | undefined,
        withFocus: boolean,
        provisional: boolean,
    ): R[] {
        const { changes } = this.model.models;
        const displayed = this.model.data.rows;
        const at =
            index === undefined
                ? displayed.length
                : Math.max(0, Math.min(index, displayed.length));

        const event: AddRowsEvent<R> = { rows, index: at };
        if (provisional) event.provisional = true;
        if (this.model.options.onAddRows?.(event) === false) return [];

        this.model.models.rows.freezeRows();

        const source = [...this.model.options.rows];
        source.splice(this.sourceIndex(at), 0, ...rows);
        this.model.options.rows = source;

        // Frozen rows are maintained through this event by `RowsModel`, which splices them in
        // at the same display index; unfrozen ones are recomputed by `updateRows` below.
        this.model.events.onRowsAdded.send({ rows, insertIndex: at });
        this.model.models.rows.updateRows();
        // The grid's own blank row is not data yet. `newRowWritten` reports it when it is.
        if (changes.recording && !provisional) {
            changes.rowsAdded(this.model.models.rows.refs(at, at + rows.length - 1));
        }

        if (withFocus) {
            this.model.models.focus.focusNewRows(
                at,
                rows.length,
                this.model.models.focus.focus,
            );
            this.model.renderModel?.scrollToRow(
                this.model.dataRowToGridRow(at + rows.length - 1),
            );
        }

        return rows;
    }

    /** Insert `count` blank rows, built by `options.newRow`. */
    addBlankRows = (
        count = 1,
        index?: number,
        withFocus = true,
        provisional = false,
    ): R[] => {
        if (count < 1) return [];
        const displayed = this.model.data.rows;
        const at = index === undefined ? displayed.length : index;
        const { newRow } = this.model.options;
        const rows = newRow
            ? Array.from({ length: count }, (_, i) => newRow(at + i))
            : this.blankRows(count);
        return this.addRows(rows, index, withFocus, provisional);
    };

    /**
     * One blank row at the end, as a side effect of navigating off it — ArrowDown or Tab past
     * the last cell. `provisional` in the events, until something is entered into it.
     *
     * Marked as *the* new row, and no second one is offered until it has been edited. Without
     * that, holding ArrowDown at the bottom of the grid manufactures a hundred empty rows,
     * which is the reference's guard and worth keeping.
     */
    addTrailingRow = (): R[] => {
        if (!this.canAddRows) return [];
        const { newRowKey, rows: displayed } = this.model.data;
        if (newRowKey !== undefined) {
            const index = this.displayIndexOfKey(newRowKey);
            if (index >= 0 && !this.hostWroteNewRow(displayed[index])) return [];
            this.keepNewRow(newRowKey);
        }
        this.addingTrailingRow = true;
        try {
            const rows = this.addBlankRows(1, undefined, false, true);
            if (rows.length) {
                this.newRowReports = [];
                this.model.data.newRowKey = this.model.options.getRowKey(rows[0]);
                this.model.data.change();
            }
            return rows;
        } finally {
            this.addingTrailingRow = false;
        }
    };

    /**
     * Take the trailing row back if the focus left it without anyone typing in it.
     *
     * Holding ArrowDown to scroll is how a user reads the bottom of a grid, and the last press
     * lands on a row that only exists because of the press. Leaving it behind means the user has
     * to notice it and press ctrl+Delete; the reference deletes it, and this is that effect —
     * `EffectsModel`'s `useEffect([focus])` — called from the one place the focus can move.
     *
     * `newRowKey` is the temporary mark: `addTrailingRow` sets it, `newRowWritten` clears it on the
     * first write, so a row still carrying it has never been edited by the grid. A host that owns
     * its writes may have written into it all the same — see `newRowReported`.
     *
     * `leaving` says that the focus goes out of the grid, so the row goes although it is selected.
     */
    dropUntouchedTrailingRow = (leaving = false): void => {
        const newRowKey = this.model.data.newRowKey;
        if (newRowKey === undefined || this.addingTrailingRow) return;

        const index = this.displayIndexOfKey(newRowKey);
        if (index < 0) {
            // No longer on display — a filter hid it, or the host replaced its rows. The mark
            // would otherwise block the next trailing row for the life of the grid.
            this.keepNewRow(newRowKey);
            return;
        }

        // The selection, not just the focused cell: a range dragged up off the new row still has
        // it selected, and deleting a row out from under a live selection is not the deal.
        const { rows, minRow } = this.model.models.focus.selectedCount;
        if (!leaving && rows > 0 && index >= minRow && index < minRow + rows) return;

        if (this.hostWroteNewRow(this.model.data.rows[index])) {
            this.keepNewRow(newRowKey);
            return;
        }

        // Cleared *before* the delete rather than by it: `deleteRows` moves the focus, which
        // comes back through here, and this mark is the only thing that says there is work to
        // do. The reference clears it first for the same reason.
        this.model.data.newRowKey = undefined;
        this.model.data.change();
        this.deleteRows([newRowKey], false, true);
    };

    /**
     * A value was written into a row. A blank row that has been typed into is no longer *the*
     * blank row, so navigating off the end of the grid may offer another. And it is data from now
     * on, so this is when it counts as added. `row` is that row, if the grid still has it.
     */
    newRowWritten = (rowKey: string, row: readonly RowRef<R>[]): void => {
        if (this.model.data.newRowKey !== rowKey) return;
        this.model.data.newRowKey = undefined;
        this.model.data.change();
        const { changes } = this.model.models;
        changes.action("addRows", () => changes.rowsAdded(row));
    };

    /** The blank row stays without the grid having written into it. */
    private keepNewRow(rowKey: string): void {
        const row = this.model.models.rows.refByKey(rowKey);
        this.newRowWritten(rowKey, row ? [row] : []);
    }

    /**
     * `onEdit` returned `false` for a cell. That is a refusal, or a host that writes the value
     * itself — now, or when its own state comes back round. Nobody says which, so the cell is
     * looked at again when the row would be dropped.
     */
    newRowReported = (rowKey: string, column: Column<R>, previousValue: unknown): void => {
        if (this.model.data.newRowKey !== rowKey) return;
        this.newRowReports.push({ rowKey, key: column.key, previousValue });
    };

    private hostWroteNewRow(row: R): boolean {
        const { newRowKey } = this.model.data;
        return this.newRowReports.some(
            (r) =>
                r.rowKey === newRowKey && !Object.is((row as any)[r.key], r.previousValue),
        );
    }

    /** Delete rows by key. Returns whether anything went. */
    deleteRows = (rowKeys: string[], withFocus = false, provisional = false): boolean => {
        if (!rowKeys.length) return false;
        return this.model.models.changes.action("deleteRows", () =>
            this.removeRows(rowKeys, withFocus, provisional),
        );
    };

    private removeRows(rowKeys: string[], withFocus: boolean, provisional: boolean): boolean {
        const keys = new Set(rowKeys);
        const getRowKey = this.model.options.getRowKey;

        // One pass, not two: `getRowKey` is a host callback and the source array is however
        // long the host's data is. Splitting it into "what goes" and "what stays" here means a
        // 100k-row delete calls it 100k times rather than 200k.
        const rows: R[] = [];
        const kept: R[] = [];
        for (const row of this.model.options.rows) {
            (keys.has(getRowKey(row)) ? rows : kept).push(row);
        }
        if (!rows.length) return false;

        const event: DeleteRowsEvent<R> = { rows, rowKeys: rows.map(getRowKey) };
        if (provisional) event.provisional = true;
        if (this.model.options.onDeleteRows?.(event) === false) return false;

        // Read before the rows go, so the focus can land where the deleted block was.
        const { minRow, minCol } = this.model.models.focus.selectedCount;

        // An open editor on one of these rows is closed by `updateRows` below, which finds that
        // its row is gone. An editor on any other row stays open.
        this.model.options.rows = kept;
        const { newRowKey } = this.model.data;
        if (newRowKey && keys.has(newRowKey)) this.model.data.newRowKey = undefined;
        // A blank row nobody was told about does not go either.
        const { changes } = this.model.models;
        if (changes.recording && !provisional) {
            changes.rowsDeleted(
                rows.filter((_, i) => event.rowKeys[i] !== newRowKey),
            );
        }
        this.model.models.selected.deselect(rowKeys);
        this.model.events.onRowsDeleted.send({ rowKeys });
        this.model.models.rows.updateRows();

        if (withFocus) {
            const left = this.model.data.rows.length;
            if (!left) this.model.models.focus.clearFocus();
            else this.model.models.focus.focusCell(Math.min(minRow, left - 1), minCol);
        }

        return true;
    }

    /**
     * Insert blank rows *above* the selection, as many as it covers — what ctrl+Insert does.
     *
     * Public because the context menu offers the same action, and the alternative was for it to
     * work out the insert index itself. One caller of `selectedCount` is enough.
     */
    insertRowsAtSelection = (count?: number): R[] => {
        if (!this.canAddRows) return [];
        const { rows, minRow } = this.model.models.focus.selectedCount;
        return this.addBlankRows((count ?? rows) || 1, minRow);
    };

    /** Insert blank columns before the selection — ctrl+shift+Insert. */
    insertColumnsAtSelection = (count?: number): Column<R>[] => {
        if (!this.canAddColumns) return [];
        const { columns, minCol } = this.model.models.focus.selectedCount;
        return this.addBlankColumns((count ?? columns) || 1, this.hostIndex(minCol));
    };

    /** Delete whatever the cell selection covers — what ctrl+Delete does. */
    deleteSelectedRows = (): boolean => {
        const selection = this.model.models.focus.getGridSelection();
        if (!selection?.rows.length) return false;
        // An id edited in place may repeat another one by now, and the rows go by key.
        this.model.models.rows.checkRowKeys(true);
        const getRowKey = this.model.options.getRowKey;
        return this.deleteRows(selection.rows.map(getRowKey), true);
    };

    // -----------------------------------------------------------------------
    // Columns
    // -----------------------------------------------------------------------

    /** Insert columns at an index into `grid.getColumns()`, or append. */
    addColumns = (columns: Column<R>[], index?: number): Column<R>[] => {
        if (!columns.length) return [];
        return this.model.models.changes.action("addColumns", () =>
            this.insertColumns(columns, index),
        );
    };

    private insertColumns(columns: Column<R>[], index: number | undefined): Column<R>[] {
        const existing = this.model.options.columns;
        this.checkNewKeys(columns, existing);
        // Unpinned columns cannot land inside the trailing `pinned: "right"` run — "append"
        // means "after the last scrolling column", or the tail would silently stop being
        // trailing. Columns that are themselves pinned right may go all the way to the end.
        const limit = columns.every((c) => c.pinned === "right")
            ? existing.length
            : existing.length - trailingPinnedRight(existing);
        const at =
            index === undefined ? limit : Math.max(0, Math.min(index, limit));

        if (this.model.options.onAddColumns?.({ columns, index: at }) === false) {
            return [];
        }

        const next = [...existing];
        next.splice(at, 0, ...columns);
        this.model.models.changes.columnsAdded(columns);
        this.model.models.columns.setColumns(next);
        this.model.update({ all: true });
        return columns;
    }

    /** Two columns with one key would show, sort and edit the same values. */
    private checkNewKeys(columns: readonly Column<R>[], existing: readonly Column<R>[]): void {
        const taken = new Set(existing.map((c) => String(c.key)));
        for (const column of columns) {
            const key = column?.key;
            if (typeof key !== "string" || !key || taken.has(key)) {
                throw new AVGridError(
                    `Cannot add a column with the key ${JSON.stringify(key)}: ` +
                        `a column needs a key that no other column has. ` +
                        `If it came from \`newColumn\`, build the key from the index it is given.`,
                );
            }
            taken.add(key);
        }
    }

    /** Insert `count` blank columns, built by `options.newColumn`. */
    addBlankColumns = (count = 1, index?: number): Column<R>[] => {
        if (count < 1) return [];
        return this.addColumns(this.blankColumns(count), index);
    };

    deleteColumns = (columnKeys: string[]): boolean => {
        if (!columnKeys.length) return false;
        return this.model.models.changes.action("deleteColumns", () =>
            this.removeColumns(columnKeys),
        );
    };

    private removeColumns(columnKeys: string[]): boolean {
        const keys = new Set(columnKeys);
        const existing = this.model.options.columns;
        const columns = existing.filter((c) => keys.has(String(c.key)));
        if (!columns.length) return false;

        if (
            this.model.options.onDeleteColumns?.({
                columns,
                columnKeys: columns.map((c) => String(c.key)),
            }) === false
        ) {
            return false;
        }

        this.model.models.changes.columnsDeleted(columns);
        this.model.models.columns.setColumns(
            existing.filter((c) => !keys.has(String(c.key))),
        );
        this.model.update({ all: true });
        return true;
    }

    /** Delete the columns the cell selection covers — ctrl+shift+Delete. */
    deleteSelectedColumns = (): boolean => {
        const selection = this.model.models.focus.getGridSelection();
        if (!selection?.columns.length) return false;
        // The checkbox column is the grid's, not the host's, and a range can still cover it.
        const keys = selection.columns
            .filter((c) => !isChromeColumn(c))
            .map((c) => String(c.key));
        return this.deleteColumns(keys);
    };

    // -----------------------------------------------------------------------
    // What the user is allowed to do
    // -----------------------------------------------------------------------

    get canAddRows(): boolean {
        return Boolean(this.model.options.canAddRows);
    }
    get canDeleteRows(): boolean {
        return Boolean(this.model.options.canDeleteRows);
    }
    get canAddColumns(): boolean {
        return Boolean(this.model.options.canAddColumns);
    }
    get canDeleteColumns(): boolean {
        return Boolean(this.model.options.canDeleteColumns);
    }

    // -----------------------------------------------------------------------
    // Keyboard
    // -----------------------------------------------------------------------

    /**
     * The four structural chords. The *navigation* ones — ArrowDown and Tab off the end of the
     * grid, ctrl+→ off the last column — live in `FocusModel`, next to the movement they are a
     * continuation of.
     */
    private onContentKeyDown = (e: KeyboardEvent): void => {
        if (!isCommandKey(e)) return;

        // NumLock makes Numpad0 and NumpadDecimal type digits. The reference checked this and
        // it matters: without it, ctrl+0 in a numeric keypad layout inserts a row.
        const numLock = e.getModifierState?.("NumLock") ?? false;

        if (e.code === "Insert" || (e.code === "Numpad0" && !numLock)) {
            if (e.shiftKey ? !this.canAddColumns : !this.canAddRows) return;
            e.preventDefault();
            if (e.shiftKey) this.insertColumnsAtSelection();
            else this.insertRowsAtSelection();
            return;
        }

        if (e.code === "Delete" || (e.code === "NumpadDecimal" && !numLock)) {
            if (e.shiftKey ? !this.canDeleteColumns : !this.canDeleteRows) return;
            e.preventDefault();
            if (e.shiftKey) this.deleteSelectedColumns();
            else this.deleteSelectedRows();
        }
    };

    // -----------------------------------------------------------------------
    // Internals
    // -----------------------------------------------------------------------

    /**
     * Where a display index falls in `options.rows`.
     *
     * `indexOf` is O(rows), which on 100k rows is a fraction of a millisecond and happens once
     * per insert — as against keeping a permanent index that every sort and filter would have
     * to maintain.
     */
    private sourceIndex(displayIndex: number): number {
        const displayed = this.model.data.rows;
        const source = this.model.options.rows;
        if (displayIndex >= displayed.length) return source.length;
        const at = source.indexOf(displayed[displayIndex]);
        return at < 0 ? source.length : at;
    }

    /**
     * Where a row key sits in the displayed rows, `-1` if it does not.
     *
     * The tail is checked first and answers every ordinary call in one comparison, because the
     * only row this is ever asked about is the one that was just appended. The scan behind it is
     * for the case where a sort has since moved it: O(rows), but reached only while an untouched
     * new row exists, and the delete it leads to costs the same order anyway.
     */
    private displayIndexOfKey(rowKey: string): number {
        const rows = this.model.data.rows;
        const getRowKey = this.model.options.getRowKey;
        const last = rows.length - 1;
        if (last < 0) return -1;
        if (getRowKey(rows[last]) === rowKey) return last;
        for (let i = 0; i < last; i++) {
            if (getRowKey(rows[i]) === rowKey) return i;
        }
        return -1;
    }

    /** A `data.columns` index as an index into the host's own columns. */
    private hostIndex(dataColIndex: number): number | undefined {
        const column = this.model.data.columns[dataColIndex];
        if (!column) return undefined;
        const at = this.model.options.columns.indexOf(column);
        return at < 0 ? undefined : at;
    }

    /**
     * Rows with nothing in them but a key of their own. With no key property to fill,
     * `inferGetRowKey` hands out identities per object and `{}` is already unique.
     */
    private blankRows(count: number): R[] {
        const property = this.keyProperty();
        if (!property) return Array.from({ length: count }, () => ({}) as R);

        // A saved `new-1` comes back with the data, while the counter starts over with each grid.
        // Read once per batch, not per row: a paste may add thousands.
        const taken = new Set(this.model.options.rows.map((row) => (row as any)?.[property]));
        return Array.from({ length: count }, () => {
            let key: string;
            do key = `new-${this.nextPlaceholder++}`;
            while (taken.has(key));
            return { [property]: key } as R;
        });
    }

    private keyProperty(): string | undefined {
        if (this.rowKeyProperty === undefined) {
            this.rowKeyProperty =
                inferRowKeyProperty(this.model.options.rows) ?? null;
        }
        return this.rowKeyProperty ?? undefined;
    }

    /**
     * `newColumn` is asked for the whole batch before any of it is added, so it cannot see its own
     * earlier answers. It gets a new index each time, and one more whenever the key it returns is
     * taken: a host that builds a key from the index finds a free one that way. A host that always
     * returns the same key is told so by `checkNewKeys`.
     */
    private blankColumns(count: number): Column<R>[] {
        const { newColumn, columns: existing } = this.model.options;
        const taken = new Set(existing.map((c) => String(c.key)));
        const keyOf = (column: Column<R> | undefined): string => String(column?.key);

        let index = existing.length;
        return Array.from({ length: count }, () => {
            let column: Column<R>;
            if (newColumn) {
                column = newColumn(index++);
                for (let tries = taken.size; tries > 0 && taken.has(keyOf(column)); tries--) {
                    column = newColumn(index++);
                }
            } else {
                do {
                    const n = this.nextPlaceholder++;
                    column = { key: `column${n}`, name: `Column ${n}` };
                } while (taken.has(keyOf(column)));
            }
            taken.add(keyOf(column));
            return column;
        });
    }
}
