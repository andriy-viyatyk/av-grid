/**
 * What changed, and who changed it: the one owner of `onDataChange`, and of the source that
 * `onColumnsChange` names.
 *
 * Everything that changes the data runs inside an action. The outermost one is what the user or the
 * host did, so a paste that adds rows and columns and then writes a thousand cells is one event,
 * sent when all of it is done. What is recorded is what the data says afterwards and not what was
 * asked for: a refused edit changed nothing, and a value the host wrote itself is in there. Every list is
 * read from the data when the event is sent, because host code may have changed more since.
 *
 * Host code runs inside an action too, and may call the grid. Such a call is an action of its own
 * with an event of its own: the host did it, and not the user.
 *
 * Nothing is recorded for a grid without the callback. A paste of 100,000 rows makes no lists that
 * nobody reads.
 */

import { sameValue } from "../cellValue";
import type { CellEditEvent, ChangeSource, Column, DataChangeReason } from "../types";
import type { AVGridModel } from "./AVGridModel";
import type { RowRef } from "./RowsModel";

/** What the running action has changed so far. Rows as `RowRef`s: a host may replace the objects. */
interface Changes<R> {
    readonly edits: Array<{ readonly row: RowRef<R>; readonly edit: CellEditEvent<R> }>;
    readonly addedRows: RowRef<R>[];
    readonly deletedRows: R[];
    /** The host's rows once those were gone. */
    rowsLeft?: readonly R[];
    readonly addedColumns: Column<R>[];
    readonly deletedColumns: Column<R>[];
    /** Stop following the rows. See `follow`. */
    readonly untrack: Array<() => void>;
}

export class ChangeModel<R> {
    readonly model: AVGridModel<R>;

    /** Who is acting now. Read it before a wait: afterwards it may be somebody else. */
    source: ChangeSource = "user";
    private changes?: Changes<R>;

    constructor(model: AVGridModel<R>) {
        this.model = model;
    }

    /** Is there anything to record? Ask before building what is recorded. */
    get recording(): boolean {
        return this.changes !== undefined;
    }

    /** Run what the host called a public method for. */
    fromApi = <T>(run: () => T): T => this.within("api", undefined, run);

    /**
     * Run one change of the data: as a part of the action that is running, or as an action of its own
     * when there is none, or when that one is somebody else's.
     */
    action = <T>(reason: DataChangeReason, run: () => T, source = this.source): T => {
        if (this.changes && source === this.source) return run();
        if (!this.model.options.onDataChange) return this.within(source, undefined, run);

        const changes: Changes<R> = {
            edits: [],
            addedRows: [],
            deletedRows: [],
            addedColumns: [],
            deletedColumns: [],
            untrack: [],
        };
        try {
            return this.within(source, changes, run);
        } finally {
            // Also when a callback threw: what was changed before that is changed.
            this.report(reason, source, changes);
        }
    };

    private within<T>(source: ChangeSource, changes: Changes<R> | undefined, run: () => T): T {
        const outer = { source: this.source, changes: this.changes };
        this.source = source;
        this.changes = changes;
        try {
            return run();
        } finally {
            this.source = outer.source;
            this.changes = outer.changes;
        }
    }

    private report(reason: DataChangeReason, source: ChangeSource, changes: Changes<R>): void {
        for (const untrack of changes.untrack) untrack();
        const columns = new Map(this.model.options.columns.map((c) => [String(c.key), c]));

        // A row the host has removed since is not in the data any more, and a cell may hold another
        // value than the one that was written: the first one again, for example.
        const edits = changes.edits
            .filter(({ row }) => !row.gone)
            .map(({ row, edit }) =>
                Object.assign(edit, {
                    value: (row.row as any)[edit.columnKey],
                    row: row.row,
                    column: columns.get(edit.columnKey) ?? edit.column,
                }),
            )
            .filter((edit) => !sameValue(edit.value, edit.previousValue));
        // In the order they are displayed in, the hidden ones last. The blank row that is written into
        // counts as added only then, after the rows that a paste put behind it.
        const place = ({ index }: RowRef<R>): number => (index < 0 ? Infinity : index);
        const addedRows = changes.addedRows
            .filter((row) => !row.gone)
            .sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
            .map((row) => row.row);
        const deletedRows = this.stillDeleted(changes);
        const addedColumns = changes.addedColumns.flatMap((c) => columns.get(String(c.key)) ?? []);
        const deletedColumns = changes.deletedColumns.filter((c) => !columns.has(String(c.key)));

        const lists = [edits, addedRows, deletedRows, addedColumns, deletedColumns];
        if (this.model.disposed || lists.every((list) => !list.length)) return;
        this.model.options.onDataChange?.({
            reason,
            source,
            edits,
            addedRows,
            deletedRows,
            addedColumns,
            deletedColumns,
        });
    }

    /** Without the rows that a callback has put back. Looked for only when there are other rows. */
    private stillDeleted({ deletedRows, rowsLeft }: Changes<R>): R[] {
        const { rows, getRowKey } = this.model.options;
        if (!deletedRows.length || rows === rowsLeft) return deletedRows;
        const keys = new Set(rows.map(getRowKey));
        return deletedRows.filter((row) => !keys.has(getRowKey(row)));
    }

    // -----------------------------------------------------------------------
    // Recording. Nothing happens outside an action that is listened to.
    // -----------------------------------------------------------------------

    /** The caller has given `follow` the row. */
    cellEdited(row: RowRef<R>, edit: CellEditEvent<R>): void {
        this.changes?.edits.push({ row, edit });
    }

    /** Keep these references right until the event is sent, also after the caller is done with them. */
    follow(rows: readonly RowRef<R>[]): void {
        this.changes?.untrack.push(this.model.models.rows.track(rows));
    }

    rowsAdded(rows: readonly RowRef<R>[]): void {
        if (!this.changes || !rows.length) return;
        for (const row of rows) this.changes.addedRows.push(row);
        this.follow(rows);
    }

    /** `left` is the host's array without them. */
    rowsDeleted(rows: readonly R[], left: readonly R[]): void {
        if (!this.changes) return;
        for (const row of rows) this.changes.deletedRows.push(row);
        this.changes.rowsLeft = left;
    }

    columnsAdded(columns: readonly Column<R>[]): void {
        this.changes?.addedColumns.push(...columns);
    }

    columnsDeleted(columns: readonly Column<R>[]): void {
        this.changes?.deletedColumns.push(...columns);
    }
}
