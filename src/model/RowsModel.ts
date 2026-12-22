/**
 * Which rows are displayed, in what order.
 *
 * Ported from `AVGrid/model/RowsModel.ts`. The two `useEffect`s that re-ran the pipeline when
 * `rows`, `searchString`, `filters` or the sort changed become one method, `updateRows()`,
 * called from the places those things can actually change.
 *
 * The pipeline is filter → sort, and it always starts from `options.rows` rather than from
 * the previous result, so removing a filter restores rows that a previous pass dropped.
 *
 * `filterRows` returns the *same array* when there is nothing to apply, so an unsorted,
 * unfiltered `setRows()` on 100k rows copies nothing.
 *
 * ### Columns that changed
 *
 * A width or an order says nothing about the rows, and a hidden column only to a search. So a column
 * change does not simply run the pipeline again: this model compares what the search and the filters
 * read from the columns with what they read last time (`filterInputs`), and `SortColumnModel` does the
 * same for the sort.
 *
 * ### The order that is held steady
 *
 * Without it, editing the cell a grid is sorted or filtered by makes the row jump out from under
 * the cursor. This model owns the start *and* the end:
 *
 * | | |
 * |---|---|
 * | **starts** | an editor opens, or a batch of writes begins (`holdOrder`); a value is reported to the host, or rows are added (`freezeRows`) |
 * | **ends** | any change of sort, search or filter; a row set in which no displayed row is left; and, for an editor or a batch that changed nothing, when it is over |
 *
 * In between, `setRows()` is still a new row set: rows that are gone go, new ones appear, and the
 * ones that stay keep their place. See `steadyRows`.
 *
 * ### Rows the grid adds and deletes itself
 *
 * `insertRows` and `removeRows` do not run the pipeline. Exactly those rows come or go, and every other
 * one stays where it is, whatever was changed in place since the pipeline last ran: a row that nobody
 * asked for would move the ones behind it, in the middle of a step that names rows.
 *
 * ### Rows remembered across a change
 *
 * An open editor, a paste and a cut waiting for the clipboard all remember rows while host code
 * runs. They hold a `RowRef` and `track()` it, and this model — the only place the displayed rows
 * change — keeps it pointing at the same row, or marks it `gone`. An index kept anywhere else is
 * a value in the wrong row sooner or later.
 */

import { filterInputs, filterRows } from "../gridUtils";
import { recheckInferredRowKey, warnOnRepeatedRowKeys } from "../validate";
import type { Filter, SortColumn } from "../types";
import type { AVGridDataChangeEvent } from "./AVGridData";
import type { AVGridModel } from "./AVGridModel";
import { RowCarry } from "./RowCarry";

/** One row, remembered while the rows may change. Kept up to date while it is tracked. */
export interface RowRef<R> {
    /** The row object as it is now — a `setRows()` that rebuilt it put the new one here. */
    row: R;
    key: string;
    /** Where it is displayed, or `-1` while a search or a filter hides it. */
    index: number;
    /** The host's row set no longer has it. Final: a row that is gone does not come back. */
    gone: boolean;
}

export class RowsModel<R> {
    readonly model: AVGridModel<R>;

    /** A host's own `getRowKey` is checked once, on the first rows there are. */
    private hostKeysChecked = false;

    /** What the search and the filters read from the columns when the pipeline last ran. */
    private filteredBy: readonly unknown[] = [];
    /** New rows are in the options, and the columns they came with are about to run the pipeline. */
    private rowsTaken = false;

    // --- the order that is held steady ---
    /** Open `holdOrder()`s. */
    private holds = 0;
    /** Something was reported or added since the order froze, so the end of a hold keeps it. */
    private keepFrozen = false;
    /** The rows changed while frozen, so letting go has to run the pipeline that was skipped. */
    private pipelineSkipped = false;
    /** Rows reported to the host since the order froze. It may answer with a rebuilt object. */
    private reported = new Set<R>();

    // --- rows remembered across a change ---
    private readonly tracked = new Set<{ readonly refs: readonly RowRef<R>[] }>();
    /** The row whose `onEdit` is running right now. */
    private answering?: R;
    /** The host's rows as they were last seen. Kept only while something is held or tracked. */
    private lastSource?: readonly R[];

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.data.onChange.subscribe(this.onDataChange);
    }

    /** +1 for the header (grid row 0), + the footer rows pinned after the data. */
    get rowCount(): number {
        return (
            this.model.data.rows.length +
            1 +
            (this.model.options.footerRows?.length ?? 0)
        );
    }

    // -----------------------------------------------------------------------
    // Holding the order steady
    // -----------------------------------------------------------------------

    /**
     * Hold the current row order from here until the sort, the search or the filters change.
     *
     * For a change that was made: a value reported to the host, rows added. Something that only
     * *may* change a value takes `holdOrder()` instead.
     */
    freezeRows = (): void => {
        this.startFreeze();
        if (this.model.data.rowsFrozen) this.keepFrozen = true;
    };

    /**
     * Hold the current row order while an editor is open or a batch is written. Call the result
     * when it is over: the order is let go again, unless something was reported to the host or
     * added meanwhile, or the order was held already.
     */
    holdOrder = (): (() => void) => {
        this.startFreeze();
        this.holds++;
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            this.holds--;
            if (this.model.disposed) return;
            if (this.holds || this.keepFrozen || !this.model.data.rowsFrozen) return;
            const skipped = this.pipelineSkipped;
            this.clearFreeze();
            if (skipped) this.updateRows();
        };
    };

    private startFreeze(): void {
        if (this.model.data.rowsFrozen || !this.rearranges) return;

        this.rememberSource();
        this.model.data.rowsFrozen = true;
        this.model.data.change();
        this.model.update({ rows: [0] });
    }

    /**
     * Does anything come between the host's rows and the displayed ones? If not they are the same
     * array, and there is no order to hold. The external flags are not asked: `steadyRows` leaves an
     * order that is the host's alone.
     */
    private get rearranges(): boolean {
        const { searchString, filters } = this.model.options;
        return Boolean(this.model.state.get().sort || searchString?.length || filters?.length);
    }

    /**
     * Re-run the pipeline, ending any freeze first.
     *
     * What a filter, a search string or a sort change calls, because each of them *is* the
     * reason the freeze existed: the order the user asked to hold steady is the one they have
     * just replaced. The reference unfreezes from a `useEffect` on
     * `[searchString, filters, sortColumn]`; this is that effect, called from the places those
     * can change.
     */
    refilterRows = (): void => {
        this.clearFreeze();
        this.updateRows();
    };

    private clearFreeze = (): void => {
        if (!this.model.data.rowsFrozen) return;

        this.keepFrozen = false;
        this.pipelineSkipped = false;
        this.reported.clear();
        this.model.data.rowsFrozen = false;
        this.model.data.change();
        this.model.update({ rows: [0] });
    };

    // -----------------------------------------------------------------------
    // Rows remembered across a change
    // -----------------------------------------------------------------------

    /** References to the rows displayed at `start`…`end`, both included. Not tracked yet. */
    refs = (start: number, end = start): RowRef<R>[] => {
        const { getRowKey } = this.model.options;
        const refs: RowRef<R>[] = [];
        for (let index = start; index <= end; index++) {
            const row = this.model.data.rows[index];
            if (row !== undefined) refs.push({ row, key: getRowKey(row), index, gone: false });
        }
        return refs;
    };

    /** The row with this key, displayed or not. Every row is asked for its key until it is found. */
    refByKey = (rowKey: string): RowRef<R> | undefined => {
        const { getRowKey, rows } = this.model.options;
        const hasKey = (row: R): boolean => getRowKey(row) === rowKey;
        const index = this.model.data.rows.findIndex(hasKey);
        const row = index >= 0 ? this.model.data.rows[index] : rows.find(hasKey);
        return row === undefined ? undefined : { row, key: rowKey, index, gone: false };
    };

    /** Keep these references right until the returned function is called. */
    track = (refs: readonly RowRef<R>[]): (() => void) => {
        this.rememberSource();
        // An object per call: a caller may track what another one tracks already.
        const entry = { refs };
        this.tracked.add(entry);
        return () => {
            this.tracked.delete(entry);
        };
    };

    /**
     * Run the host's answer to an edit of `row`.
     *
     * The order is held before the host hears of the edit, because a host that owns the write
     * replaces its rows right inside the callback. And the row is named, because that is how a
     * rebuilt object without an id of its own is recognised as this row (see `RowCarry`).
     */
    reportEdit = <T>(row: R, tell: () => T): T => {
        this.freezeRows();
        if (this.model.data.rowsFrozen) this.reported.add(row);

        const outer = this.answering;
        this.answering = row;
        try {
            return tell();
        } finally {
            this.answering = outer;
        }
    };

    /**
     * Point every tracked reference at where its row is now. `find` answers what has become of a row,
     * `undefined` when it is gone. `rebuilt` says that this is a new row set, where another object with
     * the same key in the same place is the same row.
     */
    private followRows(find: (row: R) => R | undefined, rebuilt: boolean): void {
        if (!this.tracked.size) return;

        const { getRowKey } = this.model.options;
        const shown = this.model.data.rows;
        const { answering } = this;
        let answered: RowRef<R> | undefined;
        // One row is looked for. For more of them it pays to write down where all are.
        let lookups = 0;
        let places: Map<R, number> | undefined;
        const placeOf = (row: R): number => {
            if (++lookups <= 2) return shown.indexOf(row);
            places ??= new Map(shown.map((r, i) => [r, i]));
            return places.get(row) ?? -1;
        };

        for (const { refs } of this.tracked) {
            for (const ref of refs) {
                if (ref.gone) continue;
                if (ref.row === answering) answered = ref;

                const here = shown[ref.index];
                if (here !== ref.row) {
                    const moved = rebuilt ? -1 : placeOf(ref.row);
                    if (moved >= 0) {
                        ref.index = moved;
                    } else if (
                        rebuilt &&
                        here !== undefined &&
                        getRowKey(here) === getRowKey(ref.row)
                    ) {
                        ref.row = here;
                    } else {
                        const now = find(ref.row);
                        if (now === undefined) {
                            ref.gone = true;
                            ref.index = -1;
                            continue;
                        }
                        ref.row = now;
                        ref.index = placeOf(now);
                    }
                }
                ref.key = getRowKey(ref.row);
            }
        }

        // A batch follows the row it is writing, so its reference has the answer already. To ask
        // `find` would read all rows, once per pasted cell.
        if (answered) this.answering = answered.row;
        else if (answering !== undefined) this.answering = find(answering) ?? answering;
    }

    private carryInto(source: readonly R[], before: readonly R[]): RowCarry<R> {
        const rebuilt = new Set(this.reported);
        if (this.answering !== undefined) rebuilt.add(this.answering);
        return new RowCarry(before, source, this.model.options.getRowKey, rebuilt);
    }

    /** A copy: a host may change its own array in place and hand the same one over again. */
    private rememberSource(): void {
        this.lastSource ??= this.model.options.rows.slice();
    }

    // -----------------------------------------------------------------------
    // The pipeline
    // -----------------------------------------------------------------------

    /**
     * Do two rows share a key? Asked once per row set. A key the grid inferred is corrected
     * (see `inferGetRowKey`); a host's own only gets a warning, so one look is enough for it.
     *
     * `force` looks at the current set again: an `id` typed into a cell is not a new row set.
     */
    checkRowKeys = (force = false): void => {
        const { rows, getRowKey } = this.model.options;
        if (recheckInferredRowKey(getRowKey, rows, force)) return;
        if (this.hostKeysChecked || !rows.length) return;
        this.hostKeysChecked = true;
        warnOnRepeatedRowKeys(getRowKey, rows);
    };

    /** Take the rows that come with new columns. Applying those shows both, in one step. */
    takeRows = (rows: readonly R[]): void => {
        this.model.options.rows = rows;
        this.rowsTaken = true;
    };

    /** Re-run filter → sort and hand the result to the render layer. */
    updateRows = (): void => {
        try {
            this.runPipeline();
        } finally {
            // Last, once everything agrees about the new rows: this may close the open editor,
            // which runs host code.
            this.model.models.editing.settle();
        }
    };

    private runPipeline = (): void => {
        this.rowsTaken = false;
        this.filteredBy = this.filterInputs();
        this.checkRowKeys();
        // Before the freeze check: what a cell highlights is a function of the search string,
        // not of which rows are on screen, and a frozen grid is still painting them.
        this.model.syncSearchWords();

        const source = this.model.options.rows;
        const carry = this.lastSource && this.carryInto(source, this.lastSource);

        let rows: readonly R[] | undefined;
        if (this.model.data.rowsFrozen && carry) {
            rows = this.steadyRows(source, carry);
            // Not one of them is left: this is another data set, and its order is the pipeline's.
            if (!rows) this.clearFreeze();
        }
        rows ??= this.sort(this.filter(source));

        // Only the row being answered may be told by its position: writing into a row on weaker
        // evidence is the bug this exists to prevent.
        const trusted = new Set<R>();
        if (this.answering !== undefined) trusted.add(this.answering);
        this.show(rows, (row) => (carry ? carry.find(row, trusted) : row), true);
    };

    /** Display these rows, and tell everybody who has to know. The options hold the host's already. */
    private show(
        rows: readonly R[],
        find: (row: R) => R | undefined,
        rebuilt: boolean,
    ): void {
        const changed = rows !== this.model.data.rows;
        this.model.data.rows = rows;
        this.followRows(find, rebuilt);
        this.lastSource =
            this.model.data.rowsFrozen || this.tracked.size
                ? this.model.options.rows.slice()
                : undefined;
        this.model.data.change();
        this.model.update({ all: true });

        // `renderModel` is null only during the first pass, which runs inside the AVGridModel
        // constructor — before `create()` has returned, so nobody could have subscribed yet.
        // The rows are compared again because a host may have replaced them while it was hearing
        // about the focus, and has then been told about the newer ones already.
        if (changed && this.model.renderModel && this.model.data.rows === rows) {
            this.model.options.onVisibleRowsChange?.(rows);
        }
    }

    // -----------------------------------------------------------------------
    // Rows the grid adds and deletes itself
    // -----------------------------------------------------------------------

    /**
     * Put new rows in at a display index, and in front of the same row in the host's array. The order
     * is held from here on: sorted and filtered, a blank row would be anywhere but where it was put.
     *
     * The references are of the new rows, with the indices they will have. The caller tracks them.
     */
    insertRows = (refs: readonly RowRef<R>[], at: number): void => {
        this.freezeRows();
        const rows = refs.map((ref) => ref.row);
        const source = this.model.options.rows;
        const { shown, find } = this.shownIn(source);
        // A row that is displayed and not in the array any more says nothing about the place in it.
        const before = at < shown.length ? source.indexOf(shown[at]) : -1;
        this.applyOwnChange(
            withRows(source, before < 0 ? source.length : before, rows),
            withRows(shown, at, rows),
            find,
        );
    };

    /** Take these rows out. `kept` is the host's array without them. */
    removeRows = (gone: ReadonlySet<R>, kept: readonly R[]): void => {
        const { shown, find } = this.shownIn(kept, gone);
        this.applyOwnChange(kept, shown, (row) => (gone.has(row) ? undefined : find(row)));
    };

    private applyOwnChange(
        source: readonly R[],
        shown: readonly R[],
        find: (row: R) => R | undefined,
    ): void {
        this.model.options.rows = source;
        this.checkRowKeys();
        if (this.model.data.rowsFrozen) this.pipelineSkipped = true;
        try {
            this.show(this.rearranges ? shown : source, find, false);
        } finally {
            this.model.models.editing.settle();
        }
    }

    /**
     * The displayed rows as they are in `source`, without the ones that are `gone`. All others, in
     * their order: only an object the host has replaced in its own array, without a `setRows()`, is
     * another one.
     */
    private shownIn(
        source: readonly R[],
        gone?: ReadonlySet<R>,
    ): { shown: readonly R[]; find: (row: R) => R } {
        const none: ReadonlySet<R> = new Set();
        const carry = new RowCarry<R>([], source, this.model.options.getRowKey, none);
        const find = (row: R): R => carry.find(row, none) ?? row;
        const { rows } = this.model.data;
        if (!this.rearranges) return { shown: rows, find };
        const staying = gone ? rows.filter((row) => !gone.has(row)) : rows;
        return { shown: staying.map(find), find };
    }

    /**
     * The displayed rows while the order is held, or `undefined` when not one of them is left.
     *
     * Rows that still exist stay displayed and keep their place, whatever a sort or a filter would
     * say about their new values — that is the point of holding the order. Rows that are gone go.
     * Rows that were not displayed are filtered as usual, and the ones that pass appear: at the
     * end when the grid sorts, and where the host has them when it does not, because the order is
     * the host's then.
     */
    private steadyRows(source: readonly R[], carry: RowCarry<R>): readonly R[] | undefined {
        const shown = this.model.data.rows;
        const found: R[] = [];
        for (const row of shown) {
            const now = carry.find(row, this.reported);
            if (now !== undefined) found.push(now);
        }
        if (!found.length) return undefined;

        for (const row of this.reported) {
            // Answered with a new object. The new one is reported when it is edited itself.
            if (carry.find(row, this.reported) !== row) this.reported.delete(row);
        }

        let rows: R[];
        if (found.length === source.length && carry.isOneToOne(this.reported)) {
            // The usual answer to an edit: all of them are there, so none is left to appear.
            rows = this.sorts ? found : source.slice();
        } else {
            const staying = new Set(found);
            const appearing =
                staying.size === source.length
                    ? []
                    : this.filter(source.filter((row) => !staying.has(row)));
            if (this.sorts) {
                rows = [...staying, ...this.sort(appearing)];
            } else {
                const displayed = new Set([...staying, ...appearing]);
                rows = source.filter((row) => displayed.has(row));
            }
        }

        this.pipelineSkipped = true;
        // The same rows in the same order are not a change, and the host is not told about one.
        const same = rows.length === shown.length && rows.every((row, i) => row === shown[i]);
        return same ? shown : rows;
    }

    /**
     * `options.filters` is read, not owned: `FiltersModel` is the only thing that writes it,
     * and calls `updateRows()` when it does. This model's job is which rows survive, never
     * which filters are applied.
     *
     * Under `externalFilter` the filters are withheld from the pass rather than the pass
     * skipped: `searchString` is a *local* row search whatever the host does server-side, so it
     * keeps filtering. The guard lives here and not in `filterRows` — the utility is pure, has
     * other callers (the cascade in `defaultFilterOptions`), and the policy belongs to the
     * model that owns the pipeline.
     *
     * Two column sets, on purpose. The search runs over the *visible* columns — searching what
     * is on screen is the point. The filters resolve over the *full* set — a filter on a hidden
     * column matches by that column's `formatValue` / `filter` definition exactly as it did while
     * the column was shown, rather than falling back to the raw row property.
     */
    private filter = (rows: readonly R[]): readonly R[] =>
        filterRows(
            rows,
            this.model.data.columns,
            this.model.options.searchString,
            this.appliedFilters,
            this.model.options.columns,
        );

    private filterInputs = (): unknown[] =>
        filterInputs(
            this.model.data.columns,
            this.model.options.searchString,
            this.appliedFilters,
            this.model.options.columns,
        );

    private get appliedFilters(): Filter[] | undefined {
        return this.model.options.externalFilter ? undefined : this.model.options.filters;
    }

    /**
     * Does the grid order the rows? Not under `externalSort`, where the host owns the order: the
     * sort state still drives the arrows, the position numbers and `onSortChange`, but the rows
     * stay exactly as they were handed over.
     */
    private get sorts(): boolean {
        return !this.model.options.externalSort && this.model.data.rowCompare !== undefined;
    }

    private sort = (rows: readonly R[]): readonly R[] => {
        const rowCompare = this.model.data.rowCompare;
        if (!this.sorts || !rowCompare) return rows;

        // A multi-sort state is an array, which has no `.direction` — its directions are folded
        // into the composite comparator (see SortColumnModel), so no reverse happens here.
        const sortState = this.model.state.get().sort;
        const direction = Array.isArray(sortState)
            ? undefined
            : (sortState as SortColumn | undefined)?.direction;

        const sortValue = this.model.data.sortValue;
        let sorted: R[];
        if (sortValue) {
            sorted = this.sortByValue(rows, sortValue, rowCompare);
        } else {
            sorted = [...rows];
            sorted.sort(rowCompare);
        }
        // Sorting then reversing, rather than negating the comparator, is the reference's
        // choice and is kept: it makes a descending sort stable in the same way an ascending
        // one is, only mirrored.
        return direction === "desc" ? sorted.reverse() : sorted;
    };

    /**
     * Decorate, sort, undecorate — the classic transform, and the reason `Column.sortValue`
     * exists as well as `rowCompare`.
     *
     * `Array.sort` calls its comparator O(n log n) times, so a projection read *inside* one runs
     * about 1.7 million times on 100,000 rows. Read into a parallel array first and it runs n
     * times, and the comparisons that follow are over plain values. The cost is one wrapper object
     * per row, which is why this is not how an ordinary sort works: it is a trade that only pays
     * when the projection is host code.
     */
    private sortByValue = (
        rows: readonly R[],
        sortValue: (row: R) => any,
        rowCompare: (left: any, right: any) => number,
    ): R[] => {
        const decorated = rows.map((row) => ({ row, value: sortValue(row) }));
        decorated.sort((a, b) => rowCompare(a.value, b.value));
        return decorated.map((d) => d.row);
    };

    private onDataChange = (e: AVGridDataChangeEvent): void => {
        if (e.rowCompare) {
            // A new sort invalidates the frozen order, then re-runs the pipeline.
            this.clearFreeze();
            this.runPipeline();
        }

        if (e.columns) {
            // `ColumnsModel.setColumns` settles the open editor once every other model has heard
            // about the columns too.
            if (this.rowsTaken || !sameItems(this.filteredBy, this.filterInputs())) {
                this.runPipeline();
            } else {
                this.model.update({ all: true });
            }
        }

        if (e.rows) {
            this.model.requestRepaint();
        }
    };
}

/** A copy with more rows in it. Not `splice(…, ...rows)`: a call takes only so many arguments. */
function withRows<R>(list: readonly R[], at: number, rows: readonly R[]): R[] {
    return [...list.slice(0, at), ...rows, ...list.slice(at)];
}

function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
    return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
}
