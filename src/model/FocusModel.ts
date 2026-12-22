/**
 * Focus, keyboard navigation and range selection.
 *
 * Ported from `AVGrid/model/FocusModel.ts`. The reference had no React import and its logic
 * survives almost intact; what changes is who owns the state and how a change is reported to
 * the renderer.
 *
 * | Reference | Here |
 * |---|---|
 * | `props.focus` + `props.setFocus(updater)` — state lifted to the host | the model owns `focus`; the host reads `getFocus()` and hears `onFocusChange` |
 * | HTML5 drag-and-drop (`dragstart` / `dragenter` on every cell) | pointer events delegated from the root |
 * | `clsx({ focused, inSelection, … })` per cell | one integer bitmask per cell |
 * | `update({ all: true })`, or the whole old + new rectangles | the *symmetric difference*, clipped to the rendered window |
 *
 * That last row is the one this task exists for.
 *
 * The reference marks `cellsToUpdate(oldSelection)` plus `cellsToUpdate(newSelection)` on
 * every drag move — both *entire rectangles*, unclipped. Dragging a selection from row 0 down
 * to row 99,000 therefore builds a 100,000-entry array on each of 99,000 moves: quadratic, and
 * exactly the stall this project was written to avoid. It is invisible in the reference
 * because Persephone's grids are small.
 *
 * Here a selection change instead walks the *rendered* window — a few hundred cells, whatever
 * the row index — comparing each cell's old and new state bitmask and marking only those that
 * differ. Cost per drag move is therefore a function of the viewport, not of the selection, so
 * a drag at row 99,000 costs what a drag at row 100 costs. The mask also covers the four
 * selection *edge* classes, which a plain "is it in the rectangle" test would miss: a cell can
 * stay selected and still need repainting because the border moved off it.
 */

import { isCommandKey, isTabKey } from "../core/keys";
import { activeElementOf } from "../core/utils";
import { isChromeColumn } from "../gridUtils";
import type { RenderCell, RerenderInfo } from "av-render-grid";
import type { CellFocus, Column } from "../types";
import type { AVGridDataChangeEvent } from "./AVGridData";
import type { AVGridModel } from "./AVGridModel";

/**
 * How the focus is moving. Purely about where the selection *anchor* ends up:
 *
 * - `click` — anchor moves to the clicked cell; the old selection is discarded.
 * - `shiftClick` — anchor stays; the selection extends to the new cell.
 * - `rightClick` — like `click`, except inside an existing selection, where it does nothing
 *   (so a context menu opens on the range rather than collapsing it).
 * - `drag` — like `shiftClick`, but ignored unless a drag is actually in flight.
 *
 * The reference had a fifth member, `startDrag`, which behaved as `click` *and* set
 * `isDragging`. Those are two different questions, so dragging is a separate flag here — which
 * is also what makes shift-drag extend a selection instead of resetting its anchor.
 */
export type SelectionType = "click" | "shiftClick" | "rightClick" | "drag";

export interface UpdateFocusOptions {
    /** Scroll the cell into view. Set by keyboard navigation, not by the pointer. */
    withScroll?: boolean;
    /** Begin a drag: subsequent `drag` updates extend the selection until it ends. */
    startDrag?: boolean;
}

/** The rows and columns a selection covers, plus the host row/column objects themselves. */
export interface GridSelection<R = any> {
    rows: R[];
    columns: Column<R>[];
    /** Indices of the focused cell — the end the selection grew towards. */
    focusRow: number;
    focusCol: number;
    /** `[first, last]`, always ascending, unlike the raw start/end on `CellFocus`. */
    rowRange: [number, number];
    colRange: [number, number];
}

export interface SelectedCount {
    rows: number;
    columns: number;
    minRow: number;
    minCol: number;
}

// ---------------------------------------------------------------------------
// The per-cell state mask
// ---------------------------------------------------------------------------

const IN_SELECTION = 1 << 0;
const SELECTION_TOP = 1 << 1;
const SELECTION_BOTTOM = 1 << 2;
const SELECTION_LEFT = 1 << 3;
const SELECTION_RIGHT = 1 << 4;
const FOCUSED = 1 << 5;

/**
 * The normalized focus, in indices.
 *
 * `CellFocus` carries start and end in the order the user dragged them, which may be
 * descending, and carries keys as well as indices. Both are right for *storage* — keys survive
 * a sort, and the drag direction decides which corner is the anchor. Neither is right for the
 * hot path, so the ordered form is derived once per focus change and read a few hundred times
 * per paint.
 */
interface Ranges {
    rowStart: number;
    rowEnd: number;
    colStart: number;
    colEnd: number;
    focusRow: number;
    focusCol: number;
}

/** No focus, or one that is still waiting for its row — see `place`. */
const NO_RANGES: Ranges = {
    rowStart: -1,
    rowEnd: -1,
    colStart: -1,
    colEnd: -1,
    focusRow: -1,
    focusCol: -1,
};

type Selection<R> = NonNullable<CellFocus<R>["selection"]>;

function rangesOf(selection: Selection<any>): Ranges {
    return {
        rowStart: Math.min(selection.rowStart, selection.rowEnd),
        rowEnd: Math.max(selection.rowStart, selection.rowEnd),
        colStart: Math.min(selection.colStart, selection.colEnd),
        colEnd: Math.max(selection.colStart, selection.colEnd),
        focusRow: selection.rowEnd,
        focusCol: selection.colEnd,
    };
}

/** One corner of the focus along one axis: the key that names it, and where it was last. */
interface Corner {
    key: unknown;
    index?: number;
}

/**
 * Where the two corners of the focus are now, along one axis. By key; by the old index, held
 * inside `first`…`last`, only when nothing has that key any more.
 *
 * `intact` says that the range may stay as it is. It may not once a corner has moved: the cells
 * between the two are different ones then.
 */
function placeAxis(
    find: (corner: Corner) => number,
    start: Corner,
    end: Corner,
    first: number,
    last: number,
    keepUnknown: boolean,
): { start: number; end: number; intact: boolean; found: boolean } {
    const clamp = (index = first) => Math.max(first, Math.min(index, last));
    const startAt = find(start);
    const endAt = find(end);

    if (endAt < 0) {
        const intact = keepUnknown && startAt < 0;
        return { start: clamp(start.index), end: clamp(end.index), intact, found: false };
    }
    const still = (at: number, { index = at }: Corner) => at >= 0 && at === index;
    return {
        start: startAt,
        end: endAt,
        intact: still(startAt, start) && still(endAt, end),
        found: true,
    };
}

/**
 * Do two focus values mean the same thing?
 *
 * Eleven field comparisons on a path that runs once per focus *change* — once per cell crossed
 * during a drag, not once per pointer move and never per cell painted. The identity check comes
 * first, which is the case every internal caller hits.
 */
function sameFocus(
    a: CellFocus<any> | undefined,
    b: CellFocus<any> | undefined,
): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    if (
        a.rowKey !== b.rowKey ||
        a.columnKey !== b.columnKey ||
        Boolean(a.isDragging) !== Boolean(b.isDragging)
    ) {
        return false;
    }
    const x = a.selection;
    const y = b.selection;
    if (x === y) return true;
    if (!x || !y) return false;
    return (
        x.rowStart === y.rowStart &&
        x.rowEnd === y.rowEnd &&
        x.colStart === y.colStart &&
        x.colEnd === y.colEnd &&
        x.rowKeyStart === y.rowKeyStart &&
        x.rowKeyEnd === y.rowKeyEnd &&
        x.colKeyStart === y.colKeyStart &&
        x.colKeyEnd === y.colKeyEnd
    );
}

function maskAt(r: Ranges, row: number, col: number): number {
    let mask = 0;
    if (
        row >= r.rowStart &&
        row <= r.rowEnd &&
        col >= r.colStart &&
        col <= r.colEnd
    ) {
        mask = IN_SELECTION;
        if (row === r.rowStart) mask |= SELECTION_TOP;
        if (row === r.rowEnd) mask |= SELECTION_BOTTOM;
        if (col === r.colStart) mask |= SELECTION_LEFT;
        if (col === r.colEnd) mask |= SELECTION_RIGHT;
    }
    if (row === r.focusRow && col === r.focusCol) mask |= FOCUSED;
    return mask;
}

/** Keys that move the focus. Anything else falls through to the host. */
const NAVIGATION_KEYS = new Set([
    "ArrowDown",
    "ArrowUp",
    "ArrowLeft",
    "ArrowRight",
    "Tab",
    "PageDown",
    "PageUp",
    "Home",
    "End",
]);

/** A focus that is on a cell: its selection is there, and its indices and keys agree. */
type PlacedFocus<R> = CellFocus<R> & { selection: Selection<R> };

/** Tells the cell ids of several grids on one page apart. */
let gridSeq = 0;

export class FocusModel<R> {
    readonly model: AVGridModel<R>;

    private _focus?: CellFocus<R>;
    private ranges: Ranges = NO_RANGES;

    private readonly cellIdPrefix = `avg-cell-${++gridSeq}`;
    /** The element that shows the focused cell and has an id for it. See `nameActiveCell`. */
    private activeCell?: HTMLElement;

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.data.onChange.subscribe(this.onDataChange);
        this.model.events.cell.onMouseDown.subscribe(this.onCellMouseDown);
        this.model.events.cell.onSelectMove.subscribe(this.onCellSelectMove);
        this.model.events.cell.onSelectEnd.subscribe(this.onSelectEnd);
        this.model.events.content.onKeyDown.subscribe(this.onContentKeyDown);
    }

    // -----------------------------------------------------------------------
    // Reading
    // -----------------------------------------------------------------------

    get focus(): CellFocus<R> | undefined {
        return this._focus;
    }

    /** True while a range drag is in flight. */
    get isDragging(): boolean {
        return Boolean(this._focus?.isDragging);
    }

    /** The focused cell, as the row and column objects plus their indices. */
    getGridFocus():
        | { row: R; column: Column<R>; rowIndex: number; colIndex: number }
        | undefined {
        const { rows, columns } = this.model.data;
        const { focusRow: rowIndex, focusCol: colIndex } = this.ranges;
        if (rowIndex < 0 || colIndex < 0) return undefined;
        return {
            row: rows[rowIndex] as R,
            column: columns[colIndex] as Column<R>,
            rowIndex,
            colIndex,
        };
    }

    /** True when exactly one cell is selected — used by copy and by the editor. */
    get singleCellSelected(): boolean {
        const r = this.ranges;
        return (
            r.focusRow >= 0 &&
            r.rowStart === r.rowEnd &&
            r.colStart === r.colEnd
        );
    }

    /** The selection's extent, and its top-left corner. */
    get selectedCount(): SelectedCount {
        const r = this.ranges;
        if (r.focusRow < 0) {
            return { rows: 0, columns: 0, minRow: 0, minCol: 0 };
        }
        return {
            rows: r.rowEnd - r.rowStart + 1,
            columns: r.colEnd - r.colStart + 1,
            minRow: r.rowStart,
            minCol: r.colStart,
        };
    }

    /**
     * The selected rows and columns themselves.
     *
     * `rows` is a slice, so selecting all of a 100k-row grid and reading this copies 100k
     * references — which is what the caller asked for. The grid never calls it internally.
     */
    getGridSelection(): GridSelection<R> | undefined {
        const r = this.ranges;
        if (r.focusRow < 0) return undefined;
        const { rows, columns } = this.model.data;
        return {
            rows: rows.slice(r.rowStart, r.rowEnd + 1) as R[],
            columns: columns.slice(r.colStart, r.colEnd + 1),
            focusRow: r.focusRow,
            focusCol: r.focusCol,
            rowRange: [r.rowStart, r.rowEnd],
            colRange: [r.colStart, r.colEnd],
        };
    }

    /** Is this cell inside the current selection? Two integer comparisons per axis. */
    inSelection(colIndex: number, rowIndex: number): boolean {
        const r = this.ranges;
        return (
            rowIndex >= r.rowStart &&
            rowIndex <= r.rowEnd &&
            colIndex >= r.colStart &&
            colIndex <= r.colEnd
        );
    }

    /**
     * The state classes for one cell, as a space-prefixed string ready to append.
     *
     * Called once per cell per paint, so it does no allocation until it has something to say —
     * an unfocused grid returns the same empty string every time.
     */
    focusClass = (colIndex: number, rowIndex: number): string => {
        const r = this.ranges;
        if (r.focusRow < 0) return "";

        const mask = maskAt(r, rowIndex, colIndex);
        if (mask === 0) return "";

        let out = "";
        if (mask & IN_SELECTION) out += " avg-in-selection";
        if (mask & SELECTION_TOP) out += " avg-in-selection-top";
        if (mask & SELECTION_BOTTOM) out += " avg-in-selection-bottom";
        if (mask & SELECTION_LEFT) out += " avg-in-selection-left";
        if (mask & SELECTION_RIGHT) out += " avg-in-selection-right";
        if (mask & FOCUSED) out += " avg-focused";
        return out;
    };

    /**
     * Point a screen reader at the focused cell. The browser's focus is on the grid root the whole
     * time, so `aria-activedescendant` on the root says which cell it means, by id.
     *
     * Called by the paint for every cell it draws. Only the focused cell has an id: for all others
     * this is two comparisons, and the element that had one before gives it back.
     */
    nameActiveCell = (el: HTMLElement, rowIndex: number, colIndex: number): void => {
        const r = this.ranges;
        if (rowIndex !== r.focusRow || colIndex !== r.focusCol) {
            if (el === this.activeCell) this.releaseActiveCell(el);
            return;
        }
        const id = `${this.cellIdPrefix}-${rowIndex}-${colIndex}`;
        if (el === this.activeCell && el.id === id) return;
        if (this.activeCell) this.releaseActiveCell(this.activeCell);
        this.activeCell = el;
        el.id = id;
        this.model.renderModel?.gridRef.current?.setAttribute("aria-activedescendant", id);
    };

    /** The element does not show the focused cell any more: scrolled out of view, or repainted. */
    releaseActiveCell = (el: HTMLElement): void => {
        if (el !== this.activeCell) return;
        this.activeCell = undefined;
        el.removeAttribute("id");
        this.model.renderModel?.gridRef.current?.removeAttribute("aria-activedescendant");
    };

    // -----------------------------------------------------------------------
    // Writing
    // -----------------------------------------------------------------------

    /** Focus one cell, discarding any selection. Indices are into the *displayed* rows. */
    focusCell = (rowIndex: number, colIndex: number, withScroll?: boolean): void => {
        this.updateFocus(rowIndex, colIndex, "click", { withScroll });
    };

    /** Select a rectangle. The focus lands on the *end* corner, as it would after a drag. */
    selectRange = (
        startRowIndex: number,
        startColIndex: number,
        endRowIndex: number,
        endColIndex: number,
    ): void => {
        const { columns, rows } = this.model.data;
        const startCol = columns[startColIndex];
        const endCol = columns[endColIndex];
        const startRow = rows[startRowIndex];
        const endRow = rows[endRowIndex];
        if (!startCol || !endCol || startRow === undefined || endRow === undefined) {
            return;
        }
        const getRowKey = this.model.options.getRowKey;

        this.setFocus({
            columnKey: endCol.key,
            rowKey: getRowKey(endRow),
            isDragging: false,
            selection: {
                colKeyStart: startCol.key,
                rowKeyStart: getRowKey(startRow),
                colKeyEnd: endCol.key,
                rowKeyEnd: getRowKey(endRow),
                colStart: startColIndex,
                rowStart: startRowIndex,
                colEnd: endColIndex,
                rowEnd: endRowIndex,
            },
        });
    };

    /**
     * Select the rows just added, keeping whatever column span the old focus had.
     *
     * With nothing focused before, the fallback is the first column a value can be *typed*
     * into, not column 0 — on a grid with `selectColumn` that is the checkbox, which a click
     * cannot focus either. Landing there means the first keystroke after adding a row goes
     * nowhere, which reads as the add having failed.
     */
    focusNewRows = (
        firstIndex: number,
        lastIndex: number,
        oldFocus?: CellFocus<R>,
    ): void => {
        const fallback =
            this.model.models.columns.firstEditable?.index ??
            this.model.data.columns.findIndex((c) => !isChromeColumn(c));
        this.selectRange(
            firstIndex,
            oldFocus?.selection?.colStart ?? Math.max(0, fallback),
            lastIndex,
            oldFocus?.selection?.colEnd ?? Math.max(0, fallback),
        );
    };

    /**
     * Replace the focus wholesale. The host-facing setter behind `grid.setFocus()` and the
     * `focus` option.
     *
     * **`isDragging` is the pointer's, never the host's**, so the incoming one is discarded and
     * the live value kept. It is transient interaction state that happens to travel inside
     * `CellFocus`, and letting a host write it breaks two ways round: a focus echoed back from
     * a host's state arrives one event late and would re-arm a drag the release had just ended,
     * and a focus restored from storage would come back with a drag in flight that no pointer
     * is driving. Neither is hypothetical — the first is what a React `focus={focus}` binding
     * does on every click, and it is how this was found.
     */
    setFocus = (focus: CellFocus<R> | undefined): void => {
        this.applyFocus((previous) => {
            const dragging = Boolean(previous?.isDragging);
            if (!focus || Boolean(focus.isDragging) === dragging) return focus;
            return { ...focus, isDragging: dragging };
        });
    };

    /**
     * The `focus` option, applied once at `create()`.
     *
     * Separate from `setFocus` because nothing has *changed* yet: firing `onFocusChange` while
     * the host is still inside `AVGrid.create()` would report a value it has this moment
     * supplied, back to a callback it may not have finished wiring up. `SelectedModel` treats
     * the `selected` option the same way.
     *
     * Called late in the grid's construction, once the rows and columns exist, because a focus
     * carrying keys only has to look its indices up in them.
     */
    initFocus = (focus: CellFocus<R> | undefined): void => {
        if (!focus) return;
        // Nothing can be dragging before the grid has had a pointer on it, whatever a restored
        // value claims.
        const initial = focus.isDragging ? { ...focus, isDragging: false } : focus;
        const placed = this.place(initial, true);
        this._focus = placed ?? initial;
        this.ranges = placed ? rangesOf(placed.selection) : NO_RANGES;
    };

    clearFocus = (): void => {
        this.applyFocus(() => undefined);
    };

    // -----------------------------------------------------------------------
    // The core update
    // -----------------------------------------------------------------------

    /**
     * Apply an update to the focus: what the user, the host or another model asked for.
     *
     * The updater form is the reference's, and it earns its keep: several of the callers need
     * to inspect the *previous* focus before deciding what the next one is, and one of them
     * (`drag`) decides not to change it at all.
     */
    private applyFocus(
        updater: (previous: CellFocus<R> | undefined) => CellFocus<R> | undefined,
    ): void {
        const wanted = updater(this._focus);
        if (wanted === this._focus && this.ranges !== NO_RANGES) return;
        this.moveFocus(wanted, wanted && this.place(wanted, true), "user");
    }

    /**
     * Store the focus, mark exactly the cells whose appearance changed, and report the new value.
     *
     * `placed` is where it is, `undefined` while its row or column is not there.
     */
    private moveFocus(
        wanted: CellFocus<R> | undefined,
        placed: PlacedFocus<R> | undefined,
        cause: "user" | "data",
    ): void {
        const next = placed ?? wanted;
        const oldRanges = this.ranges;
        const ranges = placed ? rangesOf(placed.selection) : NO_RANGES;

        // By value, not by identity: a host that echoes the focus back as an option hands over an
        // object that is equal but new, and re-applying it would repaint, re-fire `onFocusChange`,
        // and hand the host another new object to echo. That is a loop.
        if (sameFocus(next, this._focus)) {
            // The same focus, whose row has appeared only now.
            if (placed && oldRanges === NO_RANGES) {
                this.ranges = ranges;
                this.markChanged(oldRanges, ranges);
            }
            return;
        }

        this._focus = next;
        this.ranges = ranges;

        this.markChanged(oldRanges, ranges);
        // An open editor belongs to the cell it was opened on. This is the reference's
        // `useModel()` effect, called from the one place the focus can actually move instead of
        // on every React render. Not when it was the *data* that moved: the editor follows its own
        // row and column then, and `EditingModel.settle` decides about it once the change is done.
        if (cause === "user") this.model.models.editing.onFocusMoved();
        this.model.options.onFocusChange?.(next);
        // Last, so the host has seen the new focus before the row that the focus just left
        // disappears from under it. Does nothing unless an untouched trailing row exists.
        this.model.models.structure.dropUntouchedTrailingRow();
    }

    /**
     * Put a focus on the cell its **keys** name, with keys and indices that agree. This is the one
     * place that decides where a focus is, whoever it came from: a click, a host's stored value, or
     * the focus the grid already had when its rows or columns changed.
     *
     * - Keys first. A stored index says where the cell was, and another cell may be there by now.
     * - The index only when no row, or no column, has the key: the next best cell is the one that
     *   took its place.
     * - A range whose corners moved collapses onto the focused cell. The rows it covered are no
     *   longer the ones between its corners.
     *
     * `keepUnknown` is for a focus from outside: when the keys of both corners are unknown, a host
     * that makes new keys on every load still gets its range back, by index.
     *
     * `undefined` when there is nothing to put it on: no rows yet, or a key without an index that no
     * row has. Such a focus waits. Every change of the rows and columns tries again.
     */
    private place(focus: CellFocus<R>, keepUnknown: boolean): PlacedFocus<R> | undefined {
        const { rows, columns, firstDataColumnIndex } = this.model.data;
        if (!rows.length || !columns.length) return undefined;

        // The old index first: it answers most calls, a drag among them, without a scan, and it
        // tells two rows with one key apart.
        const { getRowKey } = this.model.options;
        const findRow = ({ key, index }: Corner): number => {
            const row = index === undefined ? undefined : rows[index];
            if (row !== undefined && getRowKey(row) === key) return index as number;
            return rows.findIndex((r) => getRowKey(r) === key);
        };
        const findColumn = ({ key }: Corner): number => columns.findIndex((c) => c.key === key);

        const old: Partial<Selection<R>> = focus.selection ?? {
            rowKeyStart: focus.rowKey,
            colKeyStart: focus.columnKey,
        };
        const row = placeAxis(
            findRow,
            { key: old.rowKeyStart, index: old.rowStart },
            { key: focus.rowKey, index: old.rowEnd },
            0,
            rows.length - 1,
            keepUnknown,
        );
        const col = placeAxis(
            findColumn,
            { key: old.colKeyStart, index: old.colStart },
            { key: focus.columnKey, index: old.colEnd },
            // Not onto chrome, which cannot be focused otherwise either.
            Math.min(firstDataColumnIndex, columns.length - 1),
            columns.length - 1,
            keepUnknown,
        );
        if (!focus.selection && !(row.found && col.found)) return undefined;

        const intact = row.intact && col.intact;
        const rowStart = intact ? row.start : row.end;
        const colStart = intact ? col.start : col.end;
        const rowKey = getRowKey(rows[row.end]);
        const columnKey = columns[col.end].key;
        return {
            ...focus,
            rowKey,
            columnKey,
            isDragging: row.found && col.found && focus.isDragging,
            selection: {
                rowStart,
                rowEnd: row.end,
                colStart,
                colEnd: col.end,
                rowKeyStart: getRowKey(rows[rowStart]),
                rowKeyEnd: rowKey,
                colKeyStart: columns[colStart].key,
                colKeyEnd: columnKey,
            },
        };
    }

    /**
     * Mark the cells whose state actually changed — and nothing else.
     *
     * Walks the rendered window rather than either selection rectangle, so the cost is a
     * function of the viewport and never of the selection. That is the whole reason a drag at
     * row 99,000 costs what a drag at row 100 costs.
     *
     * Comparing masks rather than membership matters: extending a selection downwards leaves
     * the old bottom row still selected but no longer the *bottom* of the selection, so its
     * border has to be repainted even though "is it selected" did not change.
     */
    private markChanged(before: Ranges, after: Ranges): void {
        if (before === after) return;

        const renderModel = this.model.renderModel;
        if (!renderModel) return;

        const { rows: gridRows, columns: cols } =
            renderModel.renderInfo.current.renderRange;

        const cells: RenderCell[] = [];
        for (let i = 0; i < gridRows.length; i++) {
            const gridRow = gridRows[i];
            // Grid row 0 is the header; it has no selection state.
            if (gridRow <= 0) continue;
            const dataRow = gridRow - 1;
            for (let j = 0; j < cols.length; j++) {
                const col = cols[j];
                if (maskAt(before, dataRow, col) !== maskAt(after, dataRow, col)) {
                    cells.push({ row: gridRow, col });
                }
            }
        }

        if (cells.length) {
            const rerender: RerenderInfo = { cells };
            this.model.update(rerender);
        }
    }

    /**
     * Move the focus to a cell.
     *
     * A near-verbatim port of the reference's `updateFocus`, minus the row-marking it did for
     * the hover highlight — `markChanged` already reports precisely the cells that moved, so
     * marking whole rows on top of it would repaint cells that did not change.
     */
    private updateFocus(
        rowIndex: number,
        colIndex: number,
        selType: SelectionType,
        options?: UpdateFocusOptions,
    ): void {
        const { rows, columns } = this.model.data;
        const row = rows[rowIndex];
        const column = columns[colIndex];
        if (row === undefined || column === undefined) return;

        const getRowKey = this.model.options.getRowKey;

        this.applyFocus((previous) => {
            // A move with no button down is not a selection.
            if (selType === "drag" && !previous?.isDragging) return previous;

            // Right-clicking inside a selection opens a menu on the range rather than
            // collapsing it to one cell.
            if (selType === "rightClick" && this.inSelection(colIndex, rowIndex)) {
                return previous;
            }

            // A drag that has not left its cell yet. Bailing here keeps `onFocusChange` from
            // firing on every pointer move.
            if (
                selType === "drag" &&
                previous?.selection?.rowEnd === rowIndex &&
                previous.selection.colEnd === colIndex
            ) {
                return previous;
            }

            const end = {
                rowKeyEnd: getRowKey(row),
                colKeyEnd: column.key,
                rowEnd: rowIndex,
                colEnd: colIndex,
            };

            const start =
                selType === "click" ||
                selType === "rightClick" ||
                !previous?.selection
                    ? {
                          rowKeyStart: getRowKey(row),
                          colKeyStart: column.key,
                          rowStart: rowIndex,
                          colStart: colIndex,
                      }
                    : {
                          rowKeyStart: previous.selection.rowKeyStart,
                          colKeyStart: previous.selection.colKeyStart,
                          rowStart: previous.selection.rowStart,
                          colStart: previous.selection.colStart,
                      };

            return {
                rowKey: end.rowKeyEnd,
                columnKey: end.colKeyEnd,
                isDragging: Boolean(options?.startDrag || previous?.isDragging),
                selection: { ...end, ...start },
            };
        });

        if (options?.withScroll) {
            // Where it is by now: a blank row the focus has left may have gone from above it.
            const { focusRow, focusCol } = this.ranges;
            if (focusRow < 0) return;
            void this.model.renderModel?.scrollTo(
                this.model.dataRowToGridRow(focusRow),
                focusCol,
            );
        }
    }

    // -----------------------------------------------------------------------
    // Keeping the focus valid across data changes
    // -----------------------------------------------------------------------

    private onDataChange = (e: AVGridDataChangeEvent): void => {
        if (e.rows || e.columns) this.validateFocus();
    };

    /**
     * Re-anchor the focus after the rows or columns moved under it — see `place`.
     *
     * It never scrolls. `setRows()` keeps the scroll position, also when it moves the focused row,
     * and so do an added row, a deleted one and a resized column. A change the *user* made to the
     * order goes through `keepInView`.
     */
    validateFocus = (): void => {
        const focus = this._focus;
        if (!focus) return;

        const waiting = this.ranges === NO_RANGES;
        const placed = this.place(focus, waiting);
        if (placed) this.moveFocus(placed, placed, "data");
        else if (!waiting) this.moveFocus(undefined, undefined, "data");
    };

    /**
     * Run a change of the sort, the search or a filter, and bring the focused row back into view
     * when that moved it. After the paint, because the change may have made the content taller, and
     * a scroll is clamped to the height that has been painted.
     */
    keepInView = (change: () => void): void => {
        const rowKey = this._focus?.rowKey;
        const before = this.ranges.focusRow;
        change();
        const after = this.ranges.focusRow;
        if (before < 0 || after < 0 || after === before) return;
        // Another row took the place of one that was filtered away.
        if (this._focus?.rowKey !== rowKey) return;
        this.model.renderModel?.scrollToRowAfterPaint(
            this.model.dataRowToGridRow(after),
            "center",
        );
    };

    // -----------------------------------------------------------------------
    // Pointer
    // -----------------------------------------------------------------------

    private onCellMouseDown = (data: {
        e: MouseEvent;
        rowIndex: number;
        colIndex: number;
    }): void => {
        const primary = data.e.button === 0;
        this.updateFocus(
            data.rowIndex,
            data.colIndex,
            data.e.shiftKey ? "shiftClick" : primary ? "click" : "rightClick",
            // Shift-drag extends the selection rather than re-anchoring it, which the
            // reference could not do: its `dragstart` always reset the anchor.
            { startDrag: primary },
        );
    };

    private onCellSelectMove = (data: { rowIndex: number; colIndex: number }): void => {
        this.updateFocus(data.rowIndex, data.colIndex, "drag");
    };

    private onSelectEnd = (): void => {
        // Only the flag changes, and nothing renders from it — so no cell is marked.
        if (!this._focus?.isDragging) return;
        this._focus = { ...this._focus, isDragging: false };
    };

    // -----------------------------------------------------------------------
    // Keyboard
    // -----------------------------------------------------------------------

    private onContentKeyDown = (e: KeyboardEvent): void => {
        const { rows, columns } = this.model.data;
        const command = isCommandKey(e);

        if (command && e.code === "KeyA" && rows.length && columns.length) {
            e.preventDefault();
            e.stopPropagation();
            // From the first data column: chrome is not focusable, and a selection that started
            // on the checkbox would put a paste one column off.
            this.selectRange(
                0,
                this.model.data.firstDataColumnIndex,
                rows.length - 1,
                columns.length - 1,
            );
            return;
        }

        if (!NAVIGATION_KEYS.has(e.key)) return;
        if (e.key === "Tab" && !isTabKey(e)) return;
        if (!rows.length || !columns.length) return;

        // On the focused tree cell, with the gesture on: `→` expands a collapsed folder and `←`
        // collapses an expanded one. Every other case — a leaf, the other direction, no
        // `onTreeToggle` — falls through and the key moves the focus as on any cell.
        if (
            (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
            !command &&
            !e.shiftKey &&
            !e.altKey &&
            this.model.options.treeColumn
        ) {
            const row = rows[this.ranges.focusRow];
            const column = columns[this.ranges.focusCol];
            if (
                row !== undefined &&
                column &&
                this.model.models.tree.onArrow(row, this.ranges.focusRow, column, e.key)
            ) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
        }

        let rowIndex = this.ranges.focusRow;
        let columnIndex = this.ranges.focusCol;

        // The first column the focus can live in: chrome (the checkbox, a row number) is
        // not focusable by pointer — `onCellPointerDown` returns early for it — so the
        // keyboard must not be the one way in either. Chrome, not the sticky band: a
        // pinned-left *data* column is focusable and the keyboard lands on it (task 53).
        const firstColumn = Math.min(
            columns.length - 1,
            this.model.data.firstDataColumnIndex,
        );

        // One viewport, in rows. Falls back to 1 so the keys still work before first layout.
        const page = this.model.renderModel?.visibleRowCount || 1;
        let lastRow = rows.length - 1;
        let lastColumn = columns.length - 1;

        /**
         * Grow the grid by one row off the bottom, or one column off the right.
         *
         * The three navigation keys that can do it are the reference's, and the shape is the
         * one thing worth calling out: the grid grows *first*, then the ordinary movement below
         * runs against the new bounds. Trying to move and then grow gets the clamping wrong. It
         * goes on from the row above the new one, wherever the host's callbacks have left that.
         */
        const growRow = (): void => {
            const newRow = this.model.models.structure.addTrailingRow();
            if (!newRow) return;
            lastRow = this.model.data.rows.length - 1;
            rowIndex = newRow.index - 1;
        };

        if (e.key === "Tab") {
            // Tabbing off the last cell goes onto a new row, which is how a row gets filled in
            // without touching the mouse.
            if (!e.shiftKey && rowIndex === lastRow && columnIndex === lastColumn) growRow();

            // Where there is no next cell, Tab leaves the grid, as from any other control: a grid
            // that keeps every Tab is a trap for whoever has no pointer. The browser moves the
            // focus, so the key is not prevented. A grid nothing is focused in is entered by Tab
            // and passed by Shift+Tab.
            const noNextCell = e.shiftKey
                ? rowIndex < 0 || (rowIndex === 0 && columnIndex <= firstColumn)
                : rowIndex === lastRow && columnIndex === lastColumn;
            if (noNextCell && !this.model.options.tabWraps) {
                this.model.models.structure.dropUntouchedTrailingRow(true);
                return;
            }
        }

        e.preventDefault();
        e.stopPropagation();

        // Nothing focused yet — the first navigation key lands on the first data cell. The
        // reference did nothing at all here, which makes a freshly tabbed-into grid feel
        // broken.
        if (rowIndex < 0 || columnIndex < 0) {
            this.moveByKey(0, firstColumn, "click");
            return;
        }

        switch (e.key) {
            case "ArrowDown":
                if (rowIndex === lastRow && !command && !e.shiftKey) growRow();
                rowIndex = command
                    ? Math.min(lastRow, rowIndex + page)
                    : Math.min(lastRow, rowIndex + 1);
                break;
            case "ArrowUp":
                rowIndex = command
                    ? Math.max(0, rowIndex - page)
                    : Math.max(0, rowIndex - 1);
                break;
            case "PageDown":
                rowIndex = Math.min(lastRow, rowIndex + page);
                break;
            case "PageUp":
                rowIndex = Math.max(0, rowIndex - page);
                break;
            case "End":
                rowIndex = lastRow;
                if (command) columnIndex = lastColumn;
                break;
            case "Home":
                rowIndex = 0;
                if (command) columnIndex = firstColumn;
                break;
            case "ArrowLeft":
                columnIndex = command
                    ? firstColumn
                    : Math.max(firstColumn, columnIndex - 1);
                break;
            case "ArrowRight":
                // ctrl+→ on the last column adds one, rather than doing nothing twice.
                if (
                    command &&
                    columnIndex === lastColumn &&
                    this.model.models.structure.canAddColumns &&
                    this.model.models.structure.addBlankColumns(1).length
                ) {
                    lastColumn = this.model.data.columns.length - 1;
                }
                columnIndex = command
                    ? lastColumn
                    : Math.min(lastColumn, columnIndex + 1);
                break;
            case "Tab":
                if (e.shiftKey) {
                    if (columnIndex > firstColumn) {
                        columnIndex--;
                    } else {
                        columnIndex = lastColumn;
                        rowIndex = Math.max(0, rowIndex - 1);
                    }
                } else {
                    columnIndex =
                        columnIndex < lastColumn ? columnIndex + 1 : firstColumn;
                    if (columnIndex === firstColumn && rowIndex < lastRow) rowIndex++;
                }
                break;
            default:
                break;
        }

        this.moveByKey(
            rowIndex,
            columnIndex,
            // Shift extends the selection, exactly as shift-clicking does. Tab is excluded:
            // shift+Tab is "go back one cell", not "extend".
            e.shiftKey && e.key !== "Tab" ? "shiftClick" : "click",
        );
    };

    /**
     * Move the focus to a cell for a key, and the browser's focus back to the grid: the key may have
     * been pressed on a link or a button in a cell, which the focus has left now. Not when the host
     * has put it somewhere else, on hearing of the new cell.
     */
    private moveByKey(rowIndex: number, colIndex: number, selType: SelectionType): void {
        const root = this.model.renderModel?.gridRef.current;
        const before = root && activeElementOf(root);
        this.updateFocus(rowIndex, colIndex, selType, { withScroll: true });

        if (!root || !before || before === root || !root.contains(before)) return;
        const now = activeElementOf(root);
        if (!now || now === before || now === root.ownerDocument.body) this.model.focusGrid();
    }
}
