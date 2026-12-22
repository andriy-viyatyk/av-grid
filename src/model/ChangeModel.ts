/**
 * What changed, and who changed it: the one owner of `onDataChange`, and of the source that
 * `onColumnsChange` names.
 *
 * Everything that changes the data runs inside an action. The outermost one is what the user or the
 * host did, so a paste that adds rows and columns and then writes a thousand cells is one event,
 * sent when all of it is done. What is recorded is what the data says afterwards and not what was
 * asked for: a refused edit changed nothing, and a value the host wrote itself is in there.
 *
 * Host code runs inside an action too, and may call the grid. Such a call is an action of its own
 * with an event of its own: the host did it, and not the user.
 *
 * Nothing is recorded for a grid without the callback. A paste of 100,000 rows makes no lists that
 * nobody reads.
 */

import type { CellEditEvent, ChangeSource, Column, DataChangeReason } from "../types";
import type { AVGridModel } from "./AVGridModel";
import type { RowRef } from "./RowsModel";

/** What the running action has changed so far. Rows as `RowRef`s: a host may replace the objects. */
interface Changes<R> {
    readonly edits: Array<{ readonly row: RowRef<R>; readonly edit: CellEditEvent<R> }>;
    readonly addedRows: RowRef<R>[];
    readonly deletedRows: R[];
    readonly addedColumns: Column<R>[];
    readonly deletedColumns: Column<R>[];
    /** Stop following `addedRows`. */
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
        // A row the host has removed since is not in the data any more.
        const edits = changes.edits
            .filter(({ row }) => !row.gone)
            .map(({ row, edit }) => Object.assign(edit, { row: row.row }));
        const addedRows = changes.addedRows.filter((row) => !row.gone).map((row) => row.row);
        const { deletedRows, addedColumns, deletedColumns } = changes;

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

    // -----------------------------------------------------------------------
    // Recording. Nothing happens outside an action that is listened to.
    // -----------------------------------------------------------------------

    cellEdited(row: RowRef<R>, edit: CellEditEvent<R>): void {
        this.changes?.edits.push({ row, edit });
    }

    rowsAdded(rows: readonly RowRef<R>[]): void {
        if (!this.changes || !rows.length) return;
        for (const row of rows) this.changes.addedRows.push(row);
        this.changes.untrack.push(this.model.models.rows.track(rows));
    }

    rowsDeleted(rows: readonly R[]): void {
        for (const row of rows) this.changes?.deletedRows.push(row);
    }

    columnsAdded(columns: readonly Column<R>[]): void {
        this.changes?.addedColumns.push(...columns);
    }

    columnsDeleted(columns: readonly Column<R>[]): void {
        this.changes?.deletedColumns.push(...columns);
    }
}
