# av-grid API reference

A dependency-free, framework-agnostic virtualized data grid that renders straight to the DOM.
Built for 100,000+ rows with no lag while scrolling, selecting or editing.

This page is the complete public surface. It is written to be read in parts, mid-task: find the
section in the index below, and every entry carries the snippet you would actually type. Runnable
standalone files are the [examples](https://github.com/andriy-viyatyk/av-grid/tree/main/examples).

> **av-grid is not AG Grid.** The names differ by one character and nothing else does: av-grid
> shares no API, no options and no lineage with it. There is no `columnDefs`, no `rowData`, no
> `createGrid`, no module registration. If you are filling a gap from memory, fill it from this
> page — a half-remembered AG Grid call is *plausible and wrong*, which is the expensive kind of
> mistake. The UMD global is `AVGrid`, capital V.

**Index**

| Section | What it answers |
|---|---|
| [Install and the minimum call](#install-and-the-minimum-call) | The first grid on a page, which file to load, why a grid is blank |
| [The naming decision](#the-naming-decision) | `key` and `name`, and no aliases |
| [`AVGrid` statics](#avgrid-statics) | `create`, `createFilterBar`, `version`, `grid.element`, `grid.render` |
| **[Options](#options)** | |
| [Data](#data), [Row selection](#row-selection) | `rows`, `columns`, `getRowKey`; checkboxes, `focus`, `tabWraps` |
| [Editing](#editing) | `editable`, `onEdit`, what happens when the rows change under an editor, how an editor opens |
| [Adding and deleting](#adding-and-deleting-rows-and-columns) | The `can*` options, `newRow`, `rowNoun`, `provisional` rows |
| [Saving what changed](#saving-what-changed--ondatachange) | `onDataChange`, one event per action |
| [Clipboard](#clipboard), [Layout](#layout), [Presentation](#presentation) | `disableClipboard`; heights, `fitToWidth`, overscan; class names, `extraElement`, `footerRows` |
| [The four class hooks](#the-four-class-hooks) | Colouring a cell, a header, a row |
| [Sorting and filtering](#sorting-and-filtering), [`multiSort`](#multi-column-sort--multisort) | The options for both, and sorting by several columns |
| [`treeColumn`](#tree-column--treecolumn) | A tree gutter over flat rows, children that load on expand |
| [Context menu](#context-menu), [Cell events](#cell-events), [Change callbacks](#change-callbacks) | The remaining callbacks, each with when it fires |
| **[Columns](#columns)** | The `Column` type with every field and default |
| [`render`](#render--custom-cell-content), [`copyValue`](#copyvalue--what-a-cell-copies) | Drawing a cell, copying something else |
| [Which hook feeds what](#which-hook-feeds-what) | What the screen, sort, search, filters, copy and paste each read |
| [Sort hooks](#sorting-by-something-other-than-the-value) | `sortValue`, `rowCompare` |
| [`dataType`](#datatype), [`displayFormat`](#displayformat), [`width`](#width) | Types, formats, pixels and percent |
| [`hidden`](#hidden), [`pinned`](#pinned), [`isStatusColumn`](#isstatuscolumn), [`group`](#group--two-level-headers) | Hidden, sticky, non-data and grouped columns |
| [`validate`](#validate), [`editor`](#editor--a-custom-cell-editor), [`options`](#options-1) | What a typed or pasted value becomes, your own editor, dropdowns |
| [What is inferred](#what-is-inferred) | Columns, types and row keys when you leave them out |
| **[Instance methods](#instance-methods)** | |
| [Data](#data-1), [Rows and columns](#rows-and-columns) | `setRows`, `setColumns`, storing the column layout, adding and deleting |
| [Sorting and search](#sorting-and-search), [Search highlighting](#search-highlighting), [Filters](#filters) | `setSort`, `searchString` or `highlightString`, `setFilters` |
| [Row selection](#row-selection-1), [Editing](#editing-1) | `getSelected`, `startEdit`, `setCellValue`, `setCellValueByKey` |
| [Clipboard](#clipboard-1) | Copy modes, `pasteText`, what a copy carries between grids |
| [Focus and range selection](#focus-and-range-selection) | `focusCell`, `getCellAt`, how a focus is restored |
| [Changing options later](#changing-options-later) | `setOptions`: all or nothing, `undefined`, what is read once |
| [Introspection, painting, teardown](#options-introspection-painting-teardown) | `getState`, `refresh`, `scrollToRow`, `destroy` |
| [Callbacks, at a glance](#callbacks-at-a-glance) | Which can veto, and the event types |
| **[Filtering](#filtering)** | The filter object, a filter whose column is gone, the text filter, your own filter type, `onGetOptions`, server-side filtering, persistence |
| [The filter bar](#the-filter-bar) | Mounting a bar, pinned chips, `filterLabel`, chips of your own |
| [The context menu](#the-context-menu) | Adding items, replacing the menu, the item ids, `menuIcons` |
| [Keyboard reference](#keyboard-reference) | Every key, `Tab` out of the grid, input methods |
| [Theming](#theming) | The CSS tokens and where to set them |
| [Scrolling and the scrollbars](#scrolling-and-the-scrollbars) | Which element scrolls |
| [DOM contract](#dom-contract) | Classes and `data-*` to rely on, popovers in a `<dialog>`, footer rows, `extraElement` |
| [Driving the grid from an agent](#driving-the-grid-from-an-agent) | Tests and synthetic events |
| [Primitives](#primitives), [Helpers](#helpers), [The engine](#the-engine) | Everything else that is exported |
| [Errors and warnings](#errors-and-warnings), [Performance notes](#performance-notes), [Limits](#limits) | |

---

## Install and the minimum call

```html
<div id="host" style="height: 400px"></div>
<script type="module">
    import { AVGrid } from "./dist/av-grid.js";

    const grid = AVGrid.create("#host", {
        rows: [
            { id: 1, name: "Ada Lovelace", score: 98 },
            { id: 2, name: "Grace Hopper", score: 95 },
        ],
    });
</script>
```

That is the whole minimum call. Columns, header labels, widths, data types, alignment and row
keys are all inferred from the rows — see [What is inferred](#what-is-inferred).

**The host needs a height.** The grid measures its own root to decide what is on screen, so that
height has to be *definite*. A host with a height (`height: 400px`, a flex child, `position:
absolute`) gets a grid that fills it, also when it is only shown later. A host with no height of its
own gets a grid of 400 px, unless [`growToHeight`](#layout) says otherwise. If a grid renders blank,
`grid.getState().viewport.width` is the first thing to read: `0` is the answer to the commonest
integration failure.

**Builds.** A bundler takes the right file by itself. By hand:

| File | |
|---|---|
| `dist/av-grid.js` | ES module, everything in one file |
| `dist/av-grid.umd.cjs` | The same for a plain `<script>`, global `AVGrid` |
| `dist/av-grid.module.js` | What `import "av-grid"` gives a bundler. It imports the [engine](#the-engine) by name, so it does not load in a page by itself |
| `dist/av-grid.css` | The stylesheet, if you would rather link it than let the grid inject it |

```html
<!-- UMD, no bundler -->
<script src="dist/av-grid.umd.cjs"></script>
<script>
    const grid = AVGrid.AVGrid.create("#host", { rows });
</script>
```

The stylesheet is injected into the document on first use and shared by every grid in it. Pass
`injectStyles: false` and link `av-grid.css` yourself if you would rather control it.

---

## The naming decision

**The vocabulary is `key` / `name`, and there are no aliases.**

```js
columns: [{ key: "score", name: "Score" }]     // ✅
columns: [{ field: "score", title: "Score" }]  // ❌ — not accepted, not aliased
```

`key` is what `row[column.key]` reads, what a filter names in `columnKey`, what `onEdit` reports and what
`deleteColumns()` takes: one word for one thing. `field` and `title` are ignored, and a column without a
`key` throws.

There is one flat options object and no required call order: anything you can pass to `create()` you can
pass to `setOptions()` later. See [Changing options later](#changing-options-later) for the three
options that are read only once.

---

## `AVGrid` statics

### `AVGrid.create(container, options)`

```js
const grid = AVGrid.create("#host", { rows });          // CSS selector
const grid = AVGrid.create(document.body, { rows });    // or an element
```

`container` is an element or a selector. `options.rows` is the only required option. Returns an
`AVGrid` instance. Throws [`AVGridError`](#errors-and-warnings) on input the grid cannot use.

> **Writing React?** Read [`react-api.md`](react-api.md) instead — the same grid as a
> component, with everything on this page available as props. This page stays framework-free.

### `AVGrid.createFilterBar(container, { grid, className?, name?, clearButton?, pinned? })`

Mount a filter bar somewhere other than directly above the grid. See
[The filter bar](#the-filter-bar).

### `AVGrid.version`

The library version string. Also exported as `version` from the package root, and reported by
`getState().version`.

### Instance properties

| Property | What it is |
|---|---|
| `grid.element` | The grid's root element. Style it, or read `data-*` off its cells in a test. |
| `grid.model` | The model hub — every sub-model hangs off it. Public so a host can reach past the façade. |
| `grid.render` | The virtualization engine instance, including `grid.render.stats`. |

---

## Options

Every option is optional except `rows`. Everything here can also be passed to
`grid.setOptions({ … })` at any time, with three exceptions: see
[Changing options later](#changing-options-later).

### Data

| Option | Type | Default | Notes |
|---|---|---|---|
| `rows` | `readonly R[]` | — | **Required.** The rows to display. |
| `columns` | `Column<R>[]` | inferred | See [Columns](#columns). |
| `getRowKey` | `(row: R) => string` | [inferred](#what-is-inferred) | A stable, unique row identity. Selection, focus and editing all address rows by it, so they survive sorting and filtering. |

```js
AVGrid.create(el, {
    rows,
    getRowKey: (row) => row.orderId,
});
```

### Row selection

| Option | Type | Default | Notes |
|---|---|---|---|
| `selectColumn` | `boolean` | `false` | The checkbox column, pinned left. It is the grid's own: it does not appear in `getColumns()` and does not survive into `setColumns()`. |
| `selected` | `readonly string[]` | `[]` | Initially selected rows, **by row key**. |
| `onSelectionChange` | `(keys: string[]) => void` | — | The checkbox selection changed. Call `getSelectedRows()` for the objects — that is O(rows) and so is not done for you. |
| `focus` | `CellFocus<R> \| null` | `null` | The focused cell and the range around it. Keys alone are enough; `selection` may be omitted for a single cell. The same value `onFocusChange` reports, and safe to hand straight back — see [Focus and range selection](#focus-and-range-selection). |
| `tabWraps` | `boolean` | `false` | Keep `Tab` inside the grid. By default `Tab` leaves it from the last cell and `Shift+Tab` from the first — see [Leaving the grid](#leaving-the-grid-with-tab). |

```js
AVGrid.create(el, {
    rows,
    selectColumn: true,
    selected: ["3", "7"],
    onSelectionChange: (keys) => console.log(keys.length, "selected"),
});
```

Row selection (checkboxes) and cell range selection are two different things a grid can have at
once — `getSelected()` for the first, `getSelection()` for the second.

### Editing

| Option | Type | Default | Notes |
|---|---|---|---|
| `editable` | `boolean` | `false` | Let the user edit cells in place. |
| `onEdit` | `(e: CellEditEvent<R>) => void \| boolean` | — | Fires once per committed cell, **before** the write. Return `false` to reject it. |
| `onInvalidEdit` | `(e: InvalidEditEvent<R>) => void` | — | What the user entered was not written; `e.reason` says why. It could not be coerced to the column's type (`"invalid"`), or its row or column was removed while the editor was open (`"rowRemoved"`, `"columnRemoved"`). Default is to do nothing — a library should not beep uninvited. |
| `onDataChange` | `(e: DataChangeEvent<R>) => void` | — | The data has changed. **After** the change, once per action. See [Saving what changed](#saving-what-changed--ondatachange). |

```js
AVGrid.create(el, {
    rows,
    editable: true,
    onEdit: (e) => save(e.rowKey, e.columnKey, e.value),
});
```

**The grid writes the value into the row object** (`row[column.key] = value`). It calls `onEdit`
first; return `false` to keep the write from happening and own the update yourself.

`rowKey` is the key the row has when `onEdit` runs. A paste over the key and other columns first reports
the key under the old one, and then the other cells of that row under the new one.

`onEdit` may replace the rows, for a host whose data is immutable:

```js
onEdit: (e) => {
    rows = rows.map((r) => (r === e.row ? { ...r, [e.columnKey]: e.value } : r));
    grid.setRows(rows);
    return false;                  // the write is mine
},
```

**A value goes into the cell it was meant for, whatever happens to the rows meanwhile.** An open
editor, a paste, `Delete` and a cut that waits for the clipboard remember their rows and columns by
key, not by position:

- **The editor follows its row and column** when `setRows()`, a sort or `setColumns()` moves them, and
  the user can go on typing. When a search, a filter or `hidden` takes the cell off the screen, the
  value is committed.
- **When the row or the column is removed**, the edit is cancelled. If something had been typed,
  `onInvalidEdit` gets it, with `reason: "rowRemoved"` or `"columnRemoved"`.
- **A paste, a cut or a `Delete` skips a row that `onEdit` removed**, and never writes into the row that
  took its place.

That needs a key that survives. Rows without an `id` of any kind are known by their object, so a
`setRows()` that rebuilds *all* of them ends an open edit with `"rowRemoved"`. Pass `getRowKey`.

**There is no undo.** The grid writes into your rows and keeps no history, so undo belongs to whoever
owns the data. `onEdit` has the previous value of every cell. No event says where a deleted row or column
was, so to undo that you need a copy of your rows and columns from before.

**Editing holds the row order still**, so that a value typed into a sorted or filtered column does not
pull the row away. The order is held from the moment an editor opens until the sort, the search or a
filter changes; an edit that changed nothing lets it go again. `setRows()` still shows the new data
meanwhile: rows that are gone go, rows that stay keep their place, and new rows that pass the filters
appear — at the end of a sorted grid, and where your array has them otherwise. A row set that has none
of the displayed rows is another data set, and is sorted and filtered as usual.

How an editor opens:

| Gesture | What happens |
|---|---|
| Click a cell that already has the focus | Opens, **caret where the click landed**, nothing selected. A cold cell therefore takes two clicks and a focused one takes a single click. |
| Double-click | Opens the same way. |
| `Enter` / `F2` / `grid.startEdit()` | Opens with the **whole value selected**, so the next keystroke replaces it. |
| Type a printable character | Opens with that character as the value, caret after it. |
| Any of these keys on a focused cell that is scrolled out of view | Scrolls the cell into view and opens. So does `startEdit()`. |
| `Escape` | Cancels. |
| `Enter`, `Tab`, `ArrowUp`, `ArrowDown`, blur | Commits. `Tab` and the vertical arrows then move the focus; the horizontal arrows stay in the text, moving the caret. |

Boolean columns have no text editor: `Space`, `Enter` or a double-click toggles them across the
whole selection, and an editable boolean cell carries a checkbox that toggles on the first click
(only the box toggles — the cell around it just selects). `Delete` clears every editable cell in
the selection. A column with [`options`](#options-1) opens the **options editor** — a text box in
the cell over the library's own themed, filtered list, rather than a native `<select>` — and one
with [`editor`](#editor--a-custom-cell-editor) opens whatever you build. Per-column opt-outs:
`readonly: true`, and any `isStatusColumn`.

`EditOrigin` — the value on `CellEdit.openedBy`, and the only thing that decides where the caret
starts:

```ts
type EditOrigin = "key" | "pointer" | "typing";
```

### Adding and deleting rows and columns

| Option | Type | Default | Notes |
|---|---|---|---|
| `canAddRows` | `boolean` | `false` | An **+ add row** button under the last row, `Ctrl+Insert`, `ArrowDown` or `Tab` off the end, and a paste taller than the grid. |
| `canDeleteRows` | `boolean` | `false` | `Ctrl+Delete`. |
| `canAddColumns` | `boolean` | `false` | `Ctrl+Shift+Insert`, `Ctrl+→` off the last column, and a `+` in the header. |
| `canDeleteColumns` | `boolean` | `false` | `Ctrl+Shift+Delete`. |
| `newRow` | `(index: number) => R` | `{}` plus a row-key placeholder that no row has | What a blank row contains. |
| `newColumn` | `(index: number) => Column<R>` | `{ key: "column<n>", name: "Column <n>" }` | What a blank column looks like. The index starts at the number of columns and is different on every call, also within one batch: a paste that needs three more columns asks three times before it adds any. A key that is taken is asked for again with the next index; a host that keeps returning the same key gets an error. |
| `addRowLabel` | `string` | `` `add ${rowNoun}` `` | Text on the add-row button. Overrides `rowNoun` for the button. |
| `rowNoun` | `string` | `"row"` | What this grid calls one of its rows, **singular** — the grid pluralises it. Feeds the three row items in the context menu and the add-row button. Columns are unaffected. |
| `onAddRows` | `(e: AddRowsEvent<R>) => void \| boolean` | — | Before the insert. Return `false` to cancel; mutate `e.rows` to fill them in. |
| `onDeleteRows` | `(e: DeleteRowsEvent<R>) => void \| boolean` | — | Return `false` to cancel — this is where a confirm goes. |
| `onAddColumns` | `(e: AddColumnsEvent<R>) => void \| boolean` | — | Before the insert. Return `false` to cancel. |
| `onDeleteColumns` | `(e: DeleteColumnsEvent<R>) => void \| boolean` | — | Before the delete. Return `false` to cancel. |

```js
AVGrid.create(el, {
    rows,
    editable: true,
    canAddRows: true,
    canDeleteRows: true,
    newRow: () => ({ id: crypto.randomUUID(), name: "", score: 0 }),
    onAddRows: (e) => save(e.rows),
    onDeleteRows: (e) => confirm(`Delete ${e.rows.length} rows?`),
});
```

**The four `can*` options govern the user's affordances only.** `grid.addRows()` and the rest
always work — an API call is the host's own decision, and needing to set an option before your own
code may call a method is a trap, not a safeguard.

The row that `ArrowDown` or `Tab` adds off the bottom is taken back if the focus leaves it without
anyone typing in it, so holding the key to read the end of a grid does not leave a blank row behind. A
value you wrote yourself, after returning `false` from `onEdit`, counts as typing. Both callbacks have
**`provisional: true`** for such a row. A host that saves on every change can wait for the `onEdit` that
follows when something is entered:

```js
onAddRows: (e) => { if (!e.provisional) save(); },
onDeleteRows: (e) => { if (!e.provisional) save(); },
onEdit: () => save(),
```

`onDataChange` does not have the distinction to make: it reports such a row with the first value in it.

### Saving what changed — `onDataChange`

`onEdit`, `onAddRows` and the others come before a change, once per cell or list, and can refuse it.
`onDataChange` comes **after** it and **once per action**: one paste of a thousand cells that also added
rows is one event, sent when the values are in the rows, the rows are in `getRows()` and the selection
is where it ends up. It is the place to save.

```js
const grid = AVGrid.create(el, {
    rows,
    editable: true,
    canAddRows: true,
    onDataChange: () => save(grid.getRows()),
});
```

```ts
interface DataChangeEvent<R> {
    reason: "edit" | "paste" | "cut" | "clear" | "addRows" | "deleteRows" | "addColumns" | "deleteColumns";
    source: "user" | "api";
    edits: CellEditEvent<R>[];      // `value` is what the cell holds now
    addedRows: R[];
    deletedRows: R[];
    addedColumns: Column<R>[];
    deletedColumns: Column<R>[];
}
```

The lists are always arrays, empty when nothing of the kind happened. `"clear"` is the Delete key, and a
toggled checkbox is an `"edit"`.

| Question | Answer |
|---|---|
| Your own calls | Fire it too, with `source: "api"`: `setCellValue()`, `addRows()`, `pasteText()` and the rest. A call made inside a callback has an event of its own. |
| `commitEdit()` | `source: "user"`. The text in an editor is the user's, whoever closes the editor. |
| What you hand over | Is not reported back: `setRows()`, `setColumns()`, `setOptions()`, `applyColumnState()`. |
| A refused change | Is not there. When some cells of a paste were refused, `edits` has the others, and with nothing left there is no event. |
| `onEdit` returned `false` because you write yourself | A value that is in the row when `onEdit` returns is reported, as you wrote it. One that you write later is not. |
| `onAddRows` / `onDeleteRows` returned `false` because you do it yourself | Not reported: the grid did nothing. |
| Your callbacks changed more meanwhile | The lists say what the data holds when the event is sent: `row`, `value` and `addedRows` are of the row objects the grid has now, and a value you wrote over a pasted one is the `value`. A cell that has its first value again is not in `edits`, and a row or column you put back is not in the other lists. |
| `addedRows` | In the order of the grid. |
| The blank row of `ArrowDown` and `Tab` | Not reported while it is blank. The first value in it is one event with the edit *and* the row in `addedRows`. |
| `rowKey`, `rowIndex`, `colIndex` of an edit | From just before that cell was written, as in `onEdit`. When a paste writes the key too, the edits after it have the new key: go through the list in its order. |
| A callback threw | What was written before it is reported. |
| A repaint, a sort, a filter, a selection | Never. |

It costs nothing when it is not there. With it, a paste over 300,000 cells takes about 40 ms longer,
which is the list of them.

### Clipboard

| Option | Type | Default | Notes |
|---|---|---|---|
| `disableClipboard` | `boolean` | `false` | Turn off the grid's clipboard handling. It is **on by default** — no option is needed to get it. |

`Ctrl+C` copies the selected range as tab-separated text (which Excel, Sheets and Numbers paste as
cells); `Ctrl+Shift+C` adds a header row; `Ctrl+V` pastes into the selection; `Ctrl+X` copies then
clears, on an `editable` grid. A paste writes through the same path as typing, so `validate`,
`readonly` and `onEdit` all still apply. Between grids, a copy and a paste keep the values themselves:
see [What a copy carries](#what-a-copy-carries).

### Layout

| Option | Type | Default | Notes |
|---|---|---|---|
| `rowHeight` | `number` | `24` | Uniform over the data rows and the footer rows. Variable data-row heights are not supported. The header follows it unless `headerHeight` is set. |
| `initialScroll` | `{ top: number; left: number }` | — | Initial viewport offset, queued until the first measured paint writes the scrollable extent. Create-time only; the latest queued scroll request wins. |
| `headerHeight` | `number` | `rowHeight` | The header's own height — one header *band*, so with [`group`](#group--two-level-headers) shown the header is `headerHeight * 2`. Set it when tall rows (multi-line cell content) should not drag a one-line header up with them. The default is live: a grid that never sets it follows every later `rowHeight`. Footer rows keep `rowHeight`. |
| `fitToWidth` | `boolean` | `false` | Keep the grid as wide as its host: no slack after the last column, and no sideways scrolling while the columns fit. Percentage [`width`](#width)s divide the space that is left, as they do without it. **Fixed widths are not stretched**: give one column a percentage, usually `"100%"`, to fill the width. Columns that do not fit scroll. |
| `cellBorders` | `boolean` | `true` | `false` gives a borderless list look. |
| `growToHeight` | `string` | — | CSS height cap: the grid grows to its content up to this, instead of filling its parent. A horizontal scrollbar is part of the height, and within the cap. |
| `growToWidth` | `string` | — | The same, horizontally. |
| `overscanRow` | `number` | `4` | Extra rows rendered outside the viewport. |
| `overscanColumn` | `number` | `1` | Extra columns. |
| `whiteSpaceY` | `number` | `20` | Height of the slack below the last row, so the final row can scroll clear of the edge. `0` removes it; raise it to make room for an `extraElement`. With [`footerRows`](#rows-pinned-to-the-bottom--footerrows) the default becomes `0` — the band is what the last row clears — but an explicit value is still honored, as room between the last data row and the band. There is no `whiteSpaceX`: the horizontal slack goes with `fitToWidth` and with a percentage column. |

### Presentation

| Option | Type | Default | Notes |
|---|---|---|---|
| `className` | `string` | — | Extra class on the root, for host styling. |
| `name` | `string` | — | Debug label, emitted as `data-name` on the root and reported by `getState().name`. Never used for styling. |
| `injectStyles` | `boolean` | `true` | Inject the stylesheet on first use. `false` if you link `av-grid.css` yourself. |
| `extraElement` | `HTMLElement \| null` | — | One host element placed after the last row, scrolling with the content. See [An element after the last row](#an-element-after-the-last-row). |
| `footerRows` | `readonly R[]` | — | Rows pinned to the bottom — a grand total, a subtotal band. See [Rows pinned to the bottom](#rows-pinned-to-the-bottom--footerrows). |
| `treeColumn` | `TreeColumnOptions<R>` | — | A tree gutter — indent guides and a chevron or stub — in front of one column's ordinary content, over rows the host has already flattened. See [Tree column](#tree-column--treecolumn). |
| `footerRowClass` | `(row: RowContext<R>) => ClassValue` | — | Extra class names for footer-row cells, alongside `avg-footer-cell`. `rowIndex` is the index into `footerRows`. |
| `onCellClass` | `(cell: CellContext<R>) => ClassValue` | — | Extra class names for a cell, on top of the built-in state classes. The grid-wide arm of `Column.cellClass`. Data cells only — never a footer cell. |
| `rowClass` | `(row: RowContext<R>) => ClassValue` | — | Extra class names for every cell of a row — how a whole row is highlighted. Data rows only; footer rows have `footerRowClass`. |

```js
AVGrid.create(el, {
    rows,
    onCellClass: (cell) => (cell.value === null ? "missing" : undefined),
    rowClass: (r) => (r.row.overdue ? "overdue" : undefined),
});
```

### The four class hooks

Four hooks add class names to data and header cells, narrowest to widest (`footerRowClass` and
`columnGroupClass` do the same for theirs). All are additive — they never replace the
built-in state classes — and all accept the same `ClassValue`: a string, an array (falsy entries
dropped, so `[a && "x", b && "y"]` works), or nothing.

| Hook | Where | Receives |
|---|---|---|
| `Column.cellClass` | one column's data cells | `CellContext<R>`, or a constant `string` |
| `Column.headerClass` | one column's header cell | `HeaderContext<R>`, or a constant `string` |
| `onCellClass` | every data cell | `CellContext<R>` |
| `rowClass` | every cell of a row | `RowContext<R>` — `{ row, rowIndex, rowKey }` |

```js
columns: [
    { key: "status", cellClass: (c) => `status-${c.value}` },
    { key: "score",  cellClass: (c) => (c.value < 50 ? "low" : undefined) },
    { key: "note",   cellClass: "wrap", headerClass: "wrap" },
]
```

**⚠ Write `.avg-data-cell` into your selector.** The library's rule is
`.avg-grid .avg-data-cell`, two classes, so a bare `.low` loses to it. Its stylesheet comes first in the
document, so two classes of yours are enough:

```css
.avg-data-cell.low      { color: #c00; }
.avg-data-cell.overdue  { background: #fff4f4; }
.avg-header-cell.wrap   { white-space: normal; }
```

**There is no row element.** Rows are not wrapped — that is what keeps a one-row scroll to twelve
node touches — so `rowClass` puts its class on each of the row's cells, and a background rule on
the cell class colours the row.

**Cost.** A hook that is not supplied costs nothing: the `CellContext` is built only when
`render`, `onCellClass` or a *functional* `cellClass` needs one, and a constant-string `cellClass`
needs none. With all four live, a full repaint of every visible cell costs about 1.3× what a bare
grid's does — +0.012 ms — and still mutates **0** DOM nodes. `rowClass` runs once per *cell*, not
once per row, so keep it a property read rather than a search.

### Sorting and filtering

| Option | Type | Default | Notes |
|---|---|---|---|
| `sort` | `SortState \| null` | — | The sort. Clicking a header cycles ascending → descending → none. **Arity follows `multiSort`**: a single object by default, an array with `multiSort: true`. A column sorts by `row[key]` unless it has a `sortValue` or a `rowCompare` — see [Sorting by something other than the value](#sorting-by-something-other-than-the-value). |
| `multiSort` | `boolean` | `false` | Sort by several columns at once — see [Multi-column sort](#multi-column-sort--multisort). |
| `searchString` | `string` | — | Free-text filter. Every whitespace-separated word must appear in some column's *displayed* value — so a computed column with `formatValue` is searchable too. |
| `highlightSearch` | `boolean \| "text" \| "background" \| "both"` | `true` | Mark the matched words inside the cells. See [Search highlighting](#search-highlighting). |
| `highlightString` | `string` | — | Extra words to mark, **filtering nothing**. For words that came from outside this grid. See [Search highlighting](#search-highlighting). |
| `filters` | `Filter[]` | `[]` | Applied column filters. See [Filtering](#filtering). |
| `persistFilters` | `PersistFiltersOptions` | — | Remember the filters across reloads. Passing this **is** the consent to write. |
| `onGetOptions` | `GetFilterOptions<R>` | — | Supply the options a filter popover offers, instead of the column's distinct values. May return a promise. |
| `externalFilter` | `boolean` | `false` | The host owns filtering: the whole filter UI keeps working, but the grid never tests a row against `filters`. For rows that arrive already filtered, usually by a server. See [Host-owned filtering and sorting](#host-owned-filtering-and-sorting). |
| `externalSort` | `boolean` | `false` | The host owns sorting: header clicks, arrows and `onSortChange` keep working, but the grid never reorders the rows. Independent of `externalFilter`. See [Host-owned filtering and sorting](#host-owned-filtering-and-sorting). |
| `disableSorting` | `boolean` | `false` | A header click does not sort. `sort` and `setSort()` still do. |
| `disableFiltering` | `boolean` | `false` | Take the funnel off every header. One column opts out with `filterType: null`. |
| `disableColumnReorder` | `boolean` | `false` | Take header drag-reorder off every column. The gesture only: sort, filter, resize and `hidden` keep working, `onColumnsReorder` never fires, `setColumns()` still reorders. For a grid whose column order *is* the data's order — a pivot with one column per period. Flips live. |
| `filterBar` | `boolean` | `false` | A bar of removable filter chips directly above the grid. See [The filter bar](#the-filter-bar). |

### Multi-column sort — `multiSort`

```js
AVGrid.create(el, {
    rows,
    multiSort: true,
    sort: [{ key: "region", direction: "asc" }, { key: "spend", direction: "desc" }],
    onSortChange: (sort) => console.log(sort),   // always an array here — [] when unsorted
});
```

**Arity follows the option.** With `multiSort: false` (the default) `sort`, `getSort()` and
`onSortChange` hold one `SortColumn | undefined`. With
`multiSort: true` they hold a `readonly SortColumn[]` — `[]` when unsorted, first element sorts
first. Passing an array without `multiSort` throws; a single object with it is accepted.

**The gesture.** A plain header click resets the sort to the clicked column (cycling
ascending → descending → none when it is already the only sorted column, as always).
**Ctrl+click — or Cmd+click on macOS, where Ctrl+click is the context-menu gesture — appends**:
the first Ctrl+click adds the column ascending, the second flips it to descending, the third
removes it from the list, and the other sorted columns stay put throughout. When two or more
columns sort, each sorted header shows its position number beside the arrow (`.avg-sort-pos`);
with one, the header is pixel-identical to the single-sort look. `aria-sort` stays on the
primary column only, per the ARIA recommendation.

```ts
interface SortColumn { key: string; direction: "asc" | "desc" }
type SortState = SortColumn | readonly SortColumn[];
```

`Column.sortValue` keeps its once-per-row contract in a multi-sort (the levels decorate into one
tuple per row), and a level with a `rowCompare` compares rows pairwise as always. Ties at every
level keep source order — the composite sort is stable.

### Tree column — `treeColumn`

One column gets a **tree gutter**: `depth` indent guides, then a chevron (a row with children) or an
equally wide stub (a leaf, so labels align under folders). Everything after the gutter is the
column's **ordinary content** — the default text with search marking, `formatValue`, or `render`
returning a string or an element — so the icon, the label and any action buttons are yours, through
the hooks every column already has.

```js
const expanded = new Set(["north"]);
const grid = AVGrid.create(el, {
    rows: flatten(),                       // the host's rows: already flat, already in display order
    columns: [
        { key: "label", name: "Dimension", pinned: "left", render: (c) => c.highlight(c.row.label) },
        { key: "q1" }, { key: "q2" },
    ],
    treeColumn: {
        key: "label",
        depth: (r) => r.depth,             // 0 for a root row
        hasChildren: (r) => r.children.length > 0,
        expanded: (r) => expanded.has(r.id),
        path: (r) => r.path,               // what a tree cell copies: "North › Aetna", never indentation
    },
    // Optional. Leave it out and the tree is a static, indented view.
    onTreeToggle: (row, open) => {
        if (open) expanded.add(row.id); else expanded.delete(row.id);
        grid.setRows(flatten());
    },
    disableSorting: true,                  // see below
});
```

**The host owns the rows.** `flatten()` above is the host's: walk the source tree, emit a row for
every node whose ancestors are all expanded. The grid never decides which rows exist; it reads three
values off each row and draws the gutter. That is the same line `externalFilter` / `externalSort`
draw — a tree *engine* (hierarchical input, an owned expanded map, sort within siblings, filters
that keep a matched leaf's ancestors) is deliberately not in the library.

| Field | Type | Notes |
|---|---|---|
| `key` | `string` | Which column. Must name a column in `columns` (a hidden one is legal and draws nothing); not the select column. |
| `depth` | `(row) => number` | One indent guide per level; `0` for a root. |
| `hasChildren` | `(row) => boolean` | `true`: a chevron. `false`: a stub of the same width, so leaves align with folders. |
| `expanded` | `(row) => boolean` | Which way the chevron points. Read on every paint — the host's state, never the grid's. |
| `indentSize` | `number` | Pixels per level. Default `16`, or the token `--avg-tree-indent`. |
| `chevrons` | `boolean \| (row) => boolean` | Whether the chevron **slot** exists. `false`: guides only, and labels move left by the slot's width. A function decides per row — a first level that is always expanded wants no chevron and no slot on its rows: `(r) => r.depth > 0`. A row without a slot has no gesture either. Default `true`. |
| `busy` | `(row) => boolean` | This row's children are **on their way**: the chevron is replaced by a spinner in the same slot and the gesture is off. Only asked where there is a slot and `hasChildren` is true. Absent by default, and an absent predicate is never called. See below. |
| `spinner` | `(row) => string \| Element \| null \| undefined` | What to draw while `busy` holds. Default: the built-in spinner. `null` / `undefined` keeps it. Called when a slot **enters** the busy state, not per paint — and the element arm must return a *fresh* element each call, because cells are pooled and appending a node moves it. |
| `path` | `(row) => string` | The copy value. Default: the cell's displayed text. A `copyValue` on the column wins over it, as everywhere. |

**The gesture follows `onTreeToggle`.** With it, a chevron press calls `onTreeToggle(row,
!expanded(row))` — on `pointerdown`, moving no focus and starting no drag, and it is not a cell
click. On the focused tree cell, `→` expands a collapsed folder and `←` collapses an expanded one;
in every other case — a leaf, the other direction — the arrow moves the focus as on any cell, so
the keys never go dead on a tree. Without `onTreeToggle` the chevrons still show open / closed (and
`aria-expanded` still reports it), they are just inert, and both arrows navigate. After calling
`onTreeToggle` the grid repaints that row itself, so a toggle the host answers with no row change
(collapsing a folder whose children are all filtered out) still turns the chevron.

**Children that load on expand — `busy`.** A tree whose deepest level is fetched when its
chevron is pressed has a state the other fields cannot say: *this row has children, they are on
their way, and the slot belongs to the wait.* `busy` says it. The chevron is **replaced** by a
spinner rather than joined by one, because a spinner beside a live chevron leaves the toggle armed
during the fetch and a reader whose rows have not moved clicks again, and again. While it holds:
the slot keeps its box (so nothing shifts), the press calls no `onTreeToggle`, `→` / `←` navigate
instead of toggling, and the cell carries `aria-busy="true"`. `aria-expanded` keeps saying what the
node is — loading is not expanding. The row stays focusable, selectable, editable and copyable: it
is waiting, not disabled.

**Nothing polls the row.** The grid repaints when it is told to, so a `busy` that starts returning
`true` is seen when something repaints that row. Setting it *inside* `onTreeToggle` needs nothing
extra — the grid repaints that row right after the callback returns. A fetch that starts later, or
ends, is shown by the `setRows` the host was going to call anyway, or by `refresh()`:

```js
treeColumn: {
    key: "name",
    depth: (r) => r.depth,
    hasChildren: (r) => r.hasChildren,
    expanded: (r) => expanded.has(r.id),
    busy: (r) => loading.has(r.id),
},
onTreeToggle: async (row, open) => {
    if (!open) { expanded.delete(row.id); grid.setRows(flatten()); return; }
    loading.add(row.id);                 // the repaint after this callback shows the spinner
    try {
        await load(row.id);
        expanded.add(row.id);
    } finally {
        loading.delete(row.id);
        grid.setRows(flatten());         // spinner out, chevron back, children in
    }
},
```

The built-in spinner is ten spokes ticking once per spoke, tinted from `--avg-tree-spinner` and
falling back to `--avg-tree-chevron`; under `prefers-reduced-motion: reduce` it stops turning and
stays legible. `spinner` replaces it — return markup or an element, sized to a 16×16 flex box.

**Your content, your affordances.** A `render` on the tree column may put a `<button>` in the
content zone; it keeps today's rules for every `render` column — a real button holds focus, and
the click reaches `onCellClick` with the event for you to resolve from `e.target`. Only the chevron
slot is the grid's. Search marking reaches your markup through `c.highlight()` as usual, and
`formatValue` is what the search box and the `"text"` filter read — there is deliberately no
separate tree `label`.

**Sorting and filtering are not tree-aware.** A header sort over a flat tree list would interleave
levels, so a tree host passes `disableSorting` or sorts within siblings itself; a local filter that
drops a parent but keeps a child leaves the child orphaned, so tree hosts pair with `externalFilter`
and filter in their engine. Editing works: an editor on a tree cell mounts over the content zone,
the gutter stays visible.

**Markup and hooks.** The cell carries `avg-tree-cell`; inside, in order: `depth` ×
`div.avg-tree-indent[data-part="tree-indent"]` (the first with `data-first`), then — unless the row
has no slot — `span[data-part="tree-chevron"]` classed `avg-tree-chevron` (with `data-expanded`
when open and `data-inert` when there is no gesture) or `avg-tree-stub`, then `div.avg-tree-content`
holding what the column would have rendered on its own. A busy row's slot is `avg-tree-busy` instead — the
same `data-part`, the same box, `data-inert`, no `data-expanded`. `aria-expanded` sits on the
gridcell of a row with children, and `aria-busy="true"` joins it while `busy` holds. Tokens:
`--avg-tree-indent` (the default guide width), `--avg-tree-guide` (the guide line, default the grid
line), `--avg-tree-chevron` (the chevron colour, default muted text), `--avg-tree-spinner` (the
spinner, default the chevron's colour).
The gutter of an unchanged row is never rewritten: a pooled cell grows or shrinks its guides in
place.

Under `av-grid/react`, `treeColumn` is a lane-3 prop (a new object repaints, which a toggle needs
anyway) and `onTreeToggle` is **presence-sensitive**, so it goes through lane 3 too — give it a
stable identity. See [react-api.md](react-api.md#which-props-are-callbacks).

### Context menu

| Option | Type | Notes |
|---|---|---|
| `getContextMenuItems` | `(e: GridContextMenuEvent<R>) => MenuItem[]` | Extra items **above** the built-in ones. Called every time the menu opens. |
| `onGridContextMenu` | `(e: GridContextMenuEvent<R>, items: MenuItem[]) => void` | Draw the menu yourself. Suppresses the grid's menu **and** the browser's. |
| `disableContextMenu` | `boolean` | Leave right-click alone: the browser's own menu appears. |
| `menuIcons` | `Record<string, Node \| string \| undefined>` | Your icons for the built-in items, by [item id](#the-built-in-item-ids). |

See [The context menu](#the-context-menu).

### Cell events

| Option | Type |
|---|---|
| `onCellClick` | `(cell: CellContext<R>, e: MouseEvent) => void` |
| `onCellDoubleClick` | `(cell: CellContext<R>, e: MouseEvent) => void` |
| `onCellContextMenu` | `(cell: CellContext<R>, e: MouseEvent) => void` |

### Change callbacks

| Option | Type | Fires when |
|---|---|---|
| `onSortChange` | `(sort: SortState \| undefined) => void` | The sort changed, by a header click or `setSort()`. One `SortColumn` or `undefined`; with `multiSort`, always an array. |
| `onFiltersChange` | `(filters: Filter[]) => void` | The filters changed — from the API, a funnel or a chip alike. Receives the normalized list, safe to hand straight back to `setFilters()`. |
| `filterLabel` | `(filter, column, defaultText) => string \| undefined` | A filter-bar chip is drawn. Return your word for it, or `undefined` to keep the built-in text. See [The filter bar](#the-filter-bar). |
| `onColumnResize` | `(columnKey: string, width: number) => void` | A column is being resized: once per step of the drag. |
| `onColumnResizeEnd` | `(columnKey: string, width: number) => void` | The drag is over: once, with the width the column has now. Not for a press on the grip that moved nothing, nor for a width you set. This is where to save it. |
| `onColumnsReorder` | `(sourceKey: string, targetKey: string) => void` | Columns were dragged into a new order. |
| `onColumnsChange` | `(columns: Column<R>[], source: "user" \| "api") => void` | Any change to the column set, whatever caused it. `source` is `"user"` for a resize, a reorder, or a column added or deleted in the grid, and `"api"` for your own `setColumns()`, `setOptions()`, `applyColumnState()`, `addColumns()` and `deleteColumns()`. Setting columns equal to the current ones is not a change, so echoing the value back cannot loop. |
| `onDataChange` | `(e: DataChangeEvent<R>) => void` | Values, rows or columns were changed. See [Saving what changed](#saving-what-changed--ondatachange). |
| `onVisibleRowsChange` | `(rows: readonly R[]) => void` | The displayed row set changed — a sort, a filter, or `setRows()`, also while an edit holds the order. Not for a column that was resized or moved. |
| `onScrollChange` | `(scroll: { scrollTop: number; scrollLeft: number }) => void` | Called after each scroll event the visible grid acts on. No call while the grid is hidden. |
| `onFocusChange` | `(focus: CellFocus<R> \| undefined) => void` | The focused cell or the range around it changed. Once per cell during a drag, not once per pointer move. |
| `onTreeToggle` | `(row: R, expanded: boolean) => void` | A tree row's chevron was pressed, or `→` / `←` on its focused tree cell. **Its presence turns the gesture on**; without it the tree is static. See [Tree column](#tree-column--treecolumn). |

`onFocusChange` is named for *cell* focus deliberately: `onSelectionChange` is reserved for row
selection, which is a different thing.

---

## Columns

```ts
interface Column<R = any> {
    key: keyof R | string;          // property name on the row, and the column's identity
    name?: string;                  // header label; defaults to `key`
    width?: number | `${number}%`;
    hidden?: boolean;

    cellClass?: string | ((cell: CellContext<R>) => ClassValue);      // extra classes, this column
    headerClass?: string | ((header: HeaderContext<R>) => ClassValue);

    render?: CellRenderer<R>;       // custom cell content
    headerRender?: HeaderRenderer<R>;
    editor?: CellEditorFactory<R>;  // the control this column is edited with

    formatValue?: (column: Column<R>, row: R) => string;  // plain-text projection: screen/search/filter/copy
    copyValue?: (cell: CellContext<R>) => any;            // what this column copies, overriding all of the above

    dataType?: "string" | "number" | "boolean";
    displayFormat?: DisplayFormat;
    hideZero?: boolean;             // show a 0 as an empty cell; display only — default false
    align?: "left" | "center" | "right";  // default: numbers right, booleans center, the rest left

    resizable?: boolean;            // default true
    readonly?: boolean;             // default false: editable when the grid is
    pinned?: "left" | "right";      // sticky data column; "left" leads, "right" trails
    isStatusColumn?: boolean;       // non-data chrome pinned left (checkbox, row number)
    group?: string;                 // the label drawn over this column — the two-row header

    sortValue?: (row: R) => any;                 // the value this column sorts by, read once per row
    rowCompare?: (left: R, right: R) => number;  // ...or the comparison itself; wins over sortValue
    filterType?: "options" | "text" | null;  // default "options"; "text" is contains/equals/
                                    // starts with; null takes the funnel off
    textFilterOps?: TextFilterOp[]; // the "text" popover's chips; add "blank" / "notBlank"
    filter?: FilterDefinition<R>;   // a filter type of your own, in place of the checklist
    filterValues?: (row: R) => readonly unknown[]; // the checklist's values, for a cell that holds several

    validate?: (column: Column<R>, row: R, value: any) => any;
    options?: any[] | (() => any[] | Promise<any[]>);
    freeText?: boolean;             // with options: accept text outside them — default false
}
```

```js
columns: [
    { key: "name", name: "Full name", width: 220 },
    { key: "score", name: "Score", dataType: "number", align: "right", width: 80 },
    { key: "active", name: "Active", dataType: "boolean", width: 70 },
    { key: "created", name: "Created", displayFormat: "date" },
    { key: "status", name: "Status", options: ["open", "pending", "closed"] },
    { key: "city", name: "City", options: knownCities, freeText: true },
    { key: "actions", name: "", render: () => `<button>Send</button>`, filterType: null },
]
```

### Customization, at a glance

Plain functions on a column or on the options, no registration. A hook you do not supply costs
nothing: the context object it would receive is not even allocated.

| I want to… | Hook | Where |
|---|---|---|
| colour one column's cells | `Column.cellClass` | [the four class hooks](#the-four-class-hooks) |
| colour one column's header | `Column.headerClass` | [the four class hooks](#the-four-class-hooks) |
| colour a whole row | `rowClass` (an option) | [the four class hooks](#the-four-class-hooks) |
| draw the cell differently | `Column.render` | [`render`](#render--custom-cell-content) |
| edit it with my own control | `Column.editor` | [`editor`](#editor--a-custom-cell-editor) |
| filter it my way | `Column.filter` | [`column.filter`](#columnfilter--a-filter-type-of-your-own) |
| offer several values of one cell in the checklist | `Column.filterValues` | [`onGetOptions`](#ongetoptions--supply-the-options-yourself) |
| sort it my way | `Column.sortValue` / `rowCompare` | [sorting by something else](#sorting-by-something-other-than-the-value) |
| copy something other than what it shows | `Column.copyValue` | [`copyValue`](#copyvalue--what-a-cell-copies) |

[`examples/10-customization.html`](https://github.com/andriy-viyatyk/av-grid/blob/main/examples/10-customization.html)
has them in one runnable file.

### `render` — custom cell content

```js
{ key: "score", render: (cell) => `<b>${cell.value}</b>` }
```

Return an **HTML string** (the common case), a **DOM element** (when you need to attach a
listener, or when you already hold the node), or `null` / `undefined` for an empty cell. The string
form inserts markup as-is — boards are sandboxed, but the caller still owns escaping untrusted
values.

The element arm is typed **`Element`**, not `HTMLElement`, so an `<svg>` built with
`document.createElementNS` is a legal return — an icon column is the most common reason to return an
element at all, and in TypeScript's DOM types `SVGElement` is a *sibling* of `HTMLElement`, not a
subtype. `Column.headerRender` takes the same three arms, for the same reason. `Column.editor` is
deliberately narrower (`HTMLElement | CellEditor`): the grid focuses an editor and reads its value.

A repaint **keeps the node the cell already holds** when the hook returns that very node, or a
node equal to it (`isEqualNode`: same tag, attributes and children) for the same row object in the
same column. Hover and selection repaint the whole row, so without this the element under the
pointer would be replaced between press and release, and the browser would drop the click. Handing
back the **same node** across paints is still how an icon column should work: a renderer that
caches per row keeps one node alive instead of building one per paint. New markup, a replaced row
object (`setRows`), or a cell recycled from another position always re-renders.

The consequence for listeners: a node built on a repaint that was *kept out* never reaches the DOM,
so a listener attached to it never runs; the kept node's listener does, and it closes over the same
row. A listener that reads state *outside* the row which changed without changing the markup sees
the old closure. Handle clicks with `onCellClick` (it receives the current context), or make that
state visible in the markup.

`CellContext` is small and flat on purpose:

```ts
interface CellContext<R = any> {
    value: any;        // row[column.key], before formatting
    row: R;
    column: Column<R>;
    rowIndex: number;  // index into the *displayed* rows
    colIndex: number;
    rowKey: string;
    highlight: (text: unknown) => string;   // escape, and mark the search words
}
```

**`highlight` is how a `render` column joins in the search highlighting.** A default cell marks
the matched words itself, but this column's markup is yours — the grid will not reach inside it —
so a computed column looks unmarked beside the plain one it was computed from. One call fixes it:

```js
{ key: "full", name: "Full Name",
  render: (c) => c.highlight(`${c.row.firstName} ${c.row.lastName}`) }
```

Use it unconditionally. With no search, or with `highlightSearch: false`, it is the escaped text
— so a column does not half-opt-out of a feature the grid was told to turn off. And because **it
escapes**, it is the right way to put any untrusted value into a `render` string, search or no
search. Mark the text, then wrap it: `` `<b>${c.highlight(name)}</b>` `` works; the other way
round, `c.highlight("<b>" + name)`, escapes the tag and shows it. For text the grid never sees —
a summary line, a panel beside it — the same thing is exported as
[`highlightText(text, searchString)`](#helpers).

A cell with `render` is still **sorted, searched and filtered by its raw value** — `render` output
is never parsed for those. `formatValue` is the plain-text projection search and filtering use, and
a computed column (no row property at all) needs it to take part in them; sorting is the one that
`formatValue` does *not* reach — give the column a `rowCompare` instead. Copy has its own hook,
`copyValue`, and its own order. All of it in one table below.

### `copyValue` — what a cell copies

For the cell whose screen form is not what belongs in a spreadsheet: a bar, a badge, an icon, a
colour swatch.

```js
{
    key: "status",
    render: (c) => `<span class="dot ${c.value}"></span>${c.value}`,
    copyValue: (c) => c.value,
}
```

It receives the same `CellContext` as `render` and is used by **every** copy path — ctrl+C,
ctrl+X, every [copy mode](#clipboard-1) and `getSelectionText()` — so they cannot disagree. The return
value is not stringified on the way out, so `copyAsJson` keeps a number a number.

Copy only. There is no `pasteValue`: `validate` already coerces an incoming value on typing,
pasting and range-delete alike, and a paste-only hook would be a second place to do one job. It
changes the *text*: pasted back into its own column, the cell brings the value the row holds (see
[What a copy carries](#what-a-copy-carries)).

### Which hook feeds what

Six consumers read a cell, and they do not all read it the same way. Left to right is the order
each one tries; the first hook present wins.

| Consumer | Order |
|---|---|
| **What the cell shows** | `render` → the checkbox/tick (`dataType: "boolean"`) → `formatValue` → `displayFormat` → `row[key]`, a `0` shown empty under `hideZero` |
| **Sorting** | `rowCompare` → `sortValue` → `row[key]`; whichever value is reached is compared by its runtime type (number, string via `localeCompare`, `Date` by instant, boolean). A column of several types sorts by type first: missing, number, `NaN`, date, text, boolean |
| **The search box** | `formatValue` → `displayFormat` → `row[key]` |
| **A filter's row test** | `filter.match(value, row, column)` when the column has a custom `filter`, which reads whatever it likes; a `"text"` filter matches the search box's projection — `formatValue` → `displayFormat` → `row[key]`, as the text on screen, case-insensitive; otherwise (`"options"`) `filterValues` → `formatValue` → `row[key]`, compared by value: a `Date` by its instant, an object by its content |
| **A filter's option list** | values from `filterValues` → `formatValue` → `row[key]`, each once; each label through `displayFormat` |
| **Copy** | `copyValue` → `formatValue` → `displayFormat` → text of `render` → `row[key]` |
| **Paste** | `validate`, with the text → the copied value itself, [where the column can hold it](#what-a-copy-carries) → `defaultValidate` for the column's `options` and `dataType` |

Two rows in that table surprise people, and both are deliberate:

- **Copy prefers `formatValue` over `render`; the screen prefers `render`.** A `formatValue` is
  already the plain text a spreadsheet wants, so copy takes it rather than reducing a fragment of
  markup to find the same string. A column that wants the *rendered* text copied says so with
  `copyValue`.
- **Sorting reads neither `formatValue` nor `displayFormat`.** It compares `row[key]` directly, so
  a computed column — one with no row property — does not sort at all until you give it one of the
  two sort hooks below.

### Sorting by something other than the value

Two hooks, and the first one is the answer nine times out of ten.

```js
const RANK = { critical: 0, high: 1, normal: 2, low: 3 };

columns: [
    { key: "priority", sortValue: (row) => RANK[row.priority] },       // a projection
    { key: "name", rowCompare: (a, b) => collator.compare(a.name, b.name) },  // a comparison
]
```

**`sortValue: (row) => any`** — the value this column sorts by, in place of `row[key]`. Whatever it
returns is compared the way the grid compares anything, so a projection to a number, a string or a
`Date` all work, and rows whose value is `null` or `undefined` land at the ascending end.

**`rowCompare: (left, right) => number`** — for an order that is genuinely pairwise: a collator with
options, a natural sort, a tie-break across two properties. It wins where both are set.

Both sort **ascending**; a descending header click reverses the result, so neither hook ever sees
the direction. Neither is affected by `dataType`.

**Prefer `sortValue`, and not only because it is shorter.** `Array.sort` calls a comparator
O(n log n) times — 1.2 million times for 100,000 rows, counted — so a projection written inside a
`rowCompare` runs that many times too. `sortValue` is read **once per row** into a parallel array
which is then sorted and unwrapped: 100,000 calls, whatever the row count's logarithm.

How much that is worth depends on what the projection does. Measured on 100,000 rows, both forms
producing the same order:

| The projection | `sortValue` | the same thing inside `rowCompare` |
|---|---|---|
| A table lookup (`RANK[row.status]`) | **10.3 ms** | 10.8 ms |
| Two `toLowerCase()` and a concat, compared with `localeCompare` | **17.5 ms** | 46.9 ms |

A lookup that cheap is roughly a wash — the transform allocates one wrapper per row, and that pays
for most of the twelvefold drop in calls. The moment the projection does real work it is **2.7×**
faster, and it never loses. Sorting is not on the paint path either way: the grid repaints once when
the order changes.

### `dataType`

Governs coercion on edit and the editor: `"number"` commits through `Number()`, and `"boolean"`
replaces the text editor with a checkbox and a toggle gesture. It does **not** govern the sort — the
comparator dispatches on each value's runtime type, so a numeric column whose values are strings
sorts as strings whatever its `dataType` says. Give it a `sortValue` if that is wrong.

### `displayFormat`

```ts
type DisplayFormat = "text" | "date" | "dateTime" | "phone";
```

| Value | Renders |
|---|---|
| `"text"` (default) | `String(value)`; a `Date` becomes `toLocaleString()`. |
| `"date"` | `toLocaleDateString()`. A date-shaped string is parsed first; `"2026-01-02"`, a day without a time, is that day in every time zone. |
| `"dateTime"` | `toLocaleString()`, from the same values. |
| `"phone"` | Ten digits, as text or as a number, as `(123) 456-7890`. |

A value the format is not for — `"n/a"` in a date column — is shown as it is, not as an empty cell.

For another pattern or a time zone, use `formatValue`.

### `hidden`

`hidden: true` takes a column off the screen and nothing else. The column stays in `getColumns()`
and in `onColumnsChange`. A filter or a sort on it stays applied, can be set and changed, and matches
and orders exactly as when the column was shown: by its own `formatValue`, `displayFormat`, `filter`,
`sortValue` and `rowCompare`. Taking the column out of the array instead keeps the filter and the sort
too, but not what the column says about them: see [A filter outlives its column](#a-filter).

Two things follow the visible columns. `searchString` searches the columns on screen. And
`showFilterPopover()` for a hidden column needs an `anchor`, because there is no header to open at; a
filter chip is one.

### `pinned`

Pin a column to an edge, so it stays put while the rest scrolls horizontally.

```js
columns: [
    { key: "member", name: "Member", pinned: "left" },
    { key: "jan" }, { key: "feb" }, /* … many more … */
    { key: "total", name: "Total", pinned: "right", align: "right" },
    { key: "actions", name: "", pinned: "right", width: 40, filterType: null },
]
```

Pinning is **positional**, both sides. Left: the pinned columns must be the **leading** run of
the array; right: the **trailing** run — a pinned column on the wrong side of an unpinned one
is a validation error naming both keys. A `hidden` pinned column just shortens its run.

A pinned column — either edge — is a **data column that happens to be sticky**: it sorts,
filters, edits, copies (in visible order, with no coordinate seam at the band boundary),
takes focus and range selection, and resizes like any other column. The one thing pinning
takes away is **drag-reorder**: a left-pinned column is fixed in place and no other column
can be dropped before it (which is what makes "the identity column stays first" free); a
right-pinned column can be reordered **within its band only** — a drop that would cross a
band boundary shows no indicator and is refused. A right-pinned column's resize grip sits on
its **left** edge, because its right edge is anchored to the viewport. To take drag-reorder off
*every* column by choice rather than by pinning, set `disableColumnReorder: true`.

The typical left case is an identity column — a name, an id — that stays visible while 200
columns scroll under it:

```js
{ key: "name", name: "Name", pinned: "left", width: 220 }
```

For a **non-data** left column — the checkbox, a row number — use `isStatusColumn: true`
(below) instead: that is what turns off focus, editing, copy and the header affordances.

A pinned column needs a **fixed** `width`: a percentage is resolved by stretching the
scrolling columns to fit, which the pinned bands are excluded from, so a percentage width on a
pinned column is a validation error. `data-col` is the column's real index into the visible
columns — it is **not** renumbered inside a band.

### `isStatusColumn`

Marks a column as **chrome rather than data** — a row number, a checkbox, a drag handle. It is
pinned left like `pinned: "left"`, but where a pinned column keeps every data affordance, a
status column steps out of all of them (the table below). The selection column
`selectColumn: true` adds is one, and a host writes its own the same way:

```js
{ key: "__row", name: "", width: 48, isStatusColumn: true, render: (c) => String(c.rowIndex + 1) }
```

One flag, and the column steps out of everything that treats a column as data:

| | |
|---|---|
| **Pinned** | Every column up to and including the last status column is sticky-left, so they stay put while the rest scrolls. This works off *position*: put them first in the array. |
| **Not focusable** | A press does not move the cell focus or start a range drag. The click still arrives, which is how the checkbox toggles. |
| **Skipped by focus fallback** | Focus landing on a row with nothing better lands on the first column that is not one. |
| **Never edited** | Excluded from `editable` regardless of `readonly`, and from `firstEditable`. |
| **Never copied** | Left out of Ctrl+C, `copySelection()` and the CSV projection — so a copied range pastes into a spreadsheet without a row-number column glued to the front. |
| **No header affordances** | No sort, no funnel, no resize grip, not draggable to reorder; the context menu drops its add/delete-column items. |
| **No data behind it** | Exempt from the "unknown column" check, so the `key` need not exist on the row — give it a `render`. |

### `group` — two-level headers

```js
columns: [
    { key: "member", name: "Member" },                 // no group: one tall header cell
    { key: "q1_spend", name: "Spend", group: "Q1" },
    { key: "q1_pmpm",  name: "PMPM",  group: "Q1" },
    { key: "q2_spend", name: "Spend", group: "Q2" },
    { key: "q2_pmpm",  name: "PMPM",  group: "Q2" },
]
```

Put the same `group` string on the columns that belong together and the header becomes two rows:
a group cell spanning those columns on top, the column headers below. **There is no switch to
remember** — the band appears as soon as any visible column carries a `group`, and goes away with
the last one. A column without a `group` spans both rows as one tall cell, which is what a label
column wants anyway. Each row of the header is one *band*, `headerHeight` tall (`rowHeight` when
unset), so the two-row header is `headerHeight * 2` — set `headerHeight` when the data rows are
tall and the header should not double a height it never needed.

The rules, all chosen so the option cannot be half-applied:

| | |
|---|---|
| **Order is normalized** | Columns of one group are gathered together if the array interleaves them — stable, each group anchored where it first appears. `getColumns()` returns the normalized order. |
| **Reorder is off** | While groups are shown, no header is draggable: a grouped order is a prepared view. Sort, filter, resize and [`hidden`](#hidden) all still work; a hidden column just shrinks its group, and hiding all of a group's columns removes its cell. |
| **Pinned columns cannot be grouped** | `pinned` (either edge, either spelling) plus `group` is a validation error — the sticky corners keep their plain tall headers. |
| **Groups do not nest** | Two levels, full stop. |
| **Affordances stay on the leaf header** | A group cell has no sort, no funnel, no resize grip. It shows its `group` string, or what the hooks below return. |

Two grid options shape the cells:

```js
AVGrid.create(el, {
    rows, columns,
    columnGroupRender: ({ group, columns }) => `${group} <small>(${columns.length})</small>`,
    columnGroupClass:  ({ group }) => (group === "Q2" ? "period-current" : undefined),
});
```

`columnGroupRender` returns a string (treated as HTML), an element, or `undefined` to keep the
default label. `columnGroupClass` adds classes to `.avg-group-cell`. Both receive
`{ group, columns }` — the label and the visible columns under the cell.

Group cells are **not pooled cells**: they are a handful of overlay divs painted once per group
(not once per column), positioned by the engine's own column geometry so they stay pixel-aligned
under percentage widths and `fitToWidth`, and they cost a scroll frame nothing. They carry
`data-type="group-cell"` and `data-group` for CSS and tests, and are `aria-hidden` — the header
row's ARIA semantics are unchanged by the band.

### `width`

A number of pixels, or a percentage string (`"25%"`). A user resize overrides it and is reported
through `onColumnResize`; `getState().columns[i].width` reports what the grid is actually drawing.

**Omitted, the width is measured from the content** — the header label and the first 50 rows,
measured as the cell will *display* them, so a `formatValue` or a `displayFormat` is what counts
and not the raw value behind it. Detection applies whether the columns were inferred or you wrote
them out yourself, and is bounded to 60–300 px. Two cases fall back to a flat 140 px, because
there is nothing to measure: a grid created before its rows arrive, and a column with no value in
any sampled row — including the one `addColumns()` has just made.

The measurement is by character count, not by text metrics; laying out the rows to size a column
would cost more than the first paint. If a column has to be exact, give it a `width`.

**A percentage is measured against the width left over after the fixed columns and the vertical
scrollbar**, and it re-resolves on every resize. One is enough to make the grid fit its container:
the percentage columns divide whatever remains, so there is no horizontal scrollbar and no
[`fitToWidth`](#layout) needed.

A percentage column is never narrower than 20 px. When the fixed columns leave less than that, the
grid scrolls sideways instead of letting the column disappear.

### `validate`

```js
{ key: "score", dataType: "number", validate: (col, row, value) => Math.max(0, Number(value)) }
```

Return the value to commit. Return `undefined` to reject the edit, which fires `onInvalidEdit`.
With no `validate`, `defaultValidate` coerces to `dataType`: `"number"` through `Number()`,
`"boolean"` treating `"false"` / `"no"` / `"0"` as false, and a column with an
`options` **array** rejecting anything not in it, numbers too — unless the column has
`freeText: true`, whose options are only suggestions. A text that names an option becomes that option:
`"2"` pasted over `options: [1, 2, 3]` is the number `2`. Function and async `options` are never checked here (they cannot be
resolved synchronously), so a paste into such a column is always accepted. This is what a paste
and `setCellValue` go through; a `validate` of your own still runs on a `freeText` column and can
reject, which fires `onInvalidEdit` as usual.

**A number column writes `0` for text that is not a number and for text that was emptied**, typed or
pasted. So `N/A` or `1,234` becomes `0`; a `validate` of your own changes that, for example to strip
the comma or to return `undefined` and keep the old value. The **Delete key** is not text: it passes
`undefined`, which `defaultValidate` turns into `null` in a number column, and a `validate` receives
that same `undefined`. A `null` you set yourself, with `setCellValue` or from a custom editor, stays
`null` as well. In a number column with `options`, an emptied text writes `0` only if `0` is one of
them, and `null` otherwise.

Typed and pasted values reach a `validate` **as text**, also when they were copied from a grid. An
empty number cell copied there arrives as `""`, so a `validate` that wants it to stay empty returns
`null` for that.

### `editor` — a custom cell editor

The control the column is edited with, in place of the text box or the dropdown: a date picker, a
colour swatch, a lookup that queries a server. Return an element and you are done.

```js
{
    key: "due",
    editor: (ctx) => {
        const input = document.createElement("input");
        input.type = "date";
        input.value = ctx.value ?? "";
        input.addEventListener("input", () => ctx.setValue(input.value));
        input.addEventListener("blur", () => ctx.commit());   // your call — see below
        return input;
    },
}
```

What the grid does for you, so the snippet above is the whole editor:

- **Positions it.** `avg-cell-editor` is added to whatever classes you set, which fills the cell
  and inherits its font and colours. Style further with your own class alongside it.
- **Binds `Escape` and `Tab`.** Escape cancels, Tab commits and moves the focus to the next cell.
  Handle either yourself and call `preventDefault()`, and the grid stands aside.
- **Keeps the grid's keys and clipboard out of it.** Arrow keys move your caret, not the cell
  focus; `ctrl+C` copies your text, not the cell range. A key that is pressed before your editor is on
  screen is sent to it as well.
- **Tears it down** on commit, on cancel, when the focus leaves the cell, when the row scrolls far
  enough out of view, and on `grid.destroy()`.

**What is yours to decide is when a blur commits.** The built-in text box commits on blur, because
clicking away from a half-typed value should keep it. An editor that opens a panel — a calendar, a
colour picker, a list — must *not*, or it closes the instant its own panel takes the focus. That is
why the policy lives in the editor rather than in the grid.

`EditorContext`, the argument:

| Field | Type | What it is |
|---|---|---|
| `value` | `any` | The current edit value: the typed character for a type-to-edit, else the cell's value. |
| `row` | `R` | The row object, as it was when the editor opened. |
| `column` | `Column<R>` | This column. |
| `rowIndex` / `colIndex` | `number` | Position in the *displayed* rows and columns, when the editor opened. The editor moves along when they change. |
| `rowKey` | `string` | The row's key. |
| `openedBy` | `"key" \| "pointer" \| "typing"` | How the edit started — where a caret should land. |
| `pointerX` | `number \| undefined` | Client x of the click, when `openedBy` is `"pointer"`. |
| `setValue(v)` | | Record a value. Does not write it: a commit does. |
| `commit()` / `cancel()` | | End the edit, with or without writing. |
| `commitAndPass(e)` | | Commit and hand the key back to the grid, which is how Tab moves on. Rarely needed — the grid already does this for Tab. Do not call `preventDefault()` on a `Tab` first: the grid does when it has a cell to move to, and from the last one the browser has to take the focus out. |

The four functions belong to **this** edit. Called after it has ended — by a server lookup that
answers late — they write nothing and leave the edit that is open by then alone.

Return `{ element, focus?, destroy? }` instead of a bare element when the editor owns something
beyond that element:

```js
editor: (ctx) => {
    const button = document.createElement("button");
    const panel = buildCalendar(ctx, document.body);       // lives outside the grid
    return {
        element: button,
        focus: () => button.focus(),                        // default is element.focus()
        destroy: () => panel.remove(),                      // your only chance to clean up
    };
}
```

The value goes through `validate` (or the column's `dataType` coercion) on commit exactly as a
typed one does, so an editor may hand back any type: a `Date`, a number, an object.

A column with an `editor` opens it **whatever its `dataType`** — including `boolean`, which
otherwise toggles rather than opening anything, and which then shows a tick instead of a checkbox
so that a press reaches the editor.

### `options`

```js
{ key: "status", options: ["open", "pending", "closed"] }
{ key: "owner", options: () => teamMembers }
{ key: "owner", options: async () => (await fetch("/owners")).json() }
```

Opens the **options editor**: the text is typed *in the cell*, exactly where the text editor puts
it, and a virtualized, themed list under the cell narrows to it as you type (case-insensitive,
anywhere in the label) — 10,000 options put 13 rows in the DOM. There is no separate search box;
the cell is the search box, and the focus never leaves it. A committed option **keeps its type**,
so a numeric option commits as a number. All three forms resolve on every open; you can type while
a promise is pending, and a rejected one leaves an empty list and a console warning.

How it opens follows the text editor: `Enter` / `F2` / `startEdit()` select the current label and
list every option with the current one highlighted; a click puts the caret where it landed over the
same list; typing a character replaces the text with it and narrows the list.

**Strict — the default.** The cell only ever takes an option, or empty:

| You do | What happens |
|---|---|
| Type | The best match is highlighted: an exact match (case-sensitive, then not), else the first match in list order. Empty text highlights nothing. |
| `Enter` / `Tab` | Commits the highlighted option. With nothing highlighted: empty text **clears** the cell; text matching no option is **never written** — `Enter` does nothing (the list says *no matching options* and the input carries `aria-invalid`), `Tab` cancels and moves on. |
| Click elsewhere / focus leaves | Commits only if the text is unchanged or **is** an option (case-insensitive, trimmed). A prefix is never picked on the way out — anything else cancels. |
| Click a row | Commits that option. |

The cell's current value is listed first when it is not one of the options, so opening the editor
never silently changes the cell.

**Suggest — `freeText: true`.** The options are suggestions and the cell takes any text:

```js
{ key: "city", options: ["Berlin", "Boston", "Lisbon"], freeText: true }
```

Nothing is highlighted while you type, so `Enter`, `Tab` and leaving the cell keep **what you
typed, exactly as typed**. An option is taken only when you arrowed to it (`↓` from the text picks
the first suggestion, `↑` from the first goes back to the text), clicked it, or typed its name —
`berlin` commits `"Berlin"`, with the option's type. When nothing matches, the list hides and the
editor is a plain text box; with no options at all it is simply a text editor. A paste of any text
is accepted (see [`validate`](#validate)). `freeText` is ignored on a column without `options`.

**Function and promise options:** in strict mode `Enter` while a promise is still pending does
nothing; in suggest mode it commits the text.

`Escape` cancels in both modes, and is handled by the editor — so inside a modal `<dialog>` it
cancels the edit and leaves the dialog open. `defaultValidate`'s check against an `options` array
means `setCellValue` and a paste of a value outside the options are rejected in strict mode.

---

## What is inferred

Omit `columns` and the grid builds them from the rows — sampling the first rows, not all of them.

| From the rows | You get |
|---|---|
| Object keys | One column per key, in first-seen order |
| The key | `name`, humanized: `firstName` → `First Name` |
| The values | `width`, detected from the content and the header |
| All sampled values `boolean` | `dataType: "boolean"` |
| All sampled values `number` | `dataType: "number"` |
| All sampled values `Date` | `displayFormat: "dateTime"` |
| — | `resizable: true` |

Array rows work too: keys are the indices and headers are 1-based, which is what a
spreadsheet-shaped dataset wants.

**Row keys.** With no `getRowKey`, the grid uses the first present of `id`, `key`, `_id`, `uuid`,
`rowKey`. Failing that it assigns an identity per row *object* in a `WeakMap` — stable across
sorting and filtering (they reorder the same objects) but **not** across a `setRows()` that
rebuilds them. Pass `getRowKey` if your rows are rebuilt and a selection has to survive it.

A key must be unique, because selecting, focusing and deleting address rows by it. When the inferred
property **repeats** — the rows of a join, a log — the console warns once, and the rows that share a
value are told apart by object: their key is the value plus a suffix (`"7~r0"`), while every other row
keeps its plain value. An `id` typed or pasted into a cell is looked at in the same way, so a row that was
checked before another one got its `id` is not checked any more. A `getRowKey` of your own is taken at its word: a repeated key is only warned
about, and those rows are treated as one.

The inference helpers are exported, if you want to start from what the grid would have done:

```js
import { inferColumns, inferGetRowKey, inferRowKeyProperty } from "av-grid";

const columns = inferColumns(rows);
columns[2].align = "right";
AVGrid.create(el, { rows, columns });
```

---

## Instance methods

Every method that *changes* the grid is a no-op on a destroyed one (warning once); every getter
still answers.

Indices are into the **displayed** rows — after filtering and sorting — throughout. Row *keys* are
what `getRowKey` returns.

### Data

| Method | Returns | Notes |
|---|---|---|
| `getRows()` | `readonly R[]` | What was given to the grid. |
| `getVisibleRows()` | `readonly R[]` | What is on screen — after filtering and sorting. |
| `setRows(rows)` | `void` | Keeps the scroll position, also when new rows move the focused one, and repaints without a teardown. After an edit in a sorted or filtered grid it also keeps the order of the rows already shown — see [Editing](#editing). |
| `getColumns()` | `Column<R>[]` | Without the checkbox column — that one is the grid's. |
| `setColumns(columns)` | `void` | Validated exactly as at `create()`, against the current rows. To change the data set, pass `columns` and `rows` to one `setOptions()` call: the new columns are then checked and measured against the new rows. The rows are searched, filtered and sorted again only when a column they are searched, filtered or sorted by is another one than before: a new `width` or another order is not, and `hidden` counts only while there is a `searchString`. A change *behind* a column's function, such as a variable your `formatValue` reads, cannot be seen: follow it with `setRows(grid.getRows())`. |
| `getColumnState()` | `ColumnState[]` | The layout: `{ key, width?, hidden }` per column, in order, hidden ones included. Plain JSON. |
| `applyColumnState(state)` | `void` | Give the columns the order, widths and visibility of a stored state. |

**Remembering the layout.** A resize, a reorder and a hidden column are all a user changes about the
columns, and all three are in `getColumnState()`:

```js
const save = () => (localStorage.layout = JSON.stringify(grid.getColumnState()));
const grid = AVGrid.create(el, {
    rows,
    columns,
    onColumnResizeEnd: save,      // both are the user's, and fire once per drag
    onColumnsReorder: save,
});
grid.applyColumnState(JSON.parse(localStorage.layout ?? "[]"));   // the next visit
```

`onColumnsChange` with `source === "user"` covers everything the user can do to the columns, adding and
deleting included, but fires for every step of a resize.

A stored state is older than the columns it comes back to, and is applied as far as it fits:

| | |
|---|---|
| A key that no column has | Skipped. |
| A column the state does not name | Keeps its width and visibility, and stays behind the column it follows now. |
| `width` or `hidden` left out | That stays as it is. So `[{ key: "name", width: 200 }]` changes one width and nothing else. |
| Pinned columns | Keep to their edge whatever place was saved, and keep a width in pixels over a percentage. `pinned` is yours to declare, so it is not in the state. |
| Column groups | Stay together. |
| The same layout as now | Not a change: no `onColumnsChange`. |
| Not a state at all: no array, no `key`, a width such as `"wide"` | Throws, and changes nothing. |

The sort and the filters are not in it: they have `getSort()` and `getFilters()`.

### Rows and columns

| Method | Returns | Notes |
|---|---|---|
| `addRows(rows, index?)` | `R[]` | Insert at a display index, or append. Returns what went in — empty when `onAddRows` refused. |
| `addRow(index?)` | `R \| undefined` | One blank row from `newRow`, focused. |
| `deleteRows(rowKeys)` | `boolean` | By key, not index, not row object. |
| `deleteSelectedRows()` | `boolean` | What `Ctrl+Delete` does — the rows the *cell* selection covers. |
| `addColumns(columns, index?)` | `Column<R>[]` | Index into `getColumns()`. Throws for a key that another column has. |
| `addColumn(index?)` | `Column<R> \| undefined` | One blank column from `newColumn`. |
| `deleteColumns(columnKeys)` | `boolean` | |

```js
grid.addRows([{ id: 9, name: "Ada" }]);      // at the end
grid.addRows([{ id: 10, name: "Bo" }], 0);   // at the top
grid.deleteRows(["3", "7"]);
```

On a sorted or filtered grid the row order is held still for an insert, so a new row appears where
it was put instead of sorting away or failing the filter. The next change of the sort, the search or
the filters releases it.

Adding and deleting changes the display by exactly those rows. A row you changed in place is not sorted,
shown or hidden by it; `setRows()` and the next sort, search or filter do that.

`addRow()` reads all rows, about 20 ms with 100,000 of them. For many new rows call
`addRows()` once instead of `addRow()` in a loop.

### Sorting and search

| Method | Returns |
|---|---|
| `getSort()` | `SortColumn \| undefined` — or `SortColumn[]` (`[]` when unsorted) with `multiSort: true` |
| `setSort(sort \| undefined)` | `void`. Takes the same arity the grid reports — see [Multi-column sort](#multi-column-sort--multisort) |
| `getSearchString()` | `string \| undefined` |
| `setSearchString(text \| undefined)` | `void` |

```js
grid.setSort({ key: "score", direction: "desc" });
grid.setSort(undefined);            // unsorted
grid.setSearchString("lovelace");   // across every column's displayed value
```

A sort outlives its column, as [a filter does](#a-filter): when `setColumns()` takes the sorted column
away, the rows stay sorted by `row[key]`, and what `getSort()` gives is accepted back, in either
direction. Any other key that no column has throws.

### Search highlighting

The words that kept a row are marked inside its cells, so it is visible *why* each row survived
a search. It is on by default and needs nothing:

```js
grid.setSearchString("ada lovelace");   // both words marked wherever they appear
```

Each whitespace-separated word of `searchString` is marked wherever it appears in a cell's
**displayed** text, case-insensitively, in `--avg-search-match` — the accent colour unless a
host changes it. `highlightSearch` picks the shape, or turns it off:

| Value | What a match looks like |
|---|---|
| `true` (default), `"text"` | The letters in the accent colour |
| `"background"` | A tint behind the letters, their own colour untouched |
| `"both"` | Both |
| `false` | Nothing. Rows filter exactly as before |

```js
AVGrid.create(el, { rows, searchString: "ada", highlightSearch: "both" });
grid.setOptions({ highlightSearch: false });    // any time, not only at create()
```

Keep the default unless asked, or unless you have looked. A pale accent can read dimmer than the text
around it, where a tint helps; a saturated one makes the tint a solid block behind text of nearly its
own colour. `"background"` has a reason of its own on a column whose text colour already means
something, a status or a rating.

What is and is not marked:

- **The displayed text**, so a `formatValue` or a `displayFormat` column marks what is on
  screen rather than the value behind it — the same text the search matched against.
- **Not a `render` column — until it asks.** The host owns that markup, and the grid will not
  parse what a hook returned. Such a column still *matches* and its row still survives; to mark
  it too, call `c.highlight(text)`, which escapes the text and marks the same words the rest of
  the grid is marking:

  ```js
  { key: "full", render: (c) => c.highlight(`${c.row.firstName} ${c.row.lastName}`) }
  ```

  It is safe with no search and honours `highlightSearch: false`, so it needs no guard. See
  [`render`](#render--custom-cell-content).
- **Not a boolean column**, which shows a tick rather than text, and **not the open editor**.
- A value that looks like markup is escaped: a cell holding `<b>ada</b>` shows those characters
  and marks the `ada` between them.

Overlapping words merge into one run rather than nesting: searching `"an ana"` against
`"banana"` marks `anan` once.

#### Two sources of words: `searchString` and `highlightString`

`searchString` does two things — it narrows the rows *and* marks the words that kept them. That is
right for a box the user is typing into, and wrong when the words came from somewhere this grid is
not: a search-results panel that navigated the user here, a URL fragment, a filter applied
upstream. There the rows are already the right rows, and hiding the ones that happen not to contain
the term is a bug. `highlightString` marks and filters nothing.

```js
AVGrid.create(el, { rows, highlightString: "connection refused" });
grid.setOptions({ highlightString: term });   // works here too
```

**The rule: `searchString` when the user is searching *this* grid, `highlightString` when the words
came from outside it.**

Both may be set at once and the marked set is their **union** — a live search box over a grid
arrived at from a search result marks both terms. `highlightSearch` governs both: its shapes apply
to either source, and `false` silences both. `c.highlight()` marks both too, so a `render` column
does not go unmarked beside a plain one.

A search costs a repaint nothing, and switching the shape repaints nothing: it is one attribute on the
root.

### Filters

See [Filtering](#filtering) for the shapes.

| Method | Returns | Notes |
|---|---|---|
| `getFilters()` | `Filter[]` | The **normalized** form — safe to store and hand back. |
| `setFilters(filters \| undefined)` | `void` | Replace every filter. `[]` clears. Setting what the grid already has does nothing, so echoing `onFiltersChange` cannot loop. |
| `applyFilter(filter)` | `void` | Add or replace one column's filter — or remove it, when the value is empty. |
| `removeFilter(columnKey)` | `void` | |
| `clearFilters()` | `void` | |
| `isFiltered(columnKey)` | `boolean` | What the header funnel's indicator asks. |
| `showFilterPopover(columnKey, options?)` | `Promise<Filter \| undefined>` | Opens the popover and resolves when it closes: with the filter that was applied, already in effect, or `undefined` when it was dismissed. |
| `describeFilter(filter)` | `{ name, values, title }` | The strings of the filter's chip, for [a bar of your own](#a-bar-of-your-own). |

```js
grid.applyFilter({ columnKey: "status", value: ["open"] });   // filter to open rows
grid.applyFilter({ columnKey: "status" });                    // and back again

const applied = await grid.showFilterPopover("status");       // undefined if dismissed
```

`ShowFilterPopoverOptions`: `anchor` (an element or a `{ x, y }` point — defaults to the column's
own funnel), `offset`, `size`, `onResize`. Never anchor to a data cell: cells are pooled, so one
scrolled out from under an open popover re-anchors it to a different row.

### Row selection

| Method | Returns | Notes |
|---|---|---|
| `getSelected()` | `string[]` | Row keys, in the order they were selected. |
| `getSelectedRows()` | `R[]` | The objects, in display order. O(rows) — call it when you need them. |
| `setSelected(keys \| undefined)` | `void` | Accepts an array or a `Set`. |
| `isSelected(rowKey)` | `boolean` | |
| `toggleSelected(rowKey)` | `void` | |
| `selectAll()` | `void` | Every **displayed** row — so on a filtered grid, what the user can see. |
| `clearSelected()` | `void` | |

### Editing

| Method | Returns | Notes |
|---|---|---|
| `startEdit(rowIndex, colIndex)` | `void` | Opens with the value selected, and scrolls the cell into view if it is not on screen. No-op when the grid is not `editable`, the column is `readonly`, or the column is a boolean **without an `editor` of its own**. |
| `isEditing()` | `boolean` | |
| `getEdit()` | `CellEdit<R> \| undefined` | The open edit and the value the editor is holding. |
| `commitEdit()` | `void` | Write and close. |
| `cancelEdit()` | `void` | Close, discarding what was typed. |
| `setCellValue(rowIndex, colIndex, value)` | `boolean` | As if the user had edited it: validation, `onEdit` and the repaint all happen. |
| `setCellValueByKey(rowKey, columnKey, value)` | `boolean` | The same for a cell named by its keys, also when a filter hides the row or the column is `hidden`. Like `setCellValue`, it needs an `editable` grid. `false` when no row has the key; an unknown column key throws. It looks through the rows for the key: for thousands of cells, change your rows and call `setRows()`. |

### Clipboard

| Method | Returns | Notes |
|---|---|---|
| `copySelection(mode?)` | `Promise<boolean>` | The programmatic path, and it can be refused. |
| `getSelectionText(mode?)` | `string` | Without going near the clipboard. |
| `paste()` | `Promise<boolean>` | Reading the clipboard is permission-gated. Pastes into the cells that were selected at the call, not at the answer. |
| `pasteText(text)` | `boolean` | No clipboard involved: the text is all there is. |
| `cut()` | `Promise<boolean>` | Copy then clear — the cells that were selected at the call. Clears nothing unless the grid is editable. |

```ts
type CopyMode = "copy" | "copyWithHeaders" | "copyAsJson" | "copyAsHtmlTable";
```

```js
await grid.copySelection();                   // TSV — pastes into Excel as cells
await grid.copySelection("copyWithHeaders");  // with the column names first
await grid.copySelection("copyAsJson");       // an array of objects
await grid.copySelection("copyAsHtmlTable");  // a table, plus TSV as the plain-text flavour

grid.focusCell(0, 1);
grid.pasteText("Ada\t36\nGrace\t45");         // one selected cell expands to fit
```

A single selected cell expands to fit the pasted text, clamped to the rows and columns that exist;
a larger selection is filled by repeating the text across it. Every cell goes through the same
validation and `onEdit` that typing does.

A **blank line is a row of blank cells**, as it is in what a spreadsheet copies: it clears the cells it
lands on, and the values below it stay in their rows. Only the line ending at the very end of the
text adds no row. A blank cell copied alone is such a line, so pasting it clears a cell;
`getSelectionText()` gives `""` for it. The checkbox column and other `isStatusColumn` columns take no value: a paste over
a selection that includes one starts at the first data column.

#### What a copy carries

Every copy is text, one form per value: a date as the cell shows it, an object as JSON, a number as
JavaScript writes it. `copyAsJson` alone keeps the values as they are.

Text loses what a cell held: an empty number cell is the same `""` as an emptied text, and a cell with a
line break in it looks like two rows. So `copy` and `copyAsHtmlTable` also carry **the values**, and a
paste into a grid (`Ctrl+V` or `paste()`) uses them where the target column can hold them:

| The target | What is written |
|---|---|
| The column it was copied from (same `key`, same `dataType`) | The value itself, always |
| Any column, when the cell was blank | The same blank: an empty number stays `null`, not `0` |
| A `"number"` or `"boolean"` column | A number or a boolean as it is, whatever its `formatValue` showed. Anything else: the text rule |
| A column without a `dataType` | The value, when the cell showed it without a `formatValue`, `render` or `copyValue`; a `Date` in any case. Otherwise the text rule |
| A `"string"` column | The text |
| A column with an `options` array | As above, if the value is one of them; otherwise the text rule, which may refuse it |
| A column with a `validate` | What `validate` makes of the **text**, as in every paste |
| A `readonly` or status column | Nothing |

*The text rule* is what happens to text from anywhere else: a spreadsheet, another program,
`pasteText()`. It is the column's `dataType` and `options`, as if the text had been typed.

An object or a `Date` is pasted as a new object, never as a second reference to the copied one. A class
instance or a function cannot be carried; its text is pasted.

The values are used only while the clipboard still holds the text they were copied with. `Ctrl+C` puts
them on the clipboard beside the text, for every tab and window. `copySelection()` and the context menu
cannot — the async clipboard takes only text — so the page remembers them, for its own grids, until
the next copy a grid makes. Two consequences: in another tab, a cell copied from the *menu* arrives as
text; and a text copied from another program that is the same to the letter as the last menu copy is
taken for it.

**`Ctrl+C` does not come through `copySelection()`** — it goes through the browser's own copy
event, which needs no permission. `copySelection()` and `paste()` are the programmatic paths:
`navigator.clipboard` needs a secure context, and reading is permission-gated (Chrome prompts,
Firefox refuses), so they resolve `false` more often than you would like. `pasteText()` has no
such problem.

In a host that suppresses the native event, `Ctrl+C` reaches the grid as a `keydown` with no `copy` event
behind it. Bind the key yourself there:

```js
grid.element.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "c") return;
    e.preventDefault();                 // stop both paths running where the event does fire
    void grid.copySelection(e.shiftKey ? "copyWithHeaders" : "copy");
});
```

A test that sends the `keydown` itself sees the same thing in every browser: see
[Driving the grid from an agent](#driving-the-grid-from-an-agent).

### Focus and range selection

| Method | Returns | Notes |
|---|---|---|
| `getFocus()` | `CellFocus<R> \| undefined` | The focused cell and the range anchored on it. |
| `setFocus(focus \| undefined)` | `void` | Keys alone are enough, and they win over the indices — see below. Identical to `setOptions({ focus })`. |
| `clearFocus()` | `void` | |
| `focusCell(rowIndex, colIndex, withScroll?)` | `void` | Discards any selection. |
| `focusCellByKey(rowKey, columnKey, withScroll?)` | `boolean` | The same by keys. `false`, with the focus left where it is, when the row or the column is not displayed. An unknown column key throws. |
| `selectRange(rowStart, colStart, rowEnd, colEnd)` | `void` | The focus lands on the end corner, as after a drag. |
| `getSelection()` | `GridSelection<R> \| undefined` | `{ rows, columns, focusRow, focusCol, rowRange, colRange }`: the selected row objects and columns, where the focus is, and the ranges as `[first, last]`. |
| `focus()` | `void` | Give the grid keyboard **DOM** focus, so arrow keys reach it without a click first. The focused cell and the selection are untouched. Rarely needed: a press inside the grid does it. |
| `getCellAt(element)` | `CellAt<R> \| undefined` | The data cell an element is in. See below. |

**What is under the pointer.** `getCellAt` takes any element, usually `event.target`, and answers with the
[`CellContext`](#render--custom-cell-content) of the data cell around it, and three things more:

```js
grid.element.addEventListener("pointermove", (e) => {
    const cell = grid.getCellAt(e.target);
    if (cell?.truncated) tooltip.show(cell.text, cell.element.getBoundingClientRect());
    else tooltip.hide();
});
```

| | |
|---|---|
| `element` | The cell's element. Read it now and do not keep it: it shows another cell after a scroll. Compare `rowKey` to see whether the pointer is over another row. |
| `text` | What the cell reads as: [`columnDisplayText()`](#helpers), or the text of what `render` drew when the column has neither `formatValue` nor `displayFormat`. A boolean reads `true` or `false`. |
| `truncated` | The text ends in an ellipsis. A `render` column is measured when it wraps its text in `<span class="avg-cell-text">`, which is also what gives it the ellipsis. |

It is `undefined` for a header, a footer row, the checkbox column and everything outside the grid.

**The focus is also an option**, so it can be restored at `create()` and driven from a host that
holds it in state:

```js
const grid = AVGrid.create(el, {
    rows,
    focus: JSON.parse(sessionStorage.getItem("focus")),      // keys are enough
    onFocusChange: (f) => sessionStorage.setItem("focus", JSON.stringify(f)),
});
```

**Echoing it straight back is safe.** Setting a focus equal *in value* to the current one does
nothing: no repaint, and no second `onFocusChange`. So the round trip *grid moves the focus →
`onFocusChange` → host state → `focus` → back in* terminates, which is what lets a framework
binding treat it as a controlled value. The same holds for `sort`, `filters` and `selected`.

```js
grid.focusCell(10, 2);
grid.selectRange(10, 0, 20, 3);
grid.getSelection().rows;      // the selected row objects
```

`CellFocus` carries both a key and an index for every corner: keys survive sorting and filtering,
indices make the hot-path bounds test a pair of integer comparisons. Keeping both is what lets
range selection stay flat-cost at row 99,000.

**Where they disagree, the key wins.** A focus stored yesterday goes to the same row today, wherever
that row is now. The rules are the same for a stored focus and for one the rows moved under:

- The focused cell follows its row and its column.
- A range stays only if both of its corners are where they were. Otherwise it collapses onto the
  focused cell, because the rows between the corners are others now.
- When no row has the key, the focus takes the cell at the old index. A stored range whose keys are
  all unknown, because the host makes new ones on every load, is restored by index.
- With no rows yet, or keys that no row has and no index, the focus waits for the rows to come.

**The view follows the focus only when the user reorders the rows.** A sort, a search or a filter that
moves the focused row scrolls it back into view. `setRows()`, added and deleted rows and column
changes leave the scroll position alone. To bring the focused row into view yourself, call
`grid.scrollToRow(grid.getSelection().focusRow)`.

### Changing options later

```js
grid.setOptions({ columns, rows, sort: { key: "city", direction: "asc" } });
```

`create()` and `setOptions()` check an option in the same way, with the same defaults:

- **All or nothing.** Every option in the call is checked before any is applied. A call that throws
  has changed nothing. The [`AVGridError`](#errors-and-warnings) has the name of the refused option in
  `error.option`.
- **Options in one call are checked together**: new columns against the new rows, a sort, a filter or a
  tree column against the new columns. The order you write them in does not matter.
- **`undefined` asks for the default.** `setOptions({ rowHeight: undefined })` is 24 px again, and
  `setOptions({ columns: undefined })` infers the columns from the rows again. `rows` has no default, so
  `rows: undefined` is refused.
- **Callbacks in the call hear about it.** A new `onVisibleRowsChange` that comes with new `rows` is the
  one that gets them.

Three things belong to `create()`:

- `initialScroll` is ignored later.
- `persistFilters` given later decides where filters are stored from the next change on. What is in the
  storage already is not applied.
- `filterBar` can be switched on only in a grid that was created with one. Others get a warning; mount a
  bar with [`createFilterBar()`](#the-filter-bar) instead.

### Options, introspection, painting, teardown

| Method | Returns | Notes |
|---|---|---|
| `setOptions(partial)` | `void` | Any option, any time. Equivalent to having passed it to `create()` — see [Changing options later](#changing-options-later). |
| `getState()` | `AVGridStateSnapshot<R>` | See below. |
| `isDestroyed()` | `boolean` | |
| `getFilterBar()` | `FilterBar<R> \| undefined` | The bar `filterBar: true` created. Bars from `createFilterBar()` are the caller's. |
| `refresh()` | `void` | Repaint every visible cell. The escape hatch for data mutated in place. |
| `revalidate()` | `void` | Re-check the scroll position after moving the grid in the DOM, and repair it if the browser discarded it. See [Surviving a host that moves the grid](https://github.com/andriy-viyatyk/av-grid/blob/main/packages/render-grid/docs/api.md#surviving-a-host-that-moves-the-grid). |
| `scrollToRow(row, align?)` | `Promise<void>` | `align`: `"top" \| "center" \| "bottom" \| "nearest"` (default). |
| `scrollToRowAfterPaint(row, align?)` | `void` | **Use this one when the row set has just changed.** See below. |
| `scrollToCell(row, col)` | `Promise<void>` | |
| `destroy()` | `void` | Release everything. Safe to call twice. |

`scrollToRow` / `scrollToCell` work before the grid has been laid out — they resolve once it has.

#### Scrolling right after the rows changed

`scrollTop` is clamped to the scrollable extent, and the extent is the content height, which the
grid writes **inside its next paint**. So scrolling in the same turn as a filter, a sort or a data
replacement scrolls against the *old* extent: the request is silently clamped, the list then paints
correctly and is simply at the wrong place, and nothing re-issues it.

```js
grid.setRows(filtered);
grid.scrollToRowAfterPaint(matchIndex, "center");   // not scrollToRow
```

A `setTimeout(0)` or one `requestAnimationFrame` around `scrollToRow` does not help: both run before the
frame that applies the new height.

One request is held at a time and the newest replaces it, so calling this repeatedly while rows
churn scrolls once, to the row asked for last.

#### `getState()`

```js
console.log(grid.getState());       // the whole picture, in one line
JSON.stringify(grid.getState());    // and it survives this
```

Every field is plain data: no functions, no row objects, no DOM. There are no row objects anywhere
— counts, keys and indices only — so logging a 100,000-row grid stays readable and puts no host
data in the line. Payloads stay behind the accessor that returns them (`getSelected()`,
`getVisibleRows()`, `getColumns()`).

```ts
interface AVGridStateSnapshot<R = any> {
    version: string;
    name?: string;
    destroyed: boolean;
    rowCount: number;         // displayed — after filtering
    sourceRowCount: number;   // given to the grid
    columnCount: number;      // including the checkbox column
    columns: ColumnStateSnapshot[];
    sort?: SortState;         // an array with `multiSort`
    searchString?: string;
    filters: Filter[];        // normalized
    rowHeight: number;
    headerHeight: number;     // the resolved band — `headerHeight`, or `rowHeight` when unset
    focus?: CellFocus<R>;
    selectedCount: number;    // checkbox selection
    allSelected: boolean;
    editing?: { rowKey: string; columnKey: string; changed: boolean };
    viewport: ViewportSnapshot;
}

interface ColumnStateSnapshot {
    key: string;
    name: string;
    width: number | `${number}%`;   // what the grid is drawing, after any resize
    dataType?: DataType;
    align?: Alignment;
    sorted?: "asc" | "desc";
    filtered: boolean;
    editable: boolean;              // would a double-click open an editor here?
    isStatusColumn?: boolean;
    pinned?: "left" | "right";      // the edge, whichever option declared it
    hasRender: boolean;             // a custom renderer is installed
    hasOptions: boolean;            // edits through the dropdown
    hasEditor: boolean;             // the column supplies its own editor
    filterType: string | null;      // "options", "text", a custom definition's name, or null
}

interface ViewportSnapshot {
    firstRow: number;      // inclusive, counting data rows; -1 when nothing is rendered
    lastRow: number;
    firstColumn: number;   // the first *scrolling* column — 1 with a checkbox column
    lastColumn: number;
    scrollTop: number;
    scrollLeft: number;
    width: number;         // measured size of the root. `0` is why a grid renders blank
    height: number;
}
```

Safe to call on a destroyed grid: it answers `destroyed: true` and reports the last state the grid
held, which is usually what a post-mortem wants.

#### `destroy()`

```js
grid.destroy();      // the host element is empty again
grid.isDestroyed();  // true
```

Releases listeners, observers, pooled DOM, timers, popovers and the filter bar it owns. Nothing
outside the grid holds a reference afterwards — no module-level registry, no document listener, no
pending frame — so the whole object graph is collectable as one. 100 create/destroy cycles of a
fully-loaded grid leak 0 DOM nodes.

The one thing left behind is the injected `<style>`, shared by every grid in the document and
content-identical, so removing it would break the others.

Afterwards, anything that would *change* the grid warns once and does nothing rather than throwing
— a stale callback firing during a framework's unmount should not take the unmount with it.

---

## Callbacks, at a glance

Which callbacks can **veto** by returning `false`, and which are notifications:

| Callback | Fires | Vetoable |
|---|---|---|
| `onEdit` | Before the value is written | ✅ |
| `onAddRows` | Before the insert | ✅ |
| `onDeleteRows` | Before the delete | ✅ |
| `onAddColumns` | Before the insert | ✅ |
| `onDeleteColumns` | Before the delete | ✅ |
| `onInvalidEdit` | After a rejection, or after the row or column of an open edit was removed | — |
| `onSelectionChange` | After | — |
| `onFocusChange` | After | — |
| `onSortChange` | After | — |
| `onFiltersChange` | After | — |
| `onColumnResize` / `onColumnResizeEnd` / `onColumnsReorder` / `onColumnsChange` | After | — |
| `onDataChange` | After all of one action | — |
| `onVisibleRowsChange` | After | — |
| `onCellClick` / `onCellDoubleClick` / `onCellContextMenu` | On the gesture | — |

Event payload shapes:

```ts
interface CellEditEvent<R> {
    value: any;          // about to be written, after coercion
    previousValue: any;
    row: R;
    column: Column<R>;
    columnKey: string;
    rowKey: string;
    rowIndex: number;    // into the displayed rows
    colIndex: number;
}

interface InvalidEditEvent<R> {
    value: any;          // what was typed or pasted
    row: R;              // as the grid last knew it, when it has been removed
    column: Column<R>;
    rowIndex: number;    // -1 for a row that is not displayed any more
    colIndex: number;    // -1 likewise
    reason: "invalid" | "rowRemoved" | "columnRemoved";
}
interface AddRowsEvent<R>     { rows: R[]; index: number; provisional?: boolean }
interface DeleteRowsEvent<R>  { rows: R[]; rowKeys: string[]; provisional?: boolean }
interface AddColumnsEvent<R>  { columns: Column<R>[]; index: number }
interface DeleteColumnsEvent<R> { columns: Column<R>[]; columnKeys: string[] }
```

---

## Filtering

### A filter

```ts
interface Filter {
    columnKey: string;
    value?: any;            // for "options", the values to keep
    columnName?: string;    // chip label; filled in from the column
    type?: FilterType;      // defaults to the column's filterType, then "options"
    displayFormat?: DisplayFormat;
}
```

Only `columnKey` and `value` are worth writing by hand:

```js
grid.setFilters([{ columnKey: "status", value: ["open", "pending"] }]);
```

Everything else is filled in from the column, and bare values are expanded to `{ value, label }`
options — so `getFilters()` gives back **more** than was passed in. That normalized form is what
the chips read and what `persistFilters` stores, and it is safe to hand straight back. It also
survives `JSON.stringify`, except that a `Date` becomes a string: pass what you parsed through
`reviveFilters`.

An empty or absent `value` means **no filter at all**, which is why applying one and removing it
are the same call: applying an empty selection means "no filter", not "no rows".

`FilterType` is `"options"` — the built-in checklist — or `"text"` — the built-in text filter —
or the `name` of a `FilterDefinition` you put on the column. Do not write `type` by hand for a
custom filter: it is taken from the column, and a filter naming a type the column does not have
is rejected.

A filter is resolved against the **full** column array, `hidden` columns included — the same set at
`create()` and on every setter, so hiding a filtered column never makes its filter "unknown". See
[`hidden`](#hidden).

**A filter outlives its column.** `setColumns()` without a filtered column leaves the filter where it is:
its chip stays in the filter bar, and it goes on filtering by `row[columnKey]`. Clearing it is up to you or
the user. A key that no column has is therefore accepted by `setFilters()`, `applyFilter()` and
`setOptions({ filters })` **while the grid holds a filter on it**, so what `getFilters()` gave can always
be handed back, as it is or with another value. What the column would have said — the type, the name, the
format — is taken from the filter that is held.

| | |
|---|---|
| A key that no column has and no filter is held for | Throws `Unknown column`, as a typo should. |
| A filter restored before its column is there | The same: nothing is held yet. Give the columns first, or declare the column with `hidden: true`. |
| An absent filter that was cleared and is set again | The same. |
| Its chip, clicked | Opens the checklist, with what the filter holds and what the rows still have, or the text filter. For a `FilterDefinition` of the column nothing can open: the definition went with the column. Its ✕ works. |
| Its text, for such a definition | The type's name from the next redraw on. `filterLabel` can say more. |
| Such a filter's effect on the rows | None until the column is back, because `match` went with it. |
| `persistFilters` | Stores it. A grid created without the column drops it with a warning. |

### The funnel

Every column carries one by default. `filterType: null` takes it off one column,
`disableFiltering: true` off all of them. Clicking it opens a searchable checklist of that
column's distinct values, **cascaded against the other filters**, with select-all, Apply and
Clear. Search matches every whitespace-separated word in any order, case-insensitively; select-all applies to the visible matches. A column with 100,000 distinct values puts 12 rows in the checklist. `filterType: "text"`
opens the built-in text filter instead — see below. Give the column a `filter` definition and
the same funnel opens that — see [a filter type of your own](#columnfilter--a-filter-type-of-your-own).

### `filterType: "text"` — the built-in text filter

For a high-cardinality column — names, descriptions, ids — where a checklist of every distinct
value is the wrong shape. One input and a row of operator chips: by default **contains** (the
default), **equals**, **starts with**; opt a column into **is empty** / **is not empty** with
`textFilterOps`.

```js
AVGrid.create(el, {
    rows,
    columns: [
        { key: "name", filterType: "text" },   // input + contains | equals | starts with
        { key: "email", filterType: "text",    // …plus the two state operators, no text
          textFilterOps: ["contains", "equals", "startsWith", "blank", "notBlank"] },
        { key: "status" },                     // unchanged: the options checklist
    ],
    filterBar: true,
});
```

The value is JSON-shaped, so persistence needs no `serialize`, and it is the whole of what a
host building a server-side predicate reads. It is a union discriminated on `op`: the three
comparing operators carry `text`, the two state operators carry nothing —

```ts
type TextFilterOp = "contains" | "equals" | "startsWith" | "blank" | "notBlank";
type TextFilterValue =
    | { op: "contains" | "equals" | "startsWith"; text: string }
    | { op: "blank" | "notBlank" };
```

```js
grid.setFilters([{ columnKey: "name", value: "smith" }]);                       // bare string —
// normalizes to { op: "contains", text: "smith" }
grid.setFilters([{ columnKey: "name", value: { op: "startsWith", text: "A" } }]);
grid.setFilters([{ columnKey: "email", value: { op: "blank" } }]);              // email is empty
```

The rules, all shared with the checklist where they can be:

- **It filters locally.** `match` runs case-insensitively against the *displayed* text — the
  same `formatValue` → `displayFormat` → `row[key]` projection the search box matches, as the
  text on screen — so a date column filters by what its cells actually show, and a nullish
  cell never matches a comparing operator. `equals` compares the whole displayed string. (Under
  [`externalFilter`](#host-owned-filtering-and-sorting) the local test never runs and the host
  reads `op` and `text` instead.)
- **`blank` and `notBlank` read the same displayed text**: a cell is *empty* when that text is
  empty **after trim** — `null`, `undefined`, `""`, whitespace, or a `formatValue` that
  produced nothing. So on a formatted column *is empty* means "shows
  nothing", not "holds no value"; it is the one rule a user can predict from the screen.
  `notBlank` is the exact complement — every row satisfies exactly one of the two. This is a
  different notion of empty from the options checklist's `(null)` / `(undefined)` entries, which
  are *values the data holds* and stay distinct; the two can disagree on one column by design.
- **The chips are opt-in; the operators are not.** `textFilterOps` decides what the popover
  *renders* (in the order given — a column whose server predicate has no `startsWith` can leave
  it out). Every operator **validates and matches on every text column**: a `{ op: "blank" }`
  set through `setFilters`, or restored from persistence after the column's list changed, works,
  and the popover shows that op's chip beside the column's own so the pressed chip always exists.
  `textFilterOps` on a column that is not a text filter is an error, naming the column.
- **Empty text removes the filter** — the input's text is trimmed, and Apply on a trimmed-empty
  input is Clear, exactly like the checklist's empty selection. Under *is empty* / *is not
  empty* the input is **read-only and cleared**, its placeholder reads `no text needed`, and Apply
  **applies**. It stays focusable and Enter still applies from it — `readOnly`, not `disabled`,
  for exactly those two reasons. The popover carries `avg-text-filter-text-unused` in that state.
- **The chip** reads `Name: contains smith`, the operator spelled as the popover chip is
  labelled (`starts with`, not `startsWith`); a text-free operator is the word alone —
  `Email: is empty`. Your own word instead: [`filterLabel`](#the-filter-bar).
- **Keyboard**: Alt+↓ opens the popover with the caret in the input (stretched to the popover's
  width); the operators are chips under it carrying radio semantics — arrow keys cycle them in
  DOM order (the popover widens to fit five on one row); **Enter applies**.
- The needle is lowercased once per filter pass, never once per row, and never written into the
  value — `getFilters()` hands back exactly `{ op, text }` as typed, or exactly `{ op }`.

`endsWith`, negation, regex and ranges are deliberately not here; a range is the worked example
under [a filter type of your own](#columnfilter--a-filter-type-of-your-own).

### `column.filter` — a filter type of your own

A date range, a number range, a slider, a tag picker. You write the body of the popover; the grid
draws the panel around it, the Apply and Clear buttons, the chip, and the persistence.

```js
const dateRangeFilter = {
    name: "dateRange",
    create: (ctx) => {                       // the popover body
        const el = document.createElement("div");
        el.innerHTML = `<input type="date" data-from><input type="date" data-to>`;
        return {
            element: el,
            getValue: () => ({
                from: el.querySelector("[data-from]").value,
                to: el.querySelector("[data-to]").value,
            }),
        };
    },
    label: (value) => `${value.from || "…"} – ${value.to || "…"}`,   // the chip's text
    match: (value, row, column) => {                                 // keep the row?
        const v = row[column.key];
        return (!value.from || v >= value.from) && (!value.to || v <= value.to);
    },
};

AVGrid.create(el, {
    rows,
    columns: [{ key: "created", filter: dateRangeFilter }],
    filterBar: true,
});
```

**No registration call.** The definition is an object on the column; reuse across columns is a
shared `const`. There is no order of calls to get right, which is the same rule as everything else
in this API.

```ts
interface FilterDefinition<R = any> {
    name: string;                                          // stored as the filter's `type`
    create: (ctx: FilterBodyContext<R>) => FilterBody;
    label: (value: any, column: Column<R>) => string;
    match?: (value: any, row: R, column: Column<R>) => boolean;
    // ^ optional in the type only for `externalFilter: true`, where the row test never runs.
    //   Required — enforced at create(), naming the column — everywhere else.
    serialize?: (value: any) => any;                       // only if the value is not JSON
    deserialize?: (stored: any) => any;
}

interface FilterBody {
    element: HTMLElement;
    getValue: () => any;      // read when Apply is pressed; nullish removes the filter
    focus?: () => void;       // default: the first control in `element`
    destroy?: () => void;     // called every way the popover closes
}

interface FilterBodyContext<R = any> {
    column: Column<R>;
    value: any;               // the applied value, or undefined the first time
    filter: Filter;           // the whole applied filter, normalized
    apply: (value: any) => void;   // apply and close — for a body with its own Enter
    close: () => void;             // close without applying
}
```

What the grid does, so the snippet above is the whole filter:

- **The funnel** on that column opens your body instead of the checklist. `filterType: null` still
  takes the funnel off; `disableFiltering` still takes them all off.
- **Apply and Clear.** Apply reads `getValue()`; Clear applies nothing. A **nullish value removes
  the filter**, so Apply with an empty body is Clear — the same rule as an empty checklist.
- **The chip**, reading `label(value, column)`, reopening your body anchored to itself, removing
  the filter from its ✕.
- **Persistence**, if `persistFilters` is on, and the cascade: an `"options"` filter on another
  column offers only the values your filter leaves reachable.
- **Teardown.** `destroy()` is called when the popover closes, however it closes.

⚠ **`match` runs once per row, on every filter pass.** Do the parsing in `getValue` and put the
result in the value:

```js
getValue: () => ({
    from: fromInput.value,                    // for the chip and for storage
    fromMs: Date.parse(fromInput.value),      // parsed once, here
    toMs: Date.parse(toInput.value),
}),
match: (v, row) => row.created >= v.fromMs && row.created <= v.toMs,   // two comparisons
```

On 100,000 rows a `match` written this way costs less than the built-in checklist's test; the same filter
parsing its bounds inside `match` takes fifty times as long.

**Persistence is JSON**, and what comes back is what `JSON.parse` gives: a `Date` in the value is text
again. Add `serialize` / `deserialize` when that is not enough — a `Date`, a `RegExp`, a `Map`. A stored filter whose column no longer
has that definition is **dropped with a warning** rather than silently filtering nothing.

A definition missing `name`, `create`, `label` or `match` throws from `create()`, naming the column
and the field.

### `onGetOptions` — supply the options yourself

```ts
type GetFilterOptions<R> = (
    columns: Column<R>[],
    filters: Filter[],      // the *other* applied filters, never this column's own
    columnKey: string,
    search?: string,        // what the user has typed into the popover's search box
) => DisplayOption[] | Promise<DisplayOption[]>;
```

```js
onGetOptions: async (columns, filters, columnKey, search) =>
    (await fetch(`/values/${columnKey}?q=${search ?? ""}`)).json(),
```

The list says *loading…* until the promise resolves. While it asks again for a search, it keeps the
options it has, narrowed to the text, and a response overtaken by a newer one is discarded. Ignore
`search` and the list narrows the returned options itself. A call that throws, rejects or returns no
array is logged and leaves an empty list.

```ts
interface DisplayOption<T = any> { value: T; label: string; italic?: boolean; count?: number }
```

An option's optional `count` is displayed at the right of its checklist row. [`defaultFilterOptions()`](#helpers) makes the built-in list, with counts when asked.

**A cell with several values** — tags, assignees — gives them to the checklist with
`filterValues: (row) => row.tags`. A row passes when **any** of them is selected. Only the checklist reads
it; display, copy, sort and search use the ordinary value of the column.

### Host-owned filtering and sorting

For rows that arrive already filtered and sorted — usually by a server, over a dataset too large
to load. The grid keeps its whole filter and sort UI; the host owns the round trip:

```js
AVGrid.create(el, {
    rows,                                  // one server-filtered, server-sorted page
    externalFilter: true,                  // don't test rows against `filters`
    externalSort: true,                    // don't reorder rows
    filterBar: true,
    onFiltersChange: (filters) => reload({ filters }),   // the round trip is the host's
    onSortChange: (sort) => reload({ sort }),
    onGetOptions: async (columns, filters, columnKey, search) =>
        (await fetch(`/values/${columnKey}?q=${search ?? ""}`)).json(),
});
```

**What each flag changes — deliberately almost nothing.**

| | `externalFilter: true` | `externalSort: true` |
|---|---|---|
| **Skipped** | the `filters` test in the row pass | the reorder in the row pass |
| **Unchanged** | funnels, popovers, filter types, chips, the bar, persistence, `onFiltersChange`, `isFiltered`, `applyFilter` / `setFilters` / `clearFilters` | header arrows, position numbers, `aria-sort`, the click and Ctrl/Cmd+click gestures, `multiSort`, `onSortChange`, `getSort` / `setSort` |
| **Unused by the grid** | `FilterDefinition.match` | `Column.sortValue`, `Column.rowCompare` |

The two are independent — a grid may sort a loaded page locally while filtering server-side, and
the other way around. Both are ordinary options: toggle either with `setOptions()` and the row
pipeline re-runs; both reach the React wrapper as plain props.

**Pass `onGetOptions` with `externalFilter`.** The built-in checklist offers the distinct values
of the *loaded* rows — and a server-filtered page has every filter, **including the column's
own**, already baked in. The cascade's usual rule (a column's own filter is excluded, so unticked
values stay offered) cannot work when the exclusion already happened on the server: the checklist
can only offer values that currently pass, so it can narrow a filter but never re-widen one. Only
the host has seen the full value set. Not enforced — a boolean column's two page-derived values
are still correct — but it is the confusing case this option exists to remove.

**`FilterDefinition.match` may be omitted** while `externalFilter` is on — the row test never
runs, and `match: () => true` on every column would be noise. It stays required otherwise, checked
at `create()` with an error naming the column; turning `externalFilter` *off* with `setOptions()`
re-checks, so a definition accepted without one can never be left silently keeping every row.

**There is no `externalSearch`, on purpose.** `searchString` is a local row search by definition
and keeps filtering the loaded page. A host searching server-side already has the right tool:
pass its words to [`highlightString`](#search-highlighting), which marks matches and filters
nothing.

### Persistence

```js
AVGrid.create(el, { rows, persistFilters: { name: "orders" } });
```

Stored under `Filters-${name}`. **Passing the object is the consent** — nothing is written
otherwise, and there is no default-on form. Stored filters take precedence over the `filters`
option, which stays the default for a first visit. What is stored includes the values filtered by. A value of the
checklist comes back with the type it had: a `Date`
as a `Date`, text that looks like a date as text, and a `NaN` or a `bigint` too. (Filters stored by 2.15.1 or earlier do not say
which it was, so the column's rows decide; with no rows yet at `create()`, such a filter is dropped
with a warning.)

```ts
interface PersistFiltersOptions {
    name: string;
    storage?: FilterStorage;   // defaults to localStorage
}

interface FilterStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}
```

`localStorage` and `sessionStorage` both satisfy `FilterStorage` structurally, so
`persistFilters: { name: "orders", storage: sessionStorage }` needs nothing implemented.

Exported for hosts that want to manage the store directly: `filtersStorageKey`,
`hasStoredFilters`, `readStoredFilters`, `writeStoredFilters`, `reviveFilters`,
`FILTERS_CONFIG_VERSION`.

---

## The filter bar

Applied filters shown as removable chips. A chip reads `Status: open,pending (+3)`; clicking its
body reopens the popover **anchored to the chip**, its ✕ removes that filter, and the ✕ at the
right end removes them all. **The bar takes no space at all until something is filtered.**

Pass `pinned: ["status", "team"]` to `AVGrid.createFilterBar` to keep those columns' chips first,
in the order given. A pinned column with no active filter shows an inactive chip with its title
only; clicking it opens its filter, including when the column is hidden. Removing the filter or
using remove-all keeps the chip inactive. Unknown column keys are ignored. `bar.setPinned(keys)`
changes the list later. The remove-all button hides when no filter is applied.

Two ways to mount one, both making the same object:

```js
// Directly above the grid
const grid = AVGrid.create("#host", { rows, filterBar: true });
grid.getFilterBar();

// Or anywhere else — a toolbar, a panel of its own
const bar = AVGrid.createFilterBar("#toolbar", { grid });
bar.element;     // the root; append it wherever
bar.refresh();   // redraw from the grid's current filters
bar.destroy();   // yours to destroy — grid.destroy() does not own this one

// Chips only — for a toolbar that has its own clear control
AVGrid.createFilterBar("#toolbar", { grid, clearButton: false });
```

A grid can have any number of bars watching it, mounted either way; they all show the same filters
and any of them can edit them.

**Your word on a chip — `filterLabel`.** The built-in chip text is `contains smith` for a text
filter, `open,pending (+3)` for a checklist, and a custom definition's own `label`. To say it
differently — a localized *is empty*, a domain word for a value — give the grid one callback:

```js
AVGrid.create(el, {
    rows, columns, filterBar: true,
    filterLabel: (filter, column, defaultText) => {
        if (filter.type === "text" && filter.value?.op === "blank") return "no address on file";
        return undefined;                       // undefined → the built-in text
    },
});
```

It runs for every applied filter, whatever its type, *after* a definition's `label` (which it
receives as `defaultText`), so one callback covers the whole bar. `undefined` keeps the default,
so you override one case and inherit the rest. The result is not truncated — you chose it — and
it is the chip's tooltip too. `describeFilter()` honours it, so chips you draw yourself agree
with the bar. A throw is caught, warned once naming the column, and the default text shows. It
names the **bar** chip only; the operator chips inside the text popover keep their labels.

`filterBar` belongs to `create()`, because the grid wraps itself in a flex column to make room.
`setOptions({ filterBar: false })` takes the bar away, and `true` puts it back on a grid that was created
with one.

### A bar of your own

When the built-in bar's markup is not enough — chips interleaved with your own controls, your own
chip design — skip it and render chips yourself. Everything a chip does is a public call, and
`describeFilter()` hands you the exact strings the built-in chip would show, so the two can never
disagree:

```js
const grid = AVGrid.create("#host", { rows, onFiltersChange: renderChips });

function renderChips(filters) {
    toolbar.replaceChildren(
        ...filters.map((f) => {
            const { name, values, title } = grid.describeFilter(f);
            const chip = document.createElement("span");
            chip.title = title;                                     // the full value list
            chip.textContent = `${name}: ${values}`;                // e.g. `Status: open,pending (+3)`
            chip.onclick = () => grid.showFilterPopover(f.columnKey, { anchor: chip });
            // and a ✕ calling grid.removeFilter(f.columnKey)
            return chip;
        }),
    );
}
myClearButton.onclick = () => grid.clearFilters();
```

| Piece of a chip | The call |
|---|---|
| Its text and tooltip | `grid.describeFilter(filter)` → `{ name, values, title }` — with your `filterLabel` applied, if you gave one |
| Clicking its body | `grid.showFilterPopover(filter.columnKey, { anchor: chipElement })` |
| Its ✕ | `grid.removeFilter(filter.columnKey)` |
| The remove-all ✕ | `grid.clearFilters()` |
| Knowing when to redraw | `onFiltersChange` — fired for every source: the API, a funnel, any bar |

---

## The context menu

Right-click gives Copy, Copy as… (With Headers / JSON / Formatted HTML Table), Paste, and
Insert / Add / Delete for both rows and columns — each label counting what the selection actually
covers, and a header getting the two column items instead.

Three hooks, in order of how much they take over:

```js
// 1. Add items above the built-in ones
getContextMenuItems: (e) => [
    { label: `Open ${e.rowKey}`, onClick: () => open(e.row) },
],

// 2. Draw the menu yourself, with the items the grid would have shown
onGridContextMenu: (e, items) => myMenu.show(e.x, e.y, items),

// 3. Hand the gesture back to the browser
disableContextMenu: true,
```

`onGridContextMenu` receives the point in viewport coordinates — exactly what
`showMenu({ anchor: { x, y } })` wants — and the items **already filtered to the ones that
apply**. Each item's `onClick` does the work; nothing else is needed to make them behave. It
suppresses the grid's menu *and* the browser's; `disableContextMenu` is how you get the platform
menu back.

The grid never shows its menu over an open cell editor either way — a user editing text wants
Cut / Paste / Spelling, which only the platform can offer.

```ts
interface GridContextMenuEvent<R = any> {
    x: number;
    y: number;
    target: "cell" | "header" | "grid";
    column?: Column<R>;
    row?: R;
    rowKey?: string;
    rowIndex?: number;      // display indices, counting data rows
    colIndex?: number;
    readonly selection?: GridSelection<R>;   // a getter — see below
    selectedCount: SelectedCount;            // rows, columns, and the top-left corner
    event: MouseEvent;
}
```

**`e.selection` is a getter**, computed at most once. Reading it on a grid with all 100,000 rows
selected copies 100,000 row references, and most menus only need `selectedCount`. Nothing built-in
reads it, which is why opening the menu over 100,000 rows costs 2.3 ms with every row selected
against 2.9 ms with one.

```ts
interface MenuItem {
    label: string;
    onClick?: () => void;
    icon?: Node | string;      // a node, or a string inserted as markup
    disabled?: boolean;        // shown but not pickable
    invisible?: boolean;       // left out entirely
    startGroup?: boolean;      // separator above
    hotKey?: string;           // right-aligned hint, e.g. "(Ctrl+C)". Binds nothing.
    selected?: boolean;        // checked, and highlighted when the menu opens
    minor?: boolean;           // dimmed
    id?: string;               // stable identity; the built-in items all carry one
    items?: MenuItem[];        // submenu
}
```

`MenuItem` is Persephone's own shape, so a host that already builds these can hand the same array
to either menu.

### The built-in item ids

Every item the grid builds carries a stable `id`. Match on it rather than on the label: the labels
count and pluralise what the selection covers (`Insert 3 rows`), and they are the part a host may
want to translate.

| Item | `id` |
|---|---|
| Insert column *(header right-click)* | `avg-insert-column` |
| Delete column *(header right-click)* | `avg-delete-column` |
| Copy | `avg-copy` |
| Copy as… | `avg-copy-as` |
| ↳ With Headers | `avg-copy-as-headers` |
| ↳ JSON | `avg-copy-as-json` |
| ↳ Formatted (HTML Table) | `avg-copy-as-html` |
| Paste | `avg-paste` |
| Insert *n* rows | `avg-insert-rows` |
| Add *n* rows | `avg-add-rows` |
| Delete *n* rows | `avg-delete-rows` |
| Insert *n* columns | `avg-insert-columns` |
| Add *n* columns | `avg-add-columns` |
| Delete *n* columns | `avg-delete-columns` |

**These are a stable contract** — they will not be renamed without a major version.

**`menuIcons` puts your own icons on them**, in the grid's menu and in the items `onGridContextMenu`
receives:

```js
AVGrid.create(el, {
    rows,
    menuIcons: { "avg-copy": copySvg, "avg-delete-rows": trashElement, "avg-paste": undefined },
});
```

A string of markup or a `Node`, as `icon` always is. `undefined` takes the icon away, an id you leave out
keeps the grid's, and one that no item has does nothing. Your own items have their own `icon`, so they are
not looked up. A menu that takes icon *components* still sets them by id in `onGridContextMenu`.

The `avg-` prefix is deliberate. Host items from `getContextMenuItems` are prepended into the same
array and `id` is what the menu uses for keyboard navigation, so a collision between a host id and
a built-in one would be a real bug — and `item.id?.startsWith("avg-")` is how you tell the
library's own items from yours.

---

## Keyboard reference

### Navigation

| Key | Does |
|---|---|
| `←` `→` `↑` `↓` | Move one cell |
| `Ctrl+↑` / `Ctrl+↓` | One viewport |
| `Ctrl+←` / `Ctrl+→` | First / last column |
| `PageUp` / `PageDown` | One viewport |
| `Home` / `End` | First / last row |
| `Ctrl+Home` / `Ctrl+End` | First / last cell |
| `Tab` / `Shift+Tab` | Next / previous cell, going on into the next row. From the last cell, and with `Shift` from the first, it leaves the grid |
| `Shift+` any of the above (not `Tab`) | Extend the range selection |
| `Ctrl+A` | Select every cell, leaving out the checkbox and other `isStatusColumn` columns |
| `Alt+↓` | Open the focused column's filter popover, anchored at its header — the Excel gesture |
| `→` / `←` on a tree cell | With `onTreeToggle`: expand a collapsed folder / collapse an expanded one. Otherwise, and on a leaf, move one cell as usual — see [Tree column](#tree-column--treecolumn) |
| Menu key (`≣`) | Open the context menu at the focused cell — the browser fires `contextmenu` on the focused element, and the grid resolves that to the focus |

`↓` on the last row, `Tab` off the last cell, and `Ctrl+→` off the last column each grow the grid
by one, when the matching `can*` option is on.

On a Mac, `Cmd` does what `Ctrl` does in all of these tables.

#### Leaving the grid with Tab

The grid is one stop in the tab order of the page, and `Tab` walks through its cells. Where there is no
next cell the key is left to the browser, which goes on to the next control:

- **`Tab` in the last cell** of the last row, and **`Shift+Tab` in the first cell** of the first row. An open
  editor commits first. `Ctrl+End`, `Tab` is the short way out of a long grid.
- **With `canAddRows`, `Tab` in the last cell adds a row instead**, so a table is filled in row by row
  without the mouse. From the end of a new row that nothing was typed into it leaves, and takes that row
  back.
- **`Shift+Tab` when no cell is focused yet**: the grid is passed by. `Tab` goes to the first cell.

What is focusable inside the grid, a link that a `render` hook drew for example, comes next in the tab
order after the last cell. Give it `tabindex="-1"` if it should not.

A page that is nothing but the grid can keep the key inside with `tabWraps: true`: `Tab` in the last cell
then goes to the first column of the same row, and `Shift+Tab` in the first one to the last column. The
event of a `Tab` that leaves is not prevented and does bubble, so a dialog can keep the focus inside
itself.

`Ctrl+Tab` and `Alt+Tab` are never the grid's.

**Sorting has no keyboard binding.** A header click is the only built-in gesture — with
`multiSort: true`, Ctrl+click (Cmd+click on macOS) appends a sort level, but that is a pointer
gesture too. A keyboard-first consumer sorts through its own UI and `grid.setSort()`. Named as a
known gap in
[capabilities.md](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/capabilities.md#accessibility--what-conformance-we-claim), not hidden.

### Editing

| Key | Does |
|---|---|
| `Enter` / `F2` | Open the editor, value selected |
| any printable key | Open the editor with that character. A key that goes to an input method opens it empty, and the text is composed there |
| `Space` | Toggle a boolean column — or open its `editor`, if it has one |
| `Enter` (boolean) | Toggle the selection to the focused cell's opposite |
| `Escape` | Cancel |
| `Enter` / `Tab` / `↑` / `↓` (in the editor) | Commit, then move |
| `←` / `→` / `Home` / `End` (in the editor) | Move the caret; the grid does not act |
| `↓` / `↑` (in the options editor) | Move the list's highlight; the text is not rewritten. With `freeText`, `↑` from the first suggestion goes back to the typed text |
| `PageDown` / `PageUp` (in the options editor) | Move the highlight a page |
| `Enter` (in the options editor) | Commit **without moving** — see [`options`](#options-1) for what is committed |
| `Tab` / `Shift+Tab` (in the options editor) | Commit, then move |
| `Escape` (in the options editor) | Cancel — and only that: an enclosing modal `<dialog>` stays open |
| `Escape` / `Tab` (in a custom `editor`) | Cancel / commit-and-move, bound by the grid unless the editor calls `preventDefault()` |
| `Delete` | Clear every editable cell in the selection. A cleared number is `null`, not `0` — see [`validate`](#validate) |

**While an input method (IME) composes text, every key is its own.** `Enter` accepts the candidate and
does not commit the cell, and the same holds for `Tab`, `Escape` and the arrows, in the editors, the
filter popovers and the menus. The composition also survives when the row under the editor moves, in
browsers that have `moveBefore` (Chromium 133 and later). An editor of your own should ignore keys with
`event.isComposing`; for `Tab` and `Escape` the grid already does. One limit: some systems switch the
input method off while no text field has the focus, and then the *first* letter typed on a focused cell
arrives as a plain one. `Enter` or `F2` opens the editor first.

### Clipboard

| Key | Does |
|---|---|
| `Ctrl+C` | Copy the selection as TSV |
| `Ctrl+Shift+C` | Copy with a header row |
| `Ctrl+V` | Paste into the selection |
| `Ctrl+X` | Copy, then clear (editable grids) |

### Structure

| Key | Does |
|---|---|
| `Ctrl+Insert` | Insert blank rows above the selection, as many as it covers |
| `Ctrl+Shift+Insert` | Insert blank columns before the selection |
| `Ctrl+Delete` | Delete the rows the selection covers |
| `Ctrl+Shift+Delete` | Delete the columns the selection covers |

`Numpad0` and `NumpadDecimal` stand in for `Insert` and `Delete` when NumLock is off, as they do
everywhere else.

---

## Theming

**Setting a custom property re-tints the grid with no JavaScript and no repaint** — the browser
does it, and nothing in the library reads a colour. A theme change costs **zero** paints.

### Which property, and where — read this first

Four elements define the whole `--avg-*` block **on themselves**, each from its `--p-*`
counterpart with a neutral fallback: the grid root (`[data-type="render-grid"].avg-grid`), a
popover (`.avg-popover`), a virtual list (`.avg-list`) and the filter bar (`.avg-filter-bar`).
They have to — a popover is mounted outside the grid (on `document.body`, or inside the open
`<dialog>` the grid is in — see [Where a popover mounts](#where-a-popover-mounts--and-a-grid-inside-a-dialog))
and a filter bar can be mounted anywhere, so neither can rely on inheriting from a grid. The consequence is the one rule worth knowing:

| Where you set it | Effect |
|---|---|
| `--p-*` on any ancestor (`:root`, `body`, a wrapper) | **Reaches everything** — the grid, its popovers, its dropdown, its filter bar. This is how you theme a page. |
| `--avg-*` on any ancestor | **Does nothing.** The element's own definition shadows it. |
| `--avg-*` on the element itself | **Wins.** This is how you make one grid differ. |

```css
/* Theme the page. Every --avg-* token falls back to one of these. */
:root {
    --p-accent: #d83b01;
    --p-bg: #ffffff;
    --p-text: #202020;
    --p-bg-dark: #f3f2f1;      /* the header band and the filter bar */
    --p-border-light: #e5e5e5; /* the cell lines */
}
```

```js
// Make one grid deviate. On the grid root, not on the host — the host is an ancestor.
grid.element.style.setProperty("--avg-header-bg", "#1d7a4f");
```

```css
/* The same from a stylesheet. The library's own selector has the weight of two classes and comes
   first in the document, so two of yours win. */
.my-page .avg-grid { --avg-header-bg: #1d7a4f; }
```

Every token falls back to its Persephone `--p-*` equivalent where one exists, then to a neutral
light default — so the grid looks deliberate on a bare HTML page and matches the app on a board.

| Token | Falls back to | Then |
|---|---|---|
| `--avg-font-family` | `--p-font-family` | a system stack |
| `--avg-font-size` | `--p-font-base` | `13px` |
| `--avg-text` | `--p-text` | `#202020` |
| `--avg-text-muted` | `--p-text-muted` | `#767676` |
| `--avg-bg` | `--p-bg` | `#ffffff` |
| `--avg-accent` | `--p-accent` | `#0078d4` |
| `--avg-border-color` | — | 22% of `--avg-text`. Popover edges, button borders, menu separators, the resize grip. |
| `--avg-grid-line` | `--p-border-light` | 11% of `--avg-text`. The cell lines — texture between values, deliberately weaker than `--avg-border-color`. |
| `--avg-header-bg` | `--p-bg-dark` | 7% of `--avg-text` over `--avg-bg`. The header band and the filter bar: chrome, so *darker* than the grid in a dark theme. |
| `--avg-header-text` | — | `--avg-text` |
| `--avg-cell-bg` / `--avg-cell-text` | — | `--avg-bg` / `--avg-text` |
| `--avg-hover-bg` | — | 6% of `--avg-text` |
| `--avg-selection-bg` | — | 18% of `--avg-accent` |
| `--avg-selection-border` | — | `--avg-accent` |
| `--avg-selection-border-blurred` | `--p-selection-border-blurred` | 35% of `--avg-text` over `--avg-bg`. The selection outline while the grid does not have focus — close to the background so it never reads as the focused accent. |
| `--avg-search-match` | — | `--avg-accent`. A matched search word. Its own token because it is the one place the accent lands on *text*. |
| `--avg-menu-selection-bg` | `--p-selection-bg` | `--avg-accent`. A menu row is *picked*, so it takes the full selection colour, not the tint a checklist wants. |
| `--avg-menu-selection-text` | `--p-selection-text` | `#ffffff` |
| `--avg-button-primary-bg` | `--p-selection-bg` | `--avg-accent`. The Apply button of a filter popover. |
| `--avg-button-primary-text` | `--p-selection-text` | `--avg-bg` |
| `--avg-cell-padding-x` | — | `4px` |

The [tree gutter](#tree-column--treecolumn) has four more, which nothing defines until you do:
`--avg-tree-indent`, `--avg-tree-guide`, `--avg-tree-chevron` and `--avg-tree-spinner`. Being undefined,
they can be set on an ancestor too.

A token whose fallback column says "—" has no `--p-*` counterpart, so it can only be set on the
element itself — which also means it is derived from the others and usually needs no setting at
all.

### On a Persephone board

Nothing to wire up. The `--p-*` contract is read directly, so a board's own theme — including a
live theme switch — reaches the grid with no code:

```js
const grid = AVGrid.create("#host", { rows });
// persephone.onThemeChange fires; the grid re-tints itself. No repaint, no callback needed.
```

---

## Scrolling and the scrollbars

Nothing here needs configuring; it is documented because the DOM is not the shape you would
guess, and a test that drives scrolling has to know which element to move.

**The grid draws its own scrollbars.** The viewport holding the cells scrolls normally — the
wheel, the trackpad and touch all reach it, and the browser animates them as it does anywhere
else — but its own scrollbar is hidden. What you see and drag at the right and bottom edges are
two **empty strips**, each holding a single spacer sized to the full content and no cells at all.
Dragging one moves the viewport.

A drag of the scrollbar can cross thousands of rows in one frame, which no `overscanRow` covers. The strip
is what the grid can move together with the cells, in one task, so nothing blank is shown.

**What this means for a host:**

- **To scroll the grid from a test or a script, move the strip**, not the viewport — or better,
  call `scrollToRow` / `scrollToCell`, which are unaffected. Writing the viewport's `scrollTop`
  directly still works and still repaints, since it remains a real scroller.
- **The thumb trails the rows by one frame.**
- **Space is reserved the way the platform reserves it.** Where scrollbars take room from
  content, the strips take exactly the room the native bar would have; where the platform uses
  overlay scrollbars that take no room, the strips float over the content edge in the same way.

## DOM contract

Useful for host CSS and for driving the grid from a test. **Class names and `data-*` attributes
are part of the public surface; the DOM structure is not** — cells are pooled and absolutely
positioned, and their nesting can change.

| Attribute | On |
|---|---|
| `data-type="render-grid"` | The root |
| `data-type="render-grid-scroll"` | The viewport the cells live in, classed `avg-viewport`. It is a real scroller and the wheel scrolls it, but **its own scrollbar is hidden** — the bar you see belongs to the two strips below. |
| `data-type="render-grid-scrollbar-y"` / `data-type="render-grid-scrollbar-x"` | The grid's own scrollbars, one per axis, at the right and bottom edges, classed `avg-scrollbar-y` / `avg-scrollbar-x`. Each is an **empty box holding one spacer** (`data-type="render-grid-scrollbar-spacer"`) and no cells — its only job is to carry a native scrollbar. Hidden when its axis does not overflow. See [Scrolling and the scrollbars](#scrolling-and-the-scrollbars). |
| `data-name` | The root, from the `name` option |
| `data-type="header-cell"` | A header cell |
| `data-type="data-cell"` | A data cell |
| `data-type="footer-cell"` | A footer-row cell (`footerRows`), carrying `avg-footer-cell`. It has **no `data-row`** — a footer cell stands for no data coordinate, which is what keeps every interaction away from it — and `data-footer-row` is its index into `footerRows`. |
| `data-row` | Row index. A header cell carries `0`; a data cell carries its **data** row index, so data row 0 also reads `0` — `data-type` is what tells them apart. |
| `data-col` | Column index — into the **visible** columns, i.e. `columns` with `hidden` ones dropped. `getColumns()` returns the full array, so the two disagree the moment a column is hidden: map a cell back to its column by `data-column-key`, not by indexing `getColumns()` with this. It is **not renumbered inside a pinned band**: a pinned cell's index is its real one. |
| `data-column-key` | The column's `key` |
| `data-sort="asc" \| "desc"` | A sorted header cell. `aria-sort="ascending" \| "descending"` rides on the **primary** sorted column only; with `multiSort` and 2+ sorted columns, each sorted header holds its position number in an `avg-sort-pos` span |
| `data-type="group-row"` / `data-type="group-cell"` | The column-group band and its cells (`Column.group`) — overlay divs above the header row, classed `avg-group-cell`, each carrying `data-group` with its label. `aria-hidden`, not pooled, and **no** `data-row` / `data-col`: a group cell stands for a span, not a coordinate |
| `role` / `aria-*` | The root is `role="grid"` with live `aria-rowcount` / `aria-colcount` and `aria-multiselectable`; header cells `role="columnheader"` + `aria-colindex`; data and footer cells `role="gridcell"` + 1-based `aria-rowindex` / `aria-colindex` (the header is row 1). **`aria-activedescendant`** on the root names the focused cell while it is rendered; that cell, and no other, has an `id`, which changes with every move — do not select by it. There are deliberately **no row elements**, so this is grid semantics with sort state exposed, not a fully conformant ARIA grid — see [capabilities.md](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/capabilities.md#accessibility--what-conformance-we-claim). |
| `data-resizable` | A header cell |
| `data-pinned="left" \| "right"` | A pinned column's header cell. On `"right"`, the resize grip moves to the cell's left edge. |
| `data-type="filter-button"` | The funnel inside a header cell |
| `data-type="cell-editor"` | The open editor. For an `options` column it is a `div.avg-cell-select` holding **`input.avg-cell-select-input`** (the text, `role="combobox"` with `aria-expanded`, `aria-controls`, `aria-activedescendant` and, in strict mode with no match, `aria-invalid="true"`) and the `avg-cell-select-caret` span; `data-free-text` is present with `freeText`. Its list is a popover classed `avg-cell-select-popover` with **no `.avg-list-search`**; the list body is `role="listbox"` and each row `role="option"` with an `id` and `aria-selected`. |
| `.avg-filter-chip-body`, `.avg-filter-popover`, `.avg-menu` | A chip's body is `role="button"` in the tab order, with `aria-expanded`. The filter popover is a `role="dialog"` named after its column. A menu is `role="menu"` with `role="menuitem"` rows (`menuitemcheckbox` for a `selected` one). |
| `data-part="tree-indent"` / `data-part="tree-chevron"` | The tree gutter's guides and chevron slot inside a `treeColumn` cell (classed `avg-tree-cell`); the content follows in `avg-tree-content`. The first guide carries `data-first`; the slot is `avg-tree-chevron` (`data-expanded` when open, `data-inert` when there is no gesture), `avg-tree-stub`, or `avg-tree-busy` while `treeColumn.busy` holds. `aria-expanded` rides on the gridcell, with `aria-busy` beside it while busy. See [Tree column](#tree-column--treecolumn). |
| `data-avg-action="add-row" \| "add-column"` | The two `+` buttons |
| `data-avg-slot="content-end"` | The host's `extraElement`, which also carries `avg-extra` |
| `data-cell-borders="off"` | The root, with `cellBorders: false` |
| `data-search-highlight="background" \| "both"` | The root. Absent for the default, colour-only shape |
| `data-avg-pooled` | A cell evicted while `keepCellsAttached` is on: hidden, kept in the document, and standing for no coordinate. **It has no `data-row` / `data-col`** — they are removed on eviction and written back on re-admission, so a hidden cell can never shadow the live one at the same coordinate. Only ever present with that option. |

Cell state classes, which the four class hooks add to rather than replace: `avg-focused`,
`avg-editing`, `avg-in-selection` (plus `-top` / `-right` / `-bottom` / `-left` for the edges),
`avg-row-hovered`, `avg-row-selected`, `avg-align-center`, `avg-align-right`.

A text cell's content lives in one `avg-cell-text` span — **both** the plain and the matched
shape, so the two lay out identically. It carries the cell's truncation: `text-overflow` needs a
block container and the cell itself is `inline-flex`, where a bare text node becomes an anonymous
flex item that cannot be styled, so the ellipsis lives on this wrapper. It is also what keeps the
spaces either side of a mark, since flex discards whitespace *between* items. A boolean cell and a
cell filled by a column's `render` hook have **no** wrapper — so **a `render` column that returns
text can emit `<span class="avg-cell-text">…</span>` itself to get the same ellipsis**, and one
that draws a graphic simply does not. Inside the wrapper, `avg-search-match` wraps each matched
search word; a cell with no match has no mark and holds a bare text node. On a header cell's
funnel: `avg-column-filtered` when that column is filtered, `avg-filter-open` while its popover
is up.

Root-level classes worth knowing: `avg-grid` (the root), `avg-grid-wrap` (the flex column a
`filterBar` grid lives in), `avg-header-cell`, `avg-data-cell`, `avg-filter-bar`, `avg-popover`,
`avg-menu`, `avg-list`.

The shell inside the root is classed too, for the styling the `--avg-*` tokens do not cover:

| Class | The element |
|---|---|
| `avg-viewport` | The scrolling element. **The place for scrollbar styling** — `.avg-grid .avg-viewport::-webkit-scrollbar { … }` — and for `scrollbar-width` / `scrollbar-color`. |
| `avg-cells-area` | The sized canvas the pooled cells position themselves in. |
| `avg-sticky-top` | The band the header row lives in — a background or `box-shadow` here styles the whole header, not cell by cell. |
| `avg-sticky-bottom` / `-left` / `-right`, `avg-sticky-top-left` / `-top-right` / `-bottom-left` / `-bottom-right` | The other sticky bands and corners. Empty unless something is frozen on that edge: the checkbox column and `pinned: "left"` cells sit in `avg-sticky-left`, `pinned: "right"` cells in `avg-sticky-right` — and pinned columns' **header** cells in the matching top corner. |

These are containers, not cells: put backgrounds, borders and scrollbar styling on them, but leave
`position`, `overflow` and `transform` alone — the virtualization owns those. Inside a filter popover: `avg-filter-content` (either body),
`avg-filter-buttons` (the Apply / Clear row), and for a `column.filter`,
`avg-custom-filter-content` on the panel with `avg-custom-filter-body` around the element your
`create()` returned. On a `"text"` filter's body, `avg-text-filter-text-unused` is present while a
text-free operator (*is empty* / *is not empty*) is pressed — the input is then read-only and
empty, and this is the hook to dress that state.

### Where a popover mounts — and a grid inside a `<dialog>`

Everything the grid opens *over* itself — the context menu, a header funnel's filter popover, a
filter-bar chip's editor, the cell dropdown — is mounted outside the grid's own DOM, because a
panel inside a scrolling, pooled, `overflow: hidden` viewport would be clipped by it.

**It mounts into the nearest open `<dialog>` above whatever it is anchored to, and onto
`document.body` when there is none.** Nothing is asked of the host and there is no option: the
grid works the same on an ordinary page and inside a modal dialog.

The dialog case is the reason the rule is not simply *the body*. `dialog.showModal()` moves the
dialog into the browser's **top layer** and makes the rest of the document **inert** — not
hit-testable, and painted beneath the `::backdrop`. A menu on the body under an open modal dialog
is therefore built correctly and is then invisible and unclickable, with no error to say so. So the popover follows the grid into the dialog:
[`examples/16-dialog.html`](https://github.com/andriy-viyatyk/av-grid/blob/main/examples/16-dialog.html).

Two consequences worth knowing:

- **Escape closes the popover, not the dialog.** The popover handles Escape in the capture phase
  and calls `preventDefault()`, which suppresses the dialog's own `cancel`. A second Escape, with
  no popover open, closes the dialog as usual.
- **A `transform` on the dialog moves the popover.** A popover is `position: fixed`, so it is
  normally positioned against the viewport and is not clipped by an ancestor's `overflow: hidden`
  — which is what lets it live inside a dialog shell at all. But `transform`, `filter`,
  `perspective`, `backdrop-filter`, `will-change` or `contain` on the dialog, or on anything
  between it and the popover, makes *that* element the containing block for its fixed descendants:
  the coordinates stop meaning viewport coordinates and `overflow: hidden` starts clipping. This is
  a property of fixed positioning rather than of the grid, and the usual way to meet it is a dialog
  animated open with a transform — animate `opacity`, or drop the transform when the animation ends.

### Rows pinned to the bottom — `footerRows`

```js
AVGrid.create(el, {
    rows,
    columns,
    footerRows: [{ label: "Total", spend: 4_812_500, members: 71_475 }],
    footerRowClass: () => "grand-total",
});
grid.setOptions({ footerRows: undefined });   // and the band goes away
```

Footer rows **are rows**: the same shape as `rows`, rendered through the same columns —
`formatValue`, `displayFormat`, `align`, `render` and `cellClass` all apply unchanged, so your
number formatting is written once. They live in the `avg-sticky-bottom` band, pinned below the
scrolling rows at every scroll position, each cell carrying `avg-footer-cell` plus whatever
`footerRowClass` returns.

And they are **only rendered** — invisible to everything that treats a row as data:

- **Sorting, filtering, `searchString`** — a footer row never moves, never disappears, and is
  not a search match.
- **Row selection** — no checkbox under `selectColumn`, select-all skips it, `getSelected()`
  never names it.
- **`getVisibleRows()` / `onVisibleRowsChange` / `getState().rowCount`** — those keep meaning
  *data* rows.
- **Editing** — readonly regardless of `editable`; `startEdit` past the data rows refuses.
- **Focus, range selection and copy** — a footer cell is not a coordinate: it carries no
  `data-row`, a drag downwards stops at the last data row, and a `selectRange` reaching past
  the data is refused.
- **Add/delete-row affordances** — the footer is not "the last row" for ArrowDown off the end,
  Ctrl+Insert, or a tall paste.
- **`getRowKey`** — never called for one. Footer rows are keyed `avg-footer-<n>` internally, so
  a key reading a field your totals row does not have cannot throw.

`rowHeight` applies to footer rows and the grid's height accounts for them (`headerHeight` sizes
the header only — a footer row is as tall as a data row). With a footer the
trailing slack defaults to `0` — the band itself is what the last data row scrolls clear of —
but an explicit `whiteSpaceY` still buys room *between* the last data row and the band, which is
where an `extraElement` sits: content, slack (with the `extraElement` in it), band.

### An element after the last row

`extraElement` puts one host element into the scrolling content, after the last row: a "Load more"
footer, an empty-state line, a total.

```js
const footer = document.createElement("div");
footer.textContent = "Load more";
const grid = AVGrid.create(el, { rows, extraElement: footer, whiteSpaceY: 24 });
grid.setOptions({ extraElement: null });   // and it goes away
```

The grid **parents it and nothing else** — never inspected, cleared, restyled beyond adding
`avg-extra`, or destroyed. Listeners you bind to it survive a repaint and a scroll long enough to
evict every cell around it, because it is an overlay rather than a pooled cell. `destroy()` takes
it out of the DOM and leaves it intact, so it can be mounted somewhere else.

The library positions it, as a full-width band at the bottom of the content:

```css
.avg-grid .avg-extra { position: absolute; left: 0; right: 0; bottom: 0; }
```

One more class overrides it, and no colour, size or padding is set, because only the host knows what
the grid's background is. Keep it positioned: in normal flow it lands at the top left, behind the cells.

```css
.avg-grid .avg-extra.my-chip { left: 4px; right: auto; }
```

Two things to know rather than work around:

- **It lives in the trailing slack, which is 20 px.** Taller than that and it overlaps the last
  row at full scroll. Raise [`whiteSpaceY`](#layout) to its height to reserve the room, or give it
  an opaque background.
- **It shares that strip with the add-row button**, which sits at `bottom: 1px; left: 4px`. A
  full-width default band will sit over it; a grid that wants both positions its own element clear.

---

## Driving the grid from an agent

A test that sends events from JavaScript, or a tool that does it for you, can see bugs that are not
there. Read this before you conclude anything from a click that did nothing.

- **The grid resolves pointer gestures on `pointerdown`** — focus, range drags, the boolean checkbox —
  because a repaint between the press and the click replaces the element under the pointer. A lone
  `element.click()` reaches none of that.
- **A synthetic key cannot drive the clipboard.** `Ctrl+C` works through the browser's own `copy` event,
  which only trusted input produces. `keydown` arrives, no `copy` follows, nothing is written.

Log `e.isTrusted` and `document.hasFocus()` before you believe a result. Trusted input, such as a browser
driver sends, has neither problem.

### Prefer the API

Almost everything worth asserting is reachable without synthesising an event at all, and this is
the path to reach for first:

```js
grid.focusCell(10, 2);                  // move the cell focus
grid.selectRange(10, 2, 40, 5);         // a range, as after a drag
grid.startEdit(10, 2);                  // open the editor
await grid.copySelection("copy");       // the clipboard, through navigator.clipboard
grid.setSearchString("ada");
grid.setFilters([{ columnKey: "status", value: ["open"] }]);
grid.setSort({ key: "score", direction: "desc" });

grid.getState();                        // columns, viewport, focus, counts — JSON-serializable
grid.getFocus(); grid.getSelection(); grid.getSelectionText();
```

`getState().viewport.width === 0` is the answer to a grid that rendered blank, and worth checking
first whenever a selector finds no cells.

### When you do need a real gesture

Send the whole pointer sequence. `clientX` / `clientY` must be real
viewport coordinates — the grid hit-tests the point for sticky bands and for drags:

```js
const cell = document.querySelector('[data-type="data-cell"][data-row="3"][data-col="2"]');
const r = cell.getBoundingClientRect();
const o = { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 8,
            button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", isPrimary: true };

cell.dispatchEvent(new PointerEvent("pointerdown", o));           // focus + cell focus happen here
window.dispatchEvent(new PointerEvent("pointerup", { ...o, buttons: 0 }));  // window, not the cell
cell.dispatchEvent(new MouseEvent("click", o));                   // only for onCellClick
```

- **`pointerup` goes on `window`**, because that is where a range drag listens — a drag has to keep
  being heard after it leaves the grid.
- **A range drag** is `pointerdown` on the first cell, then `pointermove` on `window` with the
  coordinates of each later cell, then `pointerup`.
- **Opening an editor takes two presses** on a cold cell, one on a cell that already has the focus.
  That is the real gesture; `grid.startEdit()` is the shortcut.
- **Keyboard navigation works synthetically** — the grid's own `keydown` handler does not care
  about `isTrusted`. Dispatch on `grid.element`:
  `grid.element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" }))`.
  Only the clipboard keys need real input.
- **Give it a frame.** Paints are on `requestAnimationFrame`, so `await` a frame or two before
  reading the DOM back.

### Finding things

Cells are addressed by the [DOM contract](#dom-contract) above:
`[data-type="data-cell"][data-row="3"][data-col="2"]`, `[data-type="header-cell"]`,
`[data-type="cell-editor"]` for the open editor. Only the **visible** window exists — the grid is
virtualized, so row 99,000 has no element until you scroll to it. `data-row` on a data cell is the
data row index, not the grid row.

An accessibility snapshot shows the cells as a flat list, because there are no row elements, and it hides
every layout bug. Take a screenshot and look at it.

---

## Primitives

Built for the grid's own filter UI, exported because they are useful on their own and because the
grid's popovers are themed by the same tokens.

### `Popover`

```js
import { Popover } from "av-grid";

const popover = new Popover({ anchor: buttonEl, placement: "bottom-start" });
popover.content.append(myPanel);
const result = await popover.show();   // resolves when it closes
```

Anchors to an element or a point, flips instead of clipping, caps its height to the space
available and scrolls, dismisses on `Escape` or an outside pointerdown, and resizes by a corner
grip.

Subscribe to every popover opened by every grid with `Popover.onOpenChange`. The listener runs
after the popover root is attached (`open: true`) and after it is removed (`open: false`); each
transition is reported once. The returned function unsubscribes. A listener error is logged and
does not interrupt other listeners or the popover lifecycle.

```js
const unsubscribe = Popover.onOpenChange((root, open) => {
    hostTooltipSuppressed = open;
});
// when the host no longer needs the subscription
unsubscribe();
```

```ts
interface PopoverOptions {
    anchor: Element | { x: number; y: number };
    placement?: PopoverPlacement;      // default "bottom-start"
    offset?: [number, number];         // [cross, main]
    className?: string;
    matchAnchorWidth?: boolean;
    resizable?: boolean;
    size?: PopoverSize;
    minWidth?: number;
    minHeight?: number;
    onResize?: (size: PopoverSize) => void;
    ignoreOutside?: string;            // a selector; a pointerdown on a match does not close
    autoFocus?: boolean;               // default true
    document?: Document;
}
```

With `autoFocus` the popover gives the focus back when it closes, unless something else has it by then:
a menu item that opens a dialog, or focuses an input, keeps it there.

**Never anchor to a data cell.** Cells are pooled, so one scrolled out from under an open popover
silently re-anchors it to whatever the element became. Anchor to a header cell, a chip, or a point.

### `VirtualList`

A searchable, virtualized checklist on its own `RenderGrid` instance. 100,000 options mount in
4.4 ms with 11 rows in the DOM and scroll at 60 fps.

Its search matches all whitespace-separated words, case-insensitively and in any order. An
option may include `count` to show a right-aligned row count.

```js
import { VirtualList } from "av-grid";

const list = new VirtualList({
    items: values.map((v) => ({ value: v })),
    multiple: true,
    onChange: (values) => console.log(values),
});
host.append(list.element);
```

```ts
type VirtualListValue = string | number;
interface VirtualListItem { value: VirtualListValue; label?: string; disabled?: boolean; count?: number }

interface VirtualListOptions {
    items?: VirtualListItem[];
    selected?: readonly VirtualListValue[];
    multiple?: boolean;          // default true — checkboxes. false gives single-pick
    search?: boolean;            // default true
    searchPlaceholder?: string;
    selectAll?: boolean;         // defaults to `multiple`
    selectAllLabel?: string;
    emptyLabel?: string;
    rowHeight?: number;          // default 24
    overscanRow?: number;        // default 4
    className?: string;
    onChange?: (values: VirtualListValue[], items: VirtualListItem[]) => void;
    onActivate?: (item: VirtualListItem) => void;   // Enter, or a click in single-pick mode
    onSearch?: (text: string) => void;              // take over filtering
}
```

Methods: `setItems`, `getItems`, `getVisibleItems`, `setSelected`, `getSelected`,
`getSelectedItems`, `setSearch`, `setSearchVisible`, `setActiveIndex`, `getActiveItem`,
`moveActive`, `optionId`, `scrollToIndex`, `measure`, `focus`, `destroy`; the `searchVisible`,
`activeIndex` and `listId` getters.

`moveActive(move)` moves the highlight the way the list's own arrow keys do, for a caller whose
keys arrive elsewhere: a `VirtualListMove`, which is a number of rows, `"first"`, `"last"`, `"pageUp"` or
`"pageDown"`, clamped to the visible rows and scrolled into view; from no highlight (`setActiveIndex(-1)`) any
move lands on a row. The list is an ARIA listbox: its body carries `role="listbox"` and the id
`listId`, each row `role="option"` and the id `optionId(index)`, with `aria-selected` in a
**single-pick** list (`multiple: false`) and `aria-checked` in a checklist. `aria-activedescendant` is on
the list's own search box, or on its body when it shows none; an input of yours that drives the list
points its own at `optionId(activeIndex)`. The select-all row is a checkbox and a stop for `Tab`.

`setSearchVisible(false)` hides the search box of a list built with one and clears its text, so
no search the user cannot see keeps narrowing the rows; focus inside the list stays inside it.
The list keeps no slack below its last row, so a list sized to its rows shows them without a
scrollbar.

Set `onSearch` and the list stops matching the text itself and just reports what was typed — the
seam `onGetOptions(…, search)` needs when the options are narrowed at the source.

### `Menu` / `showMenu`

```js
import { showMenu } from "av-grid";

const picked = await showMenu({
    anchor: { x: e.clientX, y: e.clientY },
    items: [
        { label: "Copy", hotKey: "(Ctrl+C)", onClick: () => grid.copySelection() },
        { label: "More", items: [{ label: "As JSON", onClick: () => grid.copySelection("copyAsJson") }] },
    ],
});
```

Resolves with the item that was picked, or `undefined`. Prefer `showMenu()` to `new Menu(…)`: a
menu that outlives the gesture that opened it has nothing to hold on to, and the promise is the
whole contract.

Submenus open on hover or click, arrow keys navigate, and a search box appears past
`MENU_SEARCH_THRESHOLD` (20) items. `MENU_SUBMENU_DELAY_MS` is 400.

```ts
interface MenuOptions {
    anchor: Element | Point;
    items: MenuItem[];
    placement?: PopoverPlacement;   // default "bottom-start" — for a point, down and right
    offset?: [number, number];
    className?: string;
    document?: Document;
}
```

### The rest

Exported for hosts that assemble their own filter or editor UI out of the grid's parts, or draw the grid's
menu elsewhere. Each has its description in the type declarations.

| | |
|---|---|
| Filter bodies | `OptionsFilterContent`, `TextFilterContent`, `CustomFilterContent` with their `…Options` types, and `OPTIONS_FILTER_MIN_WIDTH`, `TEXT_FILTER_MIN_WIDTH`. `showFilterPopover(model, columnKey, options?)` puts one in a popover |
| Text filter operators | `TEXT_FILTER_OPS` (all five), `DEFAULT_TEXT_FILTER_OPS`, `textFilterOpLabel(op)` |
| Filter chips | `FilterBar`, `describeFilter(model, filter)`, `optionsFilterValues(filter, maxCharCount)` |
| Context menu | `gridContextMenuEvent(…)`, `gridContextMenuItems(…)`, `showGridContextMenu(…)`: what a right-click does, in three steps |
| Editors | `createDefaultEditor(ctx)`, which is `createCellSelect(ctx)` for a column with `options` and `createCellInput(ctx)` otherwise |
| Checkbox column | `SELECT_COLUMN_KEY`, `createSelectColumn(model)` |
| Buttons | `createButton`, `createIconButton` |
| Host adapters | `CALLBACK_OPTION_KEYS`, `PAINT_PATH_CALLBACK_KEYS`: which options can be a stable proxy. See [react-api.md](react-api.md#which-props-are-callbacks) |

**The models** behind `grid.model` are exported as classes and types: `AVGridModel`, `AVGridData`,
`AVGridEvents`, `ColumnsModel`, `RowsModel`, `FiltersModel`, `SortColumnModel`, `FocusModel`,
`SelectedModel`, `EditingModel`, `CopyPasteModel` and `StructureModel`. They are for a host that has to
reach past the methods above; their members are described in the type declarations alone.

---

## Helpers

Exported because the grid uses them and a host reproducing the grid's own behaviour elsewhere
should not have to reimplement them.

| Export | Does |
|---|---|
| `formatDisplayValue(value, format?)` | What a cell shows, for a `DisplayFormat`. |
| `defaultCompare(propertyKey?)` | The comparator the grid sorts by. |
| `filterRows(rows, columns, searchString?, filters?, filterColumns?)` | The whole filter pass. Returns the *same array* when nothing filters. `columns` is what the search runs over; `filterColumns` (default: `columns`) is where each filter's column is looked up — the grid passes its visible columns and its full set, so a filter on a `hidden` column still resolves to its column. |
| `columnDisplayValue(column, row)` | What a cell shows before it is made a text: `formatValue` → `displayFormat` → `row[key]`. |
| `columnDisplayText(column, row)` | The text of a cell, exactly as the grid draws it: empty for `null`, a date as the cell shows it, nothing for a zero with `hideZero`. `render` is not asked. |
| `rowsToCsvText(rows, columns, withHeaders?, tabDelimiter?)` | Rows as CSV or TSV, for a file: a `Date` without a format is written as ISO, where `Ctrl+C` writes what the cell shows. |
| `defaultValidate(column, row, value)` | The coercion applied when a column has no `validate`. |
| `gridBoolean(v)` / `falseString(v)` | The grid's truthiness for boolean columns. |
| `highlightText(text, searchString)` | Escape `text` and wrap each search word in `<span class="avg-search-match">`. For text outside the grid — a summary line, a panel. **Inside a cell use `CellContext.highlight`**, which already holds the grid's search and honours `highlightSearch: false`. |
| `defaultFilterOptions(rows, columns, filters, columnKey, search?, searchString?, filterColumns?, withCounts?)` | The checklist's options: the values of `columnKey` in the rows that pass the *other* filters and the search. `withCounts` adds the number of rows to each. |
| `searchWords(searchString)` | How the grid splits a search: lowercased, on any whitespace, empties dropped. |
| `detectColumnWidth(rows, key, headerName, options?)` | The width one column would be given, in pixels. `rows` are the raw rows, `key` the property read from each, `headerName` the label measured alongside them. `options`: `{ charWidth = 8, padding = 20, minWidth = 60, maxWidth = 300, sampleSize = 100 }`. |
| `detectColumnWidths(rows, keys, options?)` | The same for several keys at once, returning `{ [key]: width }`. Each key is its own header label. |
| `inferColumns` / `inferGetRowKey` / `inferRowKeyProperty` | What the grid infers from the rows. |
| `validateFilters(filters, columns, held?)` | The normalization `setFilters()` applies. `held` is the filters whose columns may be missing. |
| `recordsToCsv` / `csvToRecords` | Dependency-free CSV/TSV, Excel-compatible. |
| `injectStyles(document?)` / `avGridCss` / `AVGRID_STYLE_ID` | The stylesheet, if you would rather place it yourself. |
| `defaultGridColumnWidth` | 140: the width of a column with nothing to measure. The engine's own `defaultColumnWidth` is 120. |
| `Observable` / `Model` / `Subscription` / `AsyncRef` | The framework-free primitives the models are built on. |

---

## The engine

The virtualization engine under the grid is its own package, **`av-render-grid`**, released with av-grid at
the same version. av-grid re-exports it, so `import { RenderGrid, MeasuredRowGrid } from "av-grid"` works. A
host that needs only the engine (a virtualized list, a dropdown, a log view) depends on `av-render-grid`
instead, about a sixth of the size. An app that uses both gets one engine.

**Its reference is
[`packages/render-grid/docs/api.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/packages/render-grid/docs/api.md)**
(raw, for an agent: `https://raw.githubusercontent.com/andriy-viyatyk/av-grid/main/packages/render-grid/docs/api.md`).

---

## Errors and warnings

**`AVGridError`** is thrown — synchronously, from `create()` or the setter — for input the grid
cannot use at all: a container that does not resolve, `rows` that is not an array, a column with
no `key`, a sort or a filter naming a column that does not exist. The message names the option, says what was
wrong, and lists what was available. When it was an option that was refused, `error.option` is its name:

```
AVGridError: columns[2] has no `key`. Every column needs one: { key: "name", name: "Name" }.
```

**`console.warn`** is used where the grid can carry on: a *stored* filter naming a column that does
not exist, a row key that repeats, a `setOptions({ filterBar: true })` on a grid created without one, an
`options` or `onGetOptions` that fails, a `label` or `filterLabel` that throws, and any mutating call on a
destroyed grid (once per grid, not once per call).

Both are deliberate. The grid is written for an agent, and an agent's debugging loop is expensive:
a silent no-op costs far more than a loud message.

---

## Performance notes

Measured numbers are in
[`benchmark-results.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/tasks/benchmark-results.md).
What matters when *using* the grid:

- **Row keys should be cheap and stable.** `getRowKey` is called a lot. A property read is ideal;
  a `JSON.stringify` is not.
- **`formatValue` sits inside the row loop** for search and filtering. A full-text search over
  100,000 rows costs about 8.7% more with one installed — worth it for a computed column, not
  worth it for something a plain property would answer.
- **`getSelectedRows()` and `getSelection().rows` are O(rows).** Call them when you need the
  objects; use `getSelected()` or `getState().selectedCount` when you need to know how many.
- **`refresh()` is cheap** — a full repaint of every visible cell does zero DOM mutations — but it
  is only needed for data mutated behind the grid's back. Every API path repaints itself.
- **Mutating a row object directly does not repaint.** Call `refresh()`, or go through
  `setCellValue()`.
- **`rows` is not copied.** The grid reads the array you gave it and writes edits into the row
  objects; hand it a fresh array through `setRows()` rather than mutating its length.

## Limits

- **No undo.** The grid keeps no history. [`onDataChange`](#saving-what-changed--ondatachange) together with
  a copy of your rows is enough to keep one; on its own it does not say where a deleted row was.
- **Rows of one height.** Rows measured from their content are the engine's
  [`MeasuredRowGrid`](#the-engine), a list without the grid around it.
- **About 1.39 million rows at 24 px.** Chromium cuts an element off at 33,554,428 px, so the rows after
  that cannot be scrolled to.
- **Not supported:** shadow roots and right-to-left pages.
