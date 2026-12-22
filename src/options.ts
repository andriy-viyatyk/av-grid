/**
 * The options object — the surface an agent writes by hand.
 *
 * Everything except `rows` is optional, and there is no required call order: an option can be
 * supplied at `create()` or later through `setOptions()`, and the two paths run the same code.
 *
 * The reference had no equivalent of this type. `AVGridProps` was a React props interface in
 * which the host owned all the state — columns, sort, selection and focus were passed *down*
 * with a setter passed back *up*. That is the wrong shape for a library called from plain
 * JavaScript, so here the grid owns its state and reports changes through callbacks. A host
 * that wants control still has it: every piece of state has a getter and a setter.
 */

import type {
    AddColumnsEvent,
    AddRowsEvent,
    CellContext,
    CellEditEvent,
    CellFocus,
    ChangeSource,
    ClassValue,
    Column,
    DataChangeEvent,
    DeleteColumnsEvent,
    DeleteRowsEvent,
    Filter,
    GetFilterOptions,
    GridContextMenuEvent,
    InvalidEditEvent,
    MenuItem,
    PersistFiltersOptions,
    ColumnGroupContext,
    RowContext,
    SortState,
    TreeColumnOptions,
} from "./types";

export interface AVGridOptions<R = any> {
    // -----------------------------------------------------------------------
    // Data
    // -----------------------------------------------------------------------

    /** The rows to display. The only required option. */
    rows: readonly R[];

    /**
     * The columns to display. Inferred from the first rows' keys when omitted — see
     * `inferColumns` in `validate.ts` for exactly what that produces.
     */
    columns?: Column<R>[] | undefined;

    /**
     * A stable identity for a row, used by selection, focus and editing so they survive
     * sorting and filtering.
     *
     * Inferred when omitted: the first of `id`, `key`, `_id`, `uuid` and `rowKey` that the rows
     * have, otherwise an identity assigned per row object on first sight. The inferred form is stable across
     * sorting and filtering but not across a `setRows()` that rebuilds the row objects.
     *
     * Keys must be unique. Rows that repeat an inferred `id` are told apart by object, with a
     * warning; rows that repeat a key returned from here are treated as one row.
     */
    getRowKey?: ((row: R) => string) | undefined;

    // -----------------------------------------------------------------------
    // Row selection
    // -----------------------------------------------------------------------

    /**
     * Show the checkbox column, pinned to the left of the data columns.
     *
     * The column is the grid's, not the host's: it does not appear in `getColumns()` and does
     * not survive into `setColumns()`, so a host can rewrite its columns without having to
     * remember to put the checkbox back.
     */
    selectColumn?: boolean | undefined;

    /**
     * Initially selected rows, by row key — the value `getRowKey` returns, not the row index.
     * Keys are used throughout so a selection survives sorting and filtering.
     */
    selected?: readonly string[] | undefined;

    /**
     * The focused cell, and the range selected around it.
     *
     * ```js
     * AVGrid.create(el, { rows, focus: { rowKey: "42", columnKey: "name", isDragging: false } });
     * grid.setOptions({ focus });     // or grid.setFocus(focus) — the same call
     * ```
     *
     * The counterpart of `onFocusChange`, and the last piece of grid state to become an option:
     * `sort`, `filters` and `selected` were always settable this way, and focus was reachable
     * only through the instance. It is one now so that a host holding grid state — a React
     * component with `focus={focus} onFocusChange={setFocus}`, a session it restores on reload —
     * can hand back everything it was given, not most of it.
     *
     * **Echoing it straight back is safe.** Setting a focus equal in value to the current one
     * does nothing at all: no repaint, and no second `onFocusChange`. So the round trip
     * *grid moves the focus → `onFocusChange` → host state → `focus` → back in* terminates,
     * which is what makes it usable as a controlled value.
     *
     * `selection` may be left off for a single focused cell. Keys alone are enough — the
     * indices are resolved from them, and where the two disagree the key wins — which is what
     * makes a focus restored from storage land on the right row after a sort. With no rows yet it
     * waits for them.
     *
     * **`isDragging` is ignored here.** It belongs to the pointer, not to the host: a value
     * echoed back arrives one event after the release that ended the drag, and a value restored
     * from storage describes a pointer that is not there. Whatever is passed, the grid keeps its
     * own.
     */
    focus?: CellFocus<R> | null | undefined;

    /**
     * The set of selected rows changed, by checkbox or by `setSelected()`.
     *
     * Receives the keys; call `grid.getSelectedRows()` for the row objects, which is O(rows)
     * and so is not done for you on every click.
     */
    onSelectionChange?: ((selectedKeys: string[]) => void) | undefined;

    /**
     * Keep `Tab` inside the grid. Default `false`: from the last cell `Tab` goes on to whatever
     * comes after the grid on the page, and `Shift+Tab` from the first cell to what comes before
     * it, so that a user without a pointer can leave.
     *
     * With `true`, `Tab` in the last cell goes back to the first column of the last row, and
     * `Shift+Tab` in the first cell to the last column of the first row. For a page that is
     * nothing but the grid. With `canAddRows`, `Tab` in the last cell adds a row either way.
     */
    tabWraps?: boolean | undefined;

    // -----------------------------------------------------------------------
    // Editing
    // -----------------------------------------------------------------------

    /**
     * Let the user edit cells in place.
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,
     *     editable: true,
     *     onEdit: (edit) => save(edit.rowKey, edit.columnKey, edit.value),
     * });
     * ```
     *
     * Editing starts on a double-click, on F2 or Enter, or simply by typing into a focused
     * cell; it commits on Enter, Tab or blur and cancels on Escape. Boolean columns have no
     * text editor — Space, Enter or a double-click toggles them across the whole selection —
     * and Delete clears every editable cell in the selection.
     *
     * Per-column opt-outs: `readonly: true` on a column, and any status column (the checkbox).
     *
     * **The grid writes the value into the row object** (`row[column.key] = value`), after asking
     * `onEdit`. That is the behaviour an agent expects from `editable: true` alone — the
     * reference edited nothing without a callback, which reads as a broken grid. Return `false`
     * from `onEdit` to keep the write from happening and own the update yourself.
     */
    editable?: boolean | undefined;

    /**
     * A cell was edited. Fires once per committed cell, *before* the value is written, so
     * returning `false` rejects it.
     *
     * A range delete or a boolean toggle across a selection fires this once per cell. The rows may
     * be replaced in here, with `grid.setRows()`: the cells still to come are known by row key and
     * column key, not by position.
     */
    onEdit?: ((edit: CellEditEvent<R>) => void | boolean) | undefined;

    /**
     * What the user entered was not written. `reason` says why: the value could not be coerced to
     * the column's type (`"invalid"` — usually a value that is not one of the column's `options`),
     * or its row or column was removed while the editor was open (`"rowRemoved"`,
     * `"columnRemoved"`), and `value` is then the only copy of what was typed.
     *
     * This is where the reference called `beep()` from Persephone's audio utility. A library
     * should not make noise uninvited, so the sound is the host's to make: the default is to do
     * nothing at all.
     */
    onInvalidEdit?: ((edit: InvalidEditEvent<R>) => void) | undefined;

    /**
     * The data has changed. Fires **after** the change and **once per action**: once for a paste of
     * a thousand cells that also added rows, once for a call of `grid.addRows()`.
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,
     *     editable: true,
     *     onDataChange: () => save(grid.getRows()),
     * });
     * ```
     *
     * `e.reason` says what was done, `e.source` whether the user did it or your code, and the lists
     * say what is different now. It is for what the grid changes. Rows and columns *you* hand over,
     * with `setRows()`, `setColumns()` or `setOptions()`, are not reported back to you. Neither is a
     * repaint, a sort, a filter, or a change that was refused.
     *
     * `onEdit`, `onAddRows`, `onDeleteRows` and the column ones come before the change and can refuse
     * it. The blank row that `↓` adds (`provisional` there) is reported here when something is entered
     * into it, and never if nothing is.
     */
    onDataChange?: ((e: DataChangeEvent<R>) => void) | undefined;

    // -----------------------------------------------------------------------
    // Adding and deleting rows and columns
    // -----------------------------------------------------------------------

    /**
     * Let the user add rows: an **+ add row** button under the last row, ctrl+Insert, ArrowDown
     * or Tab off the end of the grid, and a paste that is taller than the grid.
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,
     *     editable: true,
     *     canAddRows: true,
     *     newRow: () => ({ id: crypto.randomUUID(), name: "", score: 0 }),
     *     onAddRows: (e) => save(e.rows),
     * });
     * ```
     *
     * The four `can*` options govern *the user's* affordances only. `grid.addRows()` and the
     * other methods always work — an API call is the host's own decision, and needing to set an
     * option before your own code may call a method is a trap, not a safeguard.
     */
    canAddRows?: boolean | undefined;
    /** Let the user delete rows — ctrl+Delete deletes the selected ones. */
    canDeleteRows?: boolean | undefined;
    /** Let the user add columns — ctrl+shift+Insert, ctrl+→ off the last column, and a `+` in the header. */
    canAddColumns?: boolean | undefined;
    /** Let the user delete columns — ctrl+shift+Delete deletes the selected ones. */
    canDeleteColumns?: boolean | undefined;

    /**
     * What a blank row contains. Called once per row being added, with the index it will land at.
     *
     * The default produces `{}` — plus a unique placeholder for the row-key property when the
     * grid inferred one, because two rows sharing a key would confuse selection, focus and
     * editing. Supply this whenever a blank row needs anything else.
     */
    newRow?: ((index: number) => R) | undefined;

    /**
     * What a blank column looks like. The default is `{ key: "column<n>", name: "Column <n>" }`.
     *
     * The index starts at the number of columns and is different on every call, also within one
     * batch: a paste that needs three more columns asks three times before it adds any. A key that
     * is taken already is asked for again, with the next index.
     */
    newColumn?: ((index: number) => Column<R>) | undefined;

    /** Text on the add-row button. Default `` `add ${rowNoun}` ``, so `"add row"`. */
    addRowLabel?: string | undefined;

    /**
     * What this grid calls one of its rows. Default `"row"`.
     *
     * ```js
     * AVGrid.create(el, { rows: links, rowNoun: "link", canAddRows: true, canDeleteRows: true });
     * // the menu reads "Insert 3 links" / "Delete 1 link"; the button reads "+ add link"
     * ```
     *
     * Not every grid holds "rows" — a grid of links holds links, a grid of environment
     * variables holds variables, and on those a menu offering `Insert 3 rows` reads as though the
     * grid does not know what it contains. Give it the **singular** noun and the grid pluralises
     * it: the three row items in the context menu and the add-row button's text and title.
     *
     * `addRowLabel` still overrides the button outright. Columns are unaffected — there is no
     * `columnNoun`, because nothing has asked to rename them.
     */
    rowNoun?: string | undefined;

    /**
     * Rows are about to be added, however that was triggered. Return `false` to cancel.
     *
     * Fires *before* the insert, like `onEdit`, so the callback can fill the rows in or refuse
     * them. `grid.getRows()` afterwards includes them.
     */
    onAddRows?: ((e: AddRowsEvent<R>) => void | boolean) | undefined;
    /** Rows are about to be deleted. Return `false` to cancel — this is where a confirm goes. */
    onDeleteRows?: ((e: DeleteRowsEvent<R>) => void | boolean) | undefined;
    /** Columns are about to be added. Return `false` to cancel. */
    onAddColumns?: ((e: AddColumnsEvent<R>) => void | boolean) | undefined;
    /** Columns are about to be deleted. Return `false` to cancel. */
    onDeleteColumns?: ((e: DeleteColumnsEvent<R>) => void | boolean) | undefined;

    // -----------------------------------------------------------------------
    // Clipboard
    // -----------------------------------------------------------------------

    /**
     * Turn off the grid's clipboard handling. On by default — no option is needed to get it.
     *
     * ctrl+C copies the selected range as tab-separated text, which is what Excel, Sheets and
     * Numbers paste as cells; ctrl+shift+C adds a header row; ctrl+V pastes into the selection;
     * ctrl+X copies and then clears, on an `editable` grid. Pasting writes through the same path
     * as typing, so `validate`, `readonly` and `onEdit` all still apply.
     *
     * Set this when the page has its own clipboard behaviour to run instead.
     */
    disableClipboard?: boolean | undefined;

    // -----------------------------------------------------------------------
    // Layout
    // -----------------------------------------------------------------------

    /** Row height in pixels. Default 24. Uniform — variable data-row heights are not supported. */
    rowHeight?: number | undefined;
    /**
     * The header's own height in pixels. Defaults to `rowHeight`, so a grid that never sets it
     * behaves as before. Set it when the rows are tall for the sake of multi-line cell content
     * and the header — one line of text — should not grow with them. This is the height of one
     * header *band*: with `Column.group` in play the header is `headerHeight * 2`, the same
     * relationship `rowHeight` had. Footer rows keep `rowHeight`.
     */
    headerHeight?: number | undefined;
    /**
     * Keep the grid as wide as its host: no slack after the last column, and no sideways scrolling
     * while the columns fit. Fixed widths are not stretched. To fill the width, give a column a
     * percentage, usually `width: "100%"`, which works without this option too.
     */
    fitToWidth?: boolean | undefined;
    /** Draw the static cell borders. Default `true`; `false` gives a borderless list look. */
    cellBorders?: boolean | undefined;
    /** CSS height for the root. Set it to let the grid grow instead of filling its parent. */
    growToHeight?: string | undefined;
    growToWidth?: string | undefined;
    /** Extra rows/columns rendered outside the viewport. Defaults: 4 rows, 1 column. */
    overscanRow?: number | undefined;
    overscanColumn?: number | undefined;
    /**
     * Height in pixels of the slack below the last row. Default 20.
     *
     * ```js
     * AVGrid.create(el, { rows, whiteSpaceY: 0 });    // no trailing slack at all
     * AVGrid.create(el, { rows, whiteSpaceY: 24, extraElement: footer });   // room for a footer
     * ```
     *
     * The grid reserves a little room past the last row so the final one can scroll clear of the
     * bottom edge. Set it to `0` to take that away, or raise it to make room for an
     * `extraElement` taller than the default — which is the reason it is exposed: a footer
     * that reserved its own space would be an element silently changing the grid's geometry.
     *
     * **There is deliberately no `whiteSpaceX`.** The horizontal slack interacts with
     * `fitToWidth` and percentage column widths through the column-fitting arithmetic, which has
     * already produced one spurious horizontal scrollbar; a second control over it with nothing
     * asking for it is how that comes back. Ask if you need one.
     */
    whiteSpaceY?: number | undefined;

    // -----------------------------------------------------------------------
    // Presentation
    // -----------------------------------------------------------------------

    /** Extra class on the root element, for host styling. */
    className?: string | undefined;
    /** Debug label, emitted as `data-name` on the root. Never used for styling. */
    name?: string | undefined;
    /**
     * Inject the grid's stylesheet into the document on first use. Default `true`.
     *
     * Set `false` if you link `av-grid.css` yourself. The injected sheet is added once per
     * document however many grids are created, and carries no `!important`, so any host rule
     * of equal specificity wins.
     */
    injectStyles?: boolean | undefined;
    /**
     * One host element placed after the last row, inside the scrolling content.
     *
     * ```js
     * const footer = document.createElement("div");
     * footer.textContent = "Load more";
     * const grid = AVGrid.create(el, { rows, extraElement: footer, whiteSpaceY: 24 });
     * grid.setOptions({ extraElement: null });   // and it goes away
     * ```
     *
     * For the one thing a grid needs after its rows that is not a row: a "Load more" footer, an
     * empty-state line, a total. It scrolls with the content, and the grid **parents it and
     * nothing else** — it is never inspected, cleared, restyled beyond the `avg-extra`
     * class, or destroyed. `destroy()` takes it out of the DOM and leaves it intact and
     * reusable, because the host made it.
     *
     * The stylesheet positions it as a full-width band at the bottom of the content. Override
     * with one more class — `.avg-grid .avg-extra.my-chip { left: 4px; right: auto; }`
     * — and set its own colour, padding and height: only the host knows what the grid's
     * background is.
     *
     * Two things worth knowing rather than working around:
     *
     * - It lives in the trailing slack, which is 20 px. **Taller than that overlaps the last
     *   row** — pair it with `whiteSpaceY` to reserve the room, or give it an opaque
     *   background.
     * - **It shares that strip with the add-row button** (`canAddRows`), which sits at the
     *   bottom left. A grid that wants both positions its own element clear of it.
     */
    extraElement?: HTMLElement | null | undefined;

    /**
     * Rows pinned to the bottom of the grid — a grand total, a subtotal band.
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,
     *     columns,
     *     footerRows: [{ label: "Total", spend: 4_812_500, members: 71_475 }],
     *     footerRowClass: () => "grand-total",
     * });
     * ```
     *
     * Footer rows **are rows**: the same shape as `rows`, rendered through the same columns —
     * `formatValue`, `displayFormat`, `align`, `render` and `cellClass` all apply unchanged, so
     * number formatting is never written twice. And they are **only** rendered: invisible to
     * sorting, filtering and `searchString` (they never move and never disappear), to row
     * selection and select-all, to `getVisibleRows()` / `onVisibleRowsChange` (those keep
     * meaning data rows), to editing (readonly regardless of `editable`), to the add/delete-row
     * affordances, and to a range selection and its copy — a drag downwards stops at the last
     * data row. `getRowKey` is never called for one; each is keyed `avg-footer-<n>` internally.
     *
     * Cells carry `avg-footer-cell` (plus the column's own `cellClass`), and the whole band is
     * `avg-sticky-bottom`. With `footerRows` present the trailing slack (`whiteSpaceY`) is not
     * added — the band itself is what the last data row scrolls clear of — and `extraElement`
     * sits **above** the band, still scrolling with the content.
     */
    footerRows?: readonly R[] | undefined;
    /**
     * Extra classes for footer-row cells, alongside `avg-footer-cell`. Same contract as
     * `rowClass`: additive, re-evaluated on every repaint, and a class that stops being
     * returned goes away. `rowIndex` is the index into `footerRows`.
     */
    footerRowClass?: ((row: RowContext<R>) => ClassValue) | undefined;

    // -----------------------------------------------------------------------
    // Column groups
    // -----------------------------------------------------------------------

    /**
     * Render a group cell's content yourself, in place of the plain `group` label.
     *
     * ```js
     * columnGroupRender: ({ group, columns }) => `${group} <small>(${columns.length})</small>`
     * ```
     *
     * Return a string (treated as HTML) or an element; return `undefined` to keep the default
     * label for that group. The band itself appears whenever any visible column has a `group` —
     * see `Column.group`; this hook only changes what a group cell shows.
     */
    columnGroupRender?: ((
        context: ColumnGroupContext<R>,
    ) => string | HTMLElement | undefined | null) | undefined;

    /**
     * Extra classes for a group cell, added to `.avg-group-cell`.
     *
     * ```js
     * columnGroupClass: ({ group }) => (group === "Q2" ? "period-current" : undefined)
     * ```
     */
    columnGroupClass?: ((context: ColumnGroupContext<R>) => ClassValue) | undefined;

    // -----------------------------------------------------------------------
    // Sorting and filtering
    // -----------------------------------------------------------------------

    /**
     * The sort. Clicking a header cycles ascending → descending → none. **Arity follows
     * `multiSort`**: a single `SortColumn` by default, a `readonly SortColumn[]` (first
     * element sorts first) with `multiSort: true` — never a union at runtime.
     */
    sort?: SortState | null | undefined;
    /**
     * Sort by several columns at once. Default `false`.
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,
     *     multiSort: true,
     *     sort: [{ key: "region", direction: "asc" }, { key: "spend", direction: "desc" }],
     *     onSortChange: (sort) => console.log(sort),   // always an array here — [] when unsorted
     * });
     * ```
     *
     * With this on, `sort`, `getSort()` and `onSortChange` all hold arrays, and
     * **Ctrl+click** (Cmd+click on macOS) on a header *appends*: first Ctrl+click adds the
     * column ascending, the second flips it to descending, the third removes it from the list —
     * the other sorted columns stay put. A plain click still resets the sort to the clicked
     * column alone. When two or more columns sort, each sorted header shows its position
     * number beside the arrow.
     *
     * Off (the default), everything behaves and is typed exactly as before the option existed.
     */
    multiSort?: boolean | undefined;
    /** Free-text filter applied across every column's displayed value. */
    searchString?: string | undefined;
    /**
     * Mark the matched words inside the cells. Default `true`.
     *
     * ```js
     * AVGrid.create(el, { rows, searchString: "ann NY" });                          // accent text
     * AVGrid.create(el, { rows, searchString: "ann", highlightSearch: "both" });     // and a tint
     * AVGrid.create(el, { rows, searchString: "ann", highlightSearch: false });      // filter only
     * ```
     *
     * Every word of `searchString` is marked wherever it appears in a cell's *displayed* text,
     * case-insensitively. The colour is `--avg-search-match`, the accent unless a host changes
     * it, and the four values choose how it is applied:
     *
     * | Value | What a match looks like |
     * |---|---|
     * | `true` (default), `"text"` | The letters in the accent colour |
     * | `"background"` | A tint behind the letters, their own colour untouched |
     * | `"both"` | Both |
     * | `false` | Nothing. Rows still filter exactly as before |
     *
     * **Which shape suits a theme depends on its accent, so none is recommended here.** Leave
     * the default unless asked, or unless you have compared them on the actual host: a pale
     * accent can read dimmer than the text around it, where a tint helps; a saturated one turns
     * the tint into a solid block behind text of nearly its own colour, which is worse than the
     * default. `"background"` has a reason of its own — on a column whose text colour already
     * means something, a status or a rating, it marks without overriding it.
     */
    highlightSearch?: boolean | "text" | "background" | "both" | undefined;
    /**
     * Extra words to mark in the cells, **without filtering any row out**.
     *
     * ```js
     * AVGrid.create(el, { rows, highlightString: "connection refused" });
     * grid.setOptions({ highlightString: term });
     * ```
     *
     * `searchString` does two things — it narrows the rows *and* marks the words that kept
     * them. That is right for a search box the user is typing into. It is wrong when the words
     * came from somewhere this grid is not: a search-results panel that navigated the user
     * here, a URL fragment, a filter applied upstream. There the rows are already the right
     * rows, and hiding the ones that happen not to contain the term is a bug.
     *
     * So: **`searchString` when the user is searching *this* grid, `highlightString` when the
     * words came from outside it.** Both may be set at once, and the marked set is the union of
     * the two. `highlightSearch: false` silences both; `highlightSearch`'s shapes apply to both.
     */
    highlightString?: string | undefined;
    /**
     * Applied column filters.
     *
     * ```js
     * filters: [{ columnKey: "status", value: ["open", "pending"] }]
     * ```
     *
     * `columnName` and `type` are filled in from the column, and bare values are expanded to
     * `{ value, label }` — so `getFilters()` gives back more than was passed in.
     */
    filters?: Filter[] | undefined;
    /**
     * Remember the applied filters across reloads, under `Filters-${name}`.
     *
     * ```js
     * AVGrid.create(el, { rows, persistFilters: { name: "orders" } });
     * ```
     *
     * Passing this is the consent to write — nothing is stored otherwise. Stored filters take
     * precedence over `filters` above, which stays the default for a first visit. They are read at
     * `create()`; given to `setOptions()`, this says where the next change is stored.
     */
    persistFilters?: PersistFiltersOptions | undefined;
    /**
     * Supply the options a filter popover offers, instead of the column's distinct values.
     *
     * ```js
     * onGetOptions: (columns, filters, columnKey, search) => fetchValues(columnKey, search)
     * ```
     *
     * May return a promise. Receives the *other* applied filters, so options can cascade.
     */
    onGetOptions?: GetFilterOptions<R> | undefined;
    /**
     * Your word on a filter-bar chip. Called for every applied filter, whatever its type, with
     * the text the chip would have shown; return a string to use instead, or `undefined` to keep
     * the built-in text — so you override one case and inherit the rest.
     *
     * ```js
     * filterLabel: (filter, column, defaultText) =>
     *     filter.type === "text" && filter.value?.op === "blank" ? "has no value" : undefined
     * ```
     *
     * Runs after a custom definition's own `label` (which it receives as `defaultText`), and
     * `describeFilter()` honours it too, so chips you draw yourself agree with the bar. The
     * result is not truncated — you chose it — and it is the chip's tooltip as well. A throw is
     * caught, warned once naming the column, and the default text shows.
     */
    filterLabel?: ((
        filter: Filter,
        column: Column<R> | undefined,
        defaultText: string,
    ) => string | undefined) | undefined;
    /**
     * The host owns filtering: the grid keeps the whole filter UI — funnels, popovers, chips,
     * `onFiltersChange`, persistence — but never tests a row against `filters`. Default `false`.
     *
     * For rows that arrive already filtered, usually by a server:
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,                                              // one server-filtered page
     *     externalFilter: true,
     *     filterBar: true,
     *     onFiltersChange: (filters) => reload({ filters }), // the round trip is the host's
     *     onGetOptions: async (columns, filters, columnKey, search) =>
     *         (await fetch(`/values/${columnKey}?q=${search ?? ""}`)).json(),
     * });
     * ```
     *
     * Pass `onGetOptions` with this: the built-in checklist offers the distinct values of the
     * *loaded* rows, and a server-filtered page has every filter — including the column's own —
     * already baked in, so a checklist built from it can only offer values that already pass and
     * can never re-widen a filter. Only the host has seen the full value set.
     *
     * `searchString` still filters locally — it is a local row search by definition. A host
     * searching server-side should pass its words to `highlightString` instead, which marks
     * matches without filtering anything.
     *
     * Independent of `externalSort`: a grid may sort a loaded page locally while filtering
     * server-side.
     */
    externalFilter?: boolean | undefined;
    /**
     * The host owns sorting: the grid keeps the whole sort UI — header clicks, arrows,
     * `multiSort` position numbers, `aria-sort`, `onSortChange` — but never reorders the rows.
     * Default `false`.
     *
     * For rows that arrive already sorted, usually by a server:
     *
     * ```js
     * AVGrid.create(el, {
     *     rows,                                      // already in server order
     *     externalSort: true,
     *     onSortChange: (sort) => reload({ sort }),  // the round trip is the host's
     * });
     * ```
     *
     * Independent of `externalFilter`; `Column.sortValue` and `Column.rowCompare` are simply
     * never called while this is on.
     */
    externalSort?: boolean | undefined;
    /** A header click does not sort. `sort` and `setSort()` still do. */
    disableSorting?: boolean | undefined;
    /** Take the funnel off every header. A column opts out on its own with `filterType: null`. */
    disableFiltering?: boolean | undefined;
    /**
     * Take header drag-reorder off every column. Default `false`.
     *
     * For a grid whose column order *is* the data's order — a pivot with one column per period,
     * where dragging `Q2` before `Q1` would produce a grid that lies:
     *
     * ```js
     * AVGrid.create(el, { rows, columns, disableColumnReorder: true });
     * ```
     *
     * Governs the *gesture* only: sort, filter, resize and `hidden` keep working,
     * `onColumnsReorder` simply never fires, and `setColumns()` from the host still reorders.
     * Reordering is already off while column groups are shown and for pinned columns; this
     * makes that state the host's choice too. Flips live through `setOptions()`.
     */
    disableColumnReorder?: boolean | undefined;
    /**
     * Give one column a tree gutter — indent guides and a chevron or stub in front of the
     * column's ordinary content. The host's rows are already flat and in display order; the grid
     * changes nothing about which rows exist. See `TreeColumnOptions`.
     *
     * ```js
     * treeColumn: { key: "name", depth: (r) => r.depth, hasChildren: (r) => r.kids > 0, expanded: (r) => open[r.id] }
     * ```
     */
    treeColumn?: TreeColumnOptions<R> | undefined;
    /**
     * A tree row's chevron was pressed, or `→` / `←` on its focused tree cell: `expanded` is the
     * state the user asked for. The host updates its own state and hands back the rows it now
     * wants shown — usually `setRows(flatten())`; the grid repaints the chevron either way.
     *
     * **Optional on purpose.** Leave it out and the tree is a static, indented view: the chevrons
     * still show open / closed, they just do nothing, and `→` / `←` are plain column navigation.
     * Its *presence* is what turns the gesture on, so under `av-grid/react` it is a lane-3 option
     * (give it a stable identity), not a proxied callback.
     */
    onTreeToggle?: ((row: R, expanded: boolean) => void) | undefined;
    /**
     * Show a bar of removable filter chips directly above the grid.
     *
     * ```js
     * AVGrid.create(el, { rows, filterBar: true });
     * ```
     *
     * The bar takes no space until something is filtered. To put it somewhere else — a toolbar,
     * a panel of its own — leave this off and call `AVGrid.createFilterBar(el, { grid })`
     * instead; a grid can have any number of bars, mounted either way.
     *
     * Read at `create()`: the grid wraps itself in a flex column to make room, which is not
     * something to do to a page later. `setOptions({ filterBar: false })` still takes the bar
     * away, and `true` puts it back on a grid that was created with one.
     */
    filterBar?: boolean | undefined;

    // -----------------------------------------------------------------------
    // Callbacks
    // -----------------------------------------------------------------------

    /**
     * The sort changed — from a header click or `setSort()` alike. Arity follows `multiSort`:
     * one `SortColumn | undefined` by default, a `readonly SortColumn[]` (`[]` when unsorted)
     * with `multiSort: true`. Safe to hand straight back to `setSort()` — the value guard
     * makes the echo terminate.
     */
    onSortChange?: ((sort: SortState | undefined) => void) | undefined;
    /**
     * The applied filters changed — from the API, the header funnel or a filter chip alike.
     *
     * Receives the normalized list, which is safe to hand straight back to `setFilters()`:
     * setting the filters the grid already has does nothing, so an echo cannot loop.
     */
    onFiltersChange?: ((filters: Filter[]) => void) | undefined;
    /** A column is being resized. Fires for every step of the drag. */
    onColumnResize?: ((columnKey: string, width: number) => void) | undefined;
    /**
     * The user has finished resizing a column: the pointer was let go, once per drag, with the width
     * the column has now. This is where to save it.
     *
     * ```js
     * onColumnResizeEnd: () => save(grid.getColumnState())
     * ```
     */
    onColumnResizeEnd?: ((columnKey: string, width: number) => void) | undefined;
    /** The user has dragged a column to the place of another one. */
    onColumnsReorder?: ((sourceKey: string, targetKey: string) => void) | undefined;
    /**
     * Fires after any change to the column set, whatever caused it. Setting columns equal to the
     * current ones is not a change, so an echo cannot loop.
     *
     * `source` says who made it: `"user"` for a resize, a reorder or a column added in the grid,
     * `"api"` for your own `setColumns()`, `setOptions()`, `addColumns()` or `applyColumnState()`.
     */
    onColumnsChange?: ((columns: Column<R>[], source: ChangeSource) => void) | undefined;
    /** Initial viewport offset, applied after the first measured paint. Read at `create()` alone. */
    initialScroll?: { top: number; left: number } | undefined;
    /** Called after every scroll of a grid that is displayed. */
    onScrollChange?: ((scroll: { scrollTop: number; scrollLeft: number }) => void) | undefined;
    /**
     * Fires when the set of displayed rows changes — a sort, a filter, or `setRows()`, also while an
     * edit holds the row order still.
     */
    onVisibleRowsChange?: ((rows: readonly R[]) => void) | undefined;

    /**
     * The focused cell, and the range selected around it, changed.
     *
     * Fires for clicks, drags and keyboard navigation alike, and once per cell during a drag
     * rather than once per pointer move. `undefined` means the focus was cleared.
     *
     * Named for *cell* focus deliberately: `onSelectionChange` is reserved for row selection,
     * which is a different thing a grid can have selected.
     */
    onFocusChange?: ((focus: CellFocus<R> | undefined) => void) | undefined;

    onCellClick?: ((cell: CellContext<R>, e: MouseEvent) => void) | undefined;
    onCellDoubleClick?: ((cell: CellContext<R>, e: MouseEvent) => void) | undefined;
    onCellContextMenu?: ((cell: CellContext<R>, e: MouseEvent) => void) | undefined;

    /**
     * Extra items at the top of the context menu, above the built-in ones.
     *
     * ```js
     * getContextMenuItems: (e) => [
     *     { label: `Open ${e.rowKey}`, onClick: () => open(e.row) },
     * ]
     * ```
     *
     * Called every time the menu opens, so the items can reflect what was clicked. `e.target`
     * says whether the pointer was over a cell or a header; `e.selectedCount` is free to read,
     * `e.selection` copies the selected rows and so is a getter.
     */
    getContextMenuItems?: ((e: GridContextMenuEvent<R>) => MenuItem[]) | undefined;
    /**
     * Draw the context menu yourself, instead of the grid's.
     *
     * ```js
     * onGridContextMenu: (e, items) => myMenu.show(e.x, e.y, items)
     * ```
     *
     * Receives the point in viewport coordinates and the items the grid *would* have shown —
     * already filtered to the ones that apply — so a host menu can offer the same actions
     * without knowing how to build them. Each item's `onClick` does the work; nothing else is
     * needed to make them behave.
     *
     * Providing this suppresses the grid's own menu **and** the browser's. To get the platform
     * menu back instead, use `disableContextMenu`.
     */
    onGridContextMenu?: ((e: GridContextMenuEvent<R>, items: MenuItem[]) => void) | undefined;
    /**
     * Leave right-click alone: no grid menu, and the browser's own menu appears.
     *
     * The grid never shows its menu over an open cell editor either way — a user editing text
     * wants Cut/Paste/Spelling, which only the platform can offer.
     */
    disableContextMenu?: boolean | undefined;
    /**
     * Your own icons for the built-in items of the context menu, by item id.
     *
     * ```js
     * menuIcons: { "avg-copy": copySvg, "avg-delete-rows": trashElement, "avg-paste": undefined }
     * ```
     *
     * An icon is a string of markup or a `Node`, as in any `MenuItem`, and `undefined` takes the
     * icon away. An id that is not named keeps the grid's icon. The items `onGridContextMenu` gets
     * have these icons too. The ids are in `docs/api.md`.
     */
    menuIcons?: Record<string, MenuItem["icon"]> | undefined;
    /**
     * Extra class names for a cell, applied on top of the built-in state classes.
     *
     * The grid-wide arm of `Column.cellClass`: use this one when the rule spans columns, and the
     * column's own when it does not.
     *
     * ```js
     * onCellClass: (c) => (c.value === null ? "missing" : undefined)
     * ```
     */
    onCellClass?: ((cell: CellContext<R>) => ClassValue) | undefined;

    /**
     * Extra class names for every cell of a row — how a whole row is highlighted.
     *
     * ```js
     * rowClass: (r) => (r.row.overdue ? "overdue" : undefined)
     * ```
     *
     * There is no row *element* to put a class on: rows are not wrapped, which is what keeps a
     * one-row scroll to twelve node touches. So the class lands on each of the row's cells, and
     * a rule of `.avg-data-cell.overdue { background: … }` colours the row.
     *
     * Called once per cell, not once per row, so keep it a property read rather than a search.
     */
    rowClass?: ((row: RowContext<R>) => ClassValue) | undefined;
}

/** The resolved form: every option that has a default, with its default filled in. */
export interface ResolvedOptions<R = any> extends AVGridOptions<R> {
    columns: Column<R>[];
    getRowKey: (row: R) => string;
    rowHeight: number;
    /** Always present and normalized — `FiltersModel` owns it, `RowsModel` reads it. */
    filters: Filter[];
}

// ---------------------------------------------------------------------------
// The callback classification
// ---------------------------------------------------------------------------

/**
 * Every function-valued option, derived from the type itself.
 *
 * Nothing hand-written here: adding a function option to `AVGridOptions` adds it here, and the
 * assertion below then fails to compile until the new option is classified.
 */
type FunctionOptionKeys = {
    [K in keyof AVGridOptions<never>]-?: NonNullable<AVGridOptions<never>[K]> extends (
        ...args: never[]
    ) => unknown
        ? K
        : never;
}[keyof AVGridOptions<never>];

/**
 * The options that are **pure callbacks**: the grid calls them to report or to intercept, and
 * *not passing one at all* is exactly equivalent to passing one that returns `undefined`.
 *
 * That equivalence is the whole point of the list. A host adapter — `av-grid/react` is the first
 * — can install one stable proxy per key at `create()` time and forward to whatever function the
 * host holds *now*, without ever calling `setOptions()` again for a callback. That is what lets a
 * React consumer write `onEdit={(e) => …}` inline, re-created on every render, with neither
 * `setOptions` churn nor a stale closure.
 *
 * **Deliberately not here** — six function options whose mere *presence* changes behaviour, so a
 * proxy standing in for an absent one would change the grid:
 *
 * | Option | What presence means |
 * |---|---|
 * | `getRowKey` | absent → the grid infers a key; a proxy returning `undefined` would break identity |
 * | `newRow`, `newColumn` | absent → the grid's own blank-row / blank-column defaults |
 * | `onGetOptions` | absent → a filter popover offers the column's distinct values |
 * | `onGridContextMenu` | absent → the grid draws its own context menu |
 * | `onTreeToggle` | absent → the tree is static |
 *
 * Pass those six with a stable identity (a module-level function, or `useCallback`), because an
 * adapter has no choice but to treat them as ordinary options.
 *
 * The presence of a few of them costs work all the same: see {@link PAINT_PATH_CALLBACK_KEYS}. An
 * adapter should install proxies for those only when the host actually supplies them.
 */
export const CALLBACK_OPTION_KEYS = [
    "onSelectionChange",
    "onEdit",
    "onInvalidEdit",
    "onDataChange",
    "onAddRows",
    "onDeleteRows",
    "onAddColumns",
    "onDeleteColumns",
    "onSortChange",
    "onFiltersChange",
    "filterLabel",
    "onColumnResize",
    "onColumnResizeEnd",
    "onColumnsReorder",
    "onColumnsChange",
    "onVisibleRowsChange",
    "onScrollChange",
    "onFocusChange",
    "onCellClick",
    "onCellDoubleClick",
    "onCellContextMenu",
    "getContextMenuItems",
    "onCellClass",
    "rowClass",
    "footerRowClass",
    "columnGroupRender",
    "columnGroupClass",
] as const satisfies readonly FunctionOptionKeys[];

/** A member of {@link CALLBACK_OPTION_KEYS}. */
export type CallbackOptionKey = (typeof CALLBACK_OPTION_KEYS)[number];

/**
 * The subset of {@link CALLBACK_OPTION_KEYS} whose presence alone costs work for every cell. An
 * adapter proxies these only when the host supplies them.
 *
 * The class hooks cost it per painted cell, because the cell renderer builds a context object for
 * them. `onDataChange` costs it per written cell, because the grid keeps a list of what it wrote.
 */
export const PAINT_PATH_CALLBACK_KEYS = [
    "onCellClass",
    "rowClass",
    "footerRowClass",
    "onDataChange",
] as const satisfies readonly CallbackOptionKey[];

/** The function options deliberately left out of {@link CALLBACK_OPTION_KEYS} — see its table. */
type PresenceSensitiveOptionKey =
    | "getRowKey"
    | "newRow"
    | "newColumn"
    | "onGetOptions"
    | "onGridContextMenu"
    | "onTreeToggle";

type AssertNever<T extends never> = T;

/**
 * Compile-time gate. Add a function option to `AVGridOptions` without listing it either in
 * `CALLBACK_OPTION_KEYS` or in `PresenceSensitiveOptionKey`, and `npm run typecheck` fails here.
 */
export type _EveryFunctionOptionIsClassified = AssertNever<
    Exclude<FunctionOptionKeys, CallbackOptionKey | PresenceSensitiveOptionKey>
>;
