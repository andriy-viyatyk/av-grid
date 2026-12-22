/**
 * The hub every other model hangs off.
 *
 * Ported from `AVGrid/model/AVGridModel.ts`. Three things replace the React machinery:
 *
 * | Reference | Here |
 * |---|---|
 * | `extends TComponentModel<State, Props>` | `extends Model<State>`, with `options` a plain field |
 * | `useModel()` re-running each render | explicit setters, each calling the same handler |
 * | `EffectsModel` | dissolved — the lifecycle is called directly, not observed |
 *
 * The state object holds only what a *repaint* depends on and the host may change: the sort,
 * and (from task 12) the open editor. Everything derived lives on `data`.
 */

import { Model, type RenderGridModel, type RerenderInfo } from "av-render-grid";
import { searchWords } from "../gridUtils";
import { markSearchWords } from "../highlight";
import type { ResolvedOptions } from "../options";
import type { CellContext, CellEdit, Column, Filter, SortState } from "../types";
import { AVGridData } from "./AVGridData";
import { AVGridEvents } from "./AVGridEvents";
import { ChangeModel } from "./ChangeModel";
import { ColumnsModel } from "./ColumnsModel";
import { CopyPasteModel } from "./CopyPasteModel";
import { EditingModel } from "./EditingModel";
import { FiltersModel } from "./FiltersModel";
import { FocusModel } from "./FocusModel";
import { RowsModel } from "./RowsModel";
import { SelectedModel } from "./SelectedModel";
import { SortColumnModel } from "./SortColumnModel";
import { StructureModel } from "./StructureModel";
import { TreeColumnModel } from "./TreeColumnModel";
import { WriteModel } from "./WriteModel";

export interface AVGridState<R = any> {
    /**
     * Arity follows `options.multiSort`: a single `SortColumn` when off (the original shape),
     * a non-empty `readonly SortColumn[]` when on. Never an empty array — unsorted is
     * `undefined` in either mode. `sortAsList()` unpacks it; nothing else branches on the union.
     */
    sort?: SortState;
    cellEdit?: CellEdit<R>;
}

/** Shared, so turning highlighting off never allocates. */
const EMPTY_WORDS: readonly string[] = [];

export class AVGridModels<R> {
    readonly changes: ChangeModel<R>;
    readonly columns: ColumnsModel<R>;
    readonly sortColumn: SortColumnModel<R>;
    readonly filters: FiltersModel<R>;
    readonly rows: RowsModel<R>;
    readonly selected: SelectedModel<R>;
    readonly focus: FocusModel<R>;
    readonly write: WriteModel<R>;
    readonly editing: EditingModel<R>;
    readonly copyPaste: CopyPasteModel<R>;
    readonly structure: StructureModel<R>;
    readonly tree: TreeColumnModel<R>;

    constructor(model: AVGridModel<R>) {
        // Order matters: `columns` must exist before `rows`, because the first
        // `updateColumnsData()` sends a data change that `RowsModel` reacts to. `selected` and
        // `focus` come last so neither revalidates against a half-built pipeline — and
        // `editing` after `focus`, because every edit starts from where the focus is, and
        // `copyPaste` after both — a paste is a batch of edits over the selection — and
        // `structure` last, because adding a row moves the focus, deleting one closes an open
        // editor, and a paste that overflows the grid asks it to grow.
        // `filters` before `rows` because the first `updateRows()` reads the filter list, and
        // a restore from storage has to have happened by then or the grid's first paint shows
        // rows the user had filtered away.
        this.changes = new ChangeModel<R>(model);
        this.columns = new ColumnsModel<R>(model);
        this.sortColumn = new SortColumnModel<R>(model);
        this.filters = new FiltersModel<R>(model);
        this.rows = new RowsModel<R>(model);
        this.selected = new SelectedModel<R>(model);
        this.focus = new FocusModel<R>(model);
        this.write = new WriteModel<R>(model);
        this.editing = new EditingModel<R>(model);
        this.copyPaste = new CopyPasteModel<R>(model);
        this.structure = new StructureModel<R>(model);
        // Reads options only; no ordering constraint.
        this.tree = new TreeColumnModel<R>(model);
    }
}

export class AVGridModel<R = any> extends Model<AVGridState<R>> {
    options: ResolvedOptions<R>;
    renderModel: RenderGridModel | null = null;
    /** Set by `destroy()`. What outlives it — a clipboard answer, a late callback — asks this. */
    disposed = false;

    readonly data: AVGridData<R>;
    readonly events = new AVGridEvents<R>();
    readonly models: AVGridModels<R>;

    /**
     * Transient cross-model flags. Kept off `state` because a change to one never repaints
     * on its own — whoever sets it also marks the cells it affects.
     */
    readonly flags: {
        /** The column being dragged to a new position, while a reorder is in flight. */
        dragColumnKey?: string;
        dragOverColumnKey?: string;
        /**
         * The open filter popover, if there is one. Structural rather than typed as `Popover`
         * so the model layer keeps not importing the view layer — what the model needs is to
         * light the right funnel and to be able to close it on `destroy()`.
         */
        filterPopover?: { columnKey: string; close: () => void };
        /** The open context menu, if there is one. Same shape and the same reason. */
        contextMenu?: { close: () => void };
    } = {};

    constructor(options: ResolvedOptions<R>) {
        super({ sort: options.sort ?? undefined });
        this.options = options;
        this.data = new AVGridData<R>([], []);
        this.models = new AVGridModels<R>(this);

        // Prime the pipeline: columns first (rows are filtered against them), then rows.
        this.models.columns.updateColumnsData(options.columns);
        this.models.rows.updateRows();
    }

    // -----------------------------------------------------------------------
    // Wiring
    // -----------------------------------------------------------------------

    setRenderModel = (renderModel: RenderGridModel | null): void => {
        this.renderModel = renderModel;
    };

    /** Mark cells dirty. The whole performance story is in how narrow this argument is. */
    update = (rerender?: RerenderInfo): void => {
        this.renderModel?.update(rerender);
    };

    requestRepaint = (): void => {
        this.renderModel?.requestRepaint();
    };

    /**
     * May the user drag headers into a new order? The one answer for the three places that
     * ask — `HeaderCell` (`draggable`), `GridInteractions.onDragStart` (a drag already primed)
     * and `GridInteractions.reorderAllowed` (the drop) — so the conditions cannot drift apart.
     * Off by the host's choice (`disableColumnReorder`) or by the library's rule (a grouped
     * order is a prepared view). Pinning is a per-column condition and stays with the callers.
     */
    reorderEnabled = (): boolean =>
        !this.options.disableColumnReorder && !this.data.hasGroups;

    /**
     * The height of one header band: `headerHeight`, or `rowHeight` when the host did not set
     * it. The one number the engine's row 0, `HeaderCell`'s two-row offset and `GroupHeader`'s
     * band read, so the three cannot drift. Not resolved into the options at create time
     * because its default is another option's *current* value.
     */
    headerBand = (): number =>
        this.options.headerHeight ?? this.options.rowHeight;

    /**
     * Give the grid keyboard focus.
     *
     * Keys are handled on the root — see `GridInteractions` — so this is what a handler calls
     * after doing something that could have moved focus elsewhere.
     */
    focusGrid = (): void => {
        this.renderModel?.gridRef.current?.focus({ preventScroll: true });
    };

    // -----------------------------------------------------------------------
    // Coordinates
    // -----------------------------------------------------------------------

    /**
     * Grid row 0 is the header, so data row *n* is grid row *n + 1*. Every conversion in the
     * library goes through these two, rather than scattering `± 1` across the views.
     */
    gridRowToDataRow = (gridRow: number): number => gridRow - 1;
    dataRowToGridRow = (dataRow: number): number => dataRow + 1;

    rowKeyAt = (dataRow: number): string => {
        const row = this.data.rows[dataRow];
        return row === undefined ? "" : this.options.getRowKey(row);
    };

    /** The context object handed to `render`, `onCellClass` and the cell callbacks. */
    cellContext = (dataRow: number, colIndex: number): CellContext<R> | undefined => {
        const row = this.data.rows[dataRow];
        const column = this.data.columns[colIndex];
        if (row === undefined || column === undefined) return undefined;

        return {
            value: (row as any)[column.key],
            row,
            column,
            rowIndex: dataRow,
            colIndex,
            rowKey: this.options.getRowKey(row),
            highlight: this.highlightText,
        };
    };

    // -----------------------------------------------------------------------
    // Host-facing setters — the explicit replacements for the reference's prop sync
    // -----------------------------------------------------------------------

    setRows = (rows: readonly R[]): void => {
        this.options.rows = rows;
        this.models.rows.updateRows();
    };

    setColumns = (columns: Column<R>[]): void => {
        this.models.columns.setColumns(columns);
    };

    setSort = (sort: SortState | undefined): void => {
        this.models.sortColumn.setSort(sort);
    };

    setFilters = (filters: readonly Filter[] | undefined): void => {
        this.models.filters.setFilters(filters);
    };

    setSearchString = (searchString: string | undefined): void => {
        if (this.options.searchString === searchString) return;
        this.options.searchString = searchString;
        this.models.focus.keepInView(this.models.rows.refilterRows);
    };

    /**
     * `CellContext.highlight` — escape a host's text and mark the search words in it.
     *
     * One function per *grid*, not one per cell: it is handed to every context built for a
     * `render`, a `cellClass` or an `onCellClass`, so allocating a closure here would be an
     * allocation on the per-cell path. It reads `data.searchWords` when called, which is
     * already the resolved answer to both `searchString` and `highlightSearch`.
     */
    highlightText = (text: unknown): string =>
        markSearchWords(
            text === null || text === undefined ? "" : String(text),
            this.data.searchWords,
        );

    /**
     * Recompute the words cells highlight, from the two options that decide them.
     *
     * Called from `RowsModel.updateRows` — every path that changes the search string runs it —
     * and from `setOptions` when `highlightSearch` or `highlightString` is set on its own, which
     * changes what is painted without changing which rows survive.
     *
     * Two sources, and the marked set is their union: `searchString`, which also filtered the
     * rows, and `highlightString`, which only marks. The `extra.length ?` branch is what keeps
     * the common case allocation-free — `searchWords` returns the *same* empty array for every
     * empty input, and `data.searchWords` is read on the per-cell paint path, so with no
     * `highlightString` the result must stay `search` by identity rather than a fresh copy.
     */
    syncSearchWords = (): void => {
        if (this.options.highlightSearch === false) {
            this.data.searchWords = EMPTY_WORDS;
            return;
        }
        const search = searchWords(this.options.searchString);
        const extra = searchWords(this.options.highlightString);
        this.data.searchWords = extra.length ? [...search, ...extra] : search;
    };

    override dispose(): void {
        this.disposed = true;
        this.events.clear();
        this.data.onChange.clear();
        this.renderModel = null;
        super.dispose();
    }
}
