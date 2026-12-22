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
 * 2. **The index is a display index**, and it is good for one moment. Everything public in this library
 *    counts displayed rows, and `onAddRows` may change them. So the place is the row that is there, and
 *    the new rows are `RowRef`s: what comes after asks those, and never counts from the index again.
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
    addRows = (rows: R[], index?: number, withFocus = false): R[] => {
        if (!rows.length) return [];
        return this.addRefs(rows, index, withFocus, false).length ? rows : [];
    };

    /** `addRows`, answered with where the rows are now. Track them before host code runs again. */
    private addRefs(
        rows: R[],
        index: number | undefined,
        withFocus: boolean,
        provisional: boolean,
    ): RowRef<R>[] {
        return this.model.models.changes.action("addRows", () =>
            this.insertRows(rows, index, withFocus, provisional),
        );
    }

    private insertRows(
        rows: R[],
        index: number | undefined,
        withFocus: boolean,
        provisional: boolean,
    ): RowRef<R>[] {
        const { changes, focus, rows: rowsModel } = this.model.models;
        const count = this.model.data.rows.length;
        let at = index === undefined ? count : Math.max(0, Math.min(index, count));

        const event: AddRowsEvent<R> = { rows, index: at };
        if (provisional) event.provisional = true;
        // In front of the row that is there now, wherever the callback puts it. At the end is at the end.
        const behind = rowsModel.refs(at);
        const untrackBehind = rowsModel.track(behind);
        try {
            if (this.model.options.onAddRows?.(event) === false) return [];
        } finally {
            untrackBehind();
        }
        const countNow = this.model.data.rows.length;
        if (!behind.length) at = countNow;
        else at = behind[0].index < 0 ? Math.min(at, countNow) : behind[0].index;

        // The callback has filled the rows in by now, their key too.
        const { getRowKey } = this.model.options;
        const refs = rows.map((row, i): RowRef<R> => ({
            row,
            key: getRowKey(row),
            index: at + i,
            gone: false,
        }));
        const untrack = rowsModel.track(refs);
        try {
            // The grid's own blank row is not data yet. `newRowWritten` reports it when it is.
            if (!provisional) changes.rowsAdded(refs);
            rowsModel.insertRows(refs, at);

            const last = refs[refs.length - 1];
            if (withFocus && last && refs[0].index >= 0 && last.index >= 0) {
                focus.focusNewRows(refs[0].index, last.index, focus.focus);
                this.model.renderModel?.scrollToRow(this.model.dataRowToGridRow(last.index));
            }
        } finally {
            untrack();
        }
        return refs;
    }

    /** Insert `count` blank rows, built by `options.newRow`. */
    addBlankRows = (count = 1, index?: number, withFocus = true): R[] =>
        count < 1 ? [] : this.addRows(this.newRows(count, index), index, withFocus);

    /**
     * Blank rows at the end, for a paste that needs them. Fewer than asked for when the host refuses.
     * As with `addRefs`: track them before host code runs again.
     */
    appendBlankRows = (count: number): RowRef<R>[] =>
        this.addRefs(this.newRows(count), undefined, false, false);

    private newRows(count: number, index = this.model.data.rows.length): R[] {
        const { newRow } = this.model.options;
        return newRow
            ? Array.from({ length: count }, (_, i) => newRow(index + i))
            : this.blankRows(count);
    }

    /**
     * One blank row at the end, as a side effect of navigating off it — ArrowDown or Tab past
     * the last cell. `provisional` in the events, until something is entered into it.
     *
     * Marked as *the* new row, and no second one is offered until it has been edited. Without
     * that, holding ArrowDown at the bottom of the grid manufactures a hundred empty rows,
     * which is the reference's guard and worth keeping.
     *
     * Returns where the row is, or `undefined` when there is none.
     */
    addTrailingRow = (): RowRef<R> | undefined => {
        if (!this.canAddRows) return undefined;
        const { newRowKey, rows: displayed } = this.model.data;
        if (newRowKey !== undefined) {
            const index = this.displayIndexOfKey(newRowKey);
            if (index >= 0 && !this.hostWroteNewRow(displayed[index])) return undefined;
            this.keepNewRow(newRowKey);
        }
        this.addingTrailingRow = true;
        try {
            const [row] = this.addRefs(this.newRows(1), undefined, false, true);
            // The host may have taken it away again, or replaced its object.
            if (!row || row.index < 0) return undefined;
            this.newRowReports = [];
            this.model.data.newRowKey = row.key;
            this.model.data.change();
            return row;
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
        const { getRowKey, onDeleteRows } = this.model.options;
        const { changes, focus, rows: rowsModel, selected } = this.model.models;
        const goes = (row: R): boolean => keys.has(getRowKey(row));

        const going = this.model.options.rows.filter(goes);
        if (!going.length) return false;
        const goingKeys = going.map(getRowKey);

        // The focus goes to the row behind the ones that go, or to the last one before them.
        const { minRow, minCol } = focus.selectedCount;
        const next = withFocus ? this.nextStaying(minRow, goes) : [];
        const untrack = rowsModel.track(next);
        try {
            const event: DeleteRowsEvent<R> = { rows: [...going], rowKeys: [...goingKeys] };
            if (provisional) event.provisional = true;
            if (onDeleteRows?.(event) === false) return false;

            // Looked at again, because the callback may have handed over newer rows: those are the
            // ones that stay, and the ones that go.
            const gone = new Set(going);
            const newer = new Map<string, R>();
            const kept = this.model.options.rows.filter((row) => {
                if (gone.has(row)) return false;
                if (!goes(row)) return true;
                gone.add(row);
                newer.set(getRowKey(row), row);
                return false;
            });
            for (const row of this.model.data.rows) {
                if (!gone.has(row) && goes(row)) gone.add(row);
            }

            const { newRowKey } = this.model.data;
            if (newRowKey && keys.has(newRowKey)) this.model.data.newRowKey = undefined;
            if (changes.recording && !provisional) {
                changes.rowsDeleted(
                    going
                        .map((row, i) => newer.get(goingKeys[i]) ?? row)
                        // A blank row nobody was told about does not go either.
                        .filter((_, i) => goingKeys[i] !== newRowKey),
                    kept,
                );
            }
            selected.deselect(rowKeys);
            // An open editor on one of these rows is closed in here: its row is gone. One on any
            // other row stays open.
            rowsModel.removeRows(gone, kept);

            if (withFocus) {
                const left = this.model.data.rows.length;
                const index = next.length ? next[0].index : -1;
                if (!left) focus.clearFocus();
                else focus.focusCell(index < 0 ? Math.min(minRow, left - 1) : index, minCol);
            }
        } finally {
            untrack();
        }
        return true;
    }

    /** The displayed row at this index or behind it that stays, or else the last one before it. */
    private nextStaying(index: number, goes: (row: R) => boolean): RowRef<R>[] {
        const { rows } = this.model.data;
        let at = index;
        while (at < rows.length && goes(rows[at])) at++;
        if (at >= rows.length) at = index - 1;
        while (at >= 0 && goes(rows[at])) at--;
        return this.model.models.rows.refs(at);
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
        const at = placeForColumns(columns, existing, index);
        const behind = existing[at];

        if (this.model.options.onAddColumns?.({ columns, index: at }) === false) {
            return [];
        }

        // Read again: the callback may have changed the columns, and what it made of them stays. The
        // new ones go in front of the column they were asked for, and only once.
        const added = new Set(columns.map((c) => String(c.key)));
        const next = this.model.options.columns.filter((c) => !added.has(String(c.key)));
        const place = behind ? next.findIndex((c) => c.key === behind.key) : -1;
        next.splice(placeForColumns(columns, next, place < 0 ? index : place), 0, ...columns);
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

        // Read again: the callback may have changed the columns that stay.
        this.model.models.changes.columnsDeleted(columns);
        this.model.models.columns.setColumns(
            this.model.options.columns.filter((c) => !keys.has(String(c.key))),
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

/**
 * Where new columns go. Unpinned columns cannot land inside the trailing `pinned: "right"` run:
 * "append" means "after the last scrolling column", or the tail would silently stop being trailing.
 * Columns that are themselves pinned right may go all the way to the end.
 */
function placeForColumns<R>(
    columns: readonly Column<R>[],
    existing: readonly Column<R>[],
    index: number | undefined,
): number {
    const limit = columns.every((c) => c.pinned === "right")
        ? existing.length
        : existing.length - trailingPinnedRight(existing);
    return index === undefined ? limit : Math.max(0, Math.min(index, limit));
}
