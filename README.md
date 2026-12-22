# av-grid

The data grid from [Persephone](https://github.com/andriy-viyatyk/persephone), extracted into a
standalone library. It is virtualized and renders straight to the DOM, with **no third-party
dependencies and no framework**, and it handles **100,000+ rows** while you scroll, select a range
or edit.

**[▶ Live demo](https://andriy-viyatyk.github.io/av-grid/)** — runnable examples in the browser,
including a [100,000-row benchmark](https://andriy-viyatyk.github.io/av-grid/examples/09-benchmark.html)
you can run yourself.

**Website:** [andriy-viyatyk.github.io/grid](https://andriy-viyatyk.github.io/grid/) — a demo video and an overview, alongside Persephone and its other projects.

```html
<div id="host" style="height: 400px"></div>
```

```js
import { AVGrid } from "av-grid";

const grid = AVGrid.create("#host", {
    rows: [
        { id: 1, name: "Ada Lovelace", score: 98 },
        { id: 2, name: "Grace Hopper", score: 95 },
    ],
});
```

That is the whole minimum call. Columns, header labels, widths, data types, alignment and row keys
are all inferred from the rows.

**The host needs a height**: `height: 400px`, a flex child, `position: absolute`. The grid measures
itself to decide what is on screen.

The API is made to be used without the docs, by a person or by an AI agent: the minimum call infers
everything, there is one name for each thing, and a wrong option throws an error that says what is wrong
and what to write instead.

## What it measures

A state change repaints only the cells it touched. Growing a range selection by one cell repaints
two cells, whether the selection covers 101 rows or 99,001.

| Measured on 100,000 rows × 20 columns, in a real browser | |
|---|---|
| First paint | **~6 ms** |
| Scrolling at the top / at row 99,000 | **60 fps / 60 fps**, a flat-cost ratio of **~1.0×** |
| Full repaint of every visible cell | **0.2 ms, 0 DOM mutations** |
| Dragging a range selection from row 0 to row 99,000 | **2 cells repainted per pointer move**, at both ends |
| Selecting all 100,000 rows | 24.9 ms, **19 rows marked, 0 DOM mutations** |
| Filtering 100k rows down to 40k | 5.9 ms, **1 repaint, 0 DOM mutations** |
| Pasting into 1,000 cells | **1 repaint, 0 DOM mutations** |
| Changing the theme | **0 repaints** |

Measured by driving the real grid in a real browser. The history is in
[`benchmark-results.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/tasks/benchmark-results.md), and
[the benchmark](https://andriy-viyatyk.github.io/av-grid/examples/09-benchmark.html) runs in your own
browser.

## How it stays flat

Three ideas, and only three:

1. **Visible-window math, done without touching the DOM.** Pure geometry decides which rows and
   columns are on screen, plus an overscan band *in the direction of travel only*.
2. **A cell-level dirty set.** Every state change — focus, selection, hover, an edit, a class hook
   — names the cells it invalidates. A paint re-renders those and reuses everything else *in place*,
   so the element keeps its identity: focus, an open editor and a running transition all survive.
3. **Element pooling.** Cells scrolled out of the window are recycled into cells scrolling in, so a
   scroll frame allocates nothing.

## Install

```bash
npm install av-grid
```

Or take the files straight from a CDN — no build step, no bundler:

```
https://cdn.jsdelivr.net/npm/av-grid/dist/av-grid.js
https://cdn.jsdelivr.net/npm/av-grid/dist/av-grid.css
```

Without a bundler, load one file. It has everything in it, about 80 kB gzipped:

```html
<!-- ES module -->
<script type="module">
    import { AVGrid } from "./dist/av-grid.js";
    AVGrid.create("#host", { rows });
</script>

<!-- or a plain script: the global is AVGrid, the class AVGrid.AVGrid -->
<script src="dist/av-grid.umd.cjs"></script>
<script>
    AVGrid.AVGrid.create("#host", { rows });
</script>
```

TypeScript types are included, for `moduleResolution` `bundler`, `node16` and `nodenext`.

The stylesheet is injected on first use and shared by every grid on the page. Pass
`injectStyles: false` and link `dist/av-grid.css` yourself if you would rather control it.

### Just the engine — `av-render-grid`

The virtualization engine under the grid is its own package,
[**`av-render-grid`**](https://github.com/andriy-viyatyk/av-grid/tree/main/packages/render-grid), released
at the same version. Use it for anything that scrolls a lot of things without being a data grid: a
virtualized list, a dropdown, a log view. It is 12 kB gzipped, with no stylesheet. av-grid re-exports it,
and an app that uses both gets one copy.

### React

The wrapper is a subpath of this package. `react` and `react-dom` (18 or later) are optional peer
dependencies: a page without React installs neither.

```tsx
import { AVGrid } from "av-grid/react";

<AVGrid rows={rows} columns={columns} editable sort={sort} onSortChange={setSort} style={{ height: 400 }} />
```

Options go down as props, changes come back through the callbacks, and `ref.current` is the grid
instance. Inline callbacks cost nothing, and `sort`, `filters`, `selected`, `focus` and `columns` can be
held in React state. See [`docs/react-api.md`](docs/react-api.md).

> **Versions 1.x are a different library**, the 2021 React component this one descends from, kept on the
> [`react-1.x`](https://github.com/andriy-viyatyk/av-grid/tree/react-1.x) branch. Nothing in its API is
> the same.

## What it does

- **Virtualized on both axes**, with a sticky header and sticky columns
- **Pinned columns on either edge** (`pinned: "left" | "right"`) and **footer rows pinned to the
  bottom** (`footerRows`) — a grand total formatted by the same columns as the data
- **Column groups** — `group: "Q1"` on the columns that belong together and the header becomes
  two rows, at zero scroll cost
- **Sorting** by header click, with `sortValue` or `rowCompare` for a custom order — and
  **multi-column sort** (`multiSort: true`, Ctrl+click appends a level)
- **Filtering** — a searchable checklist per column, cascaded against the other filters, a built-in
  **text filter** (`filterType: "text"` — contains / equals / starts with), a bar of removable
  chips, `localStorage` persistence, and host-defined filter types
- **Server-side data** — `externalFilter` / `externalSort` keep the whole filter and sort UI while
  the host owns the row set: the grid never re-filters or reorders a page the server already did
- **Cell focus and full keyboard navigation**, Excel-style — with grid ARIA semantics and
  `aria-sort` (see [what conformance we claim](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/capabilities.md#accessibility--what-conformance-we-claim))
- **Range selection** by drag or by shift, and row selection through a checkbox column
- **In-cell editing** with validation, a virtualized dropdown for columns with `options`, and
  host-supplied editors
- **One event to save on** — `onDataChange`, after a change and once per action
- **Clipboard** copy / cut / paste, Excel-compatible, keeping the values between grids, plus Copy as headers / JSON / HTML table
- **A context menu** you can extend, replace, or turn off
- **Rows and columns** added and deleted by button, keyboard or API
- **Column resize and reorder**, and the layout as JSON to store and apply again
- **A tree column** over rows you have flattened, with children that load on expand
- **Themed entirely from CSS custom properties** — no build step, no CSS-in-JS

### Customization

Plain functions on a column or on the options, with no registration and no plugin system:

| I want to… | Hook |
|---|---|
| draw a cell myself | `Column.render` |
| colour a cell, a header, or a whole row | `Column.cellClass`, `Column.headerClass`, `rowClass` |
| edit with my own control | `Column.editor` |
| filter by something other than a value list | `Column.filter` |
| copy something other than what is on screen | `Column.copyValue` |
| sort by something other than the value | `Column.sortValue` |

## Examples

Standalone files, one topic each, meant to be copied whole. The names open the
**[live demo](https://andriy-viyatyk.github.io/av-grid/)**; the files are in
[`examples/`](https://github.com/andriy-viyatyk/av-grid/tree/main/examples).

| | |
|---|---|
| [01-minimal](https://andriy-viyatyk.github.io/av-grid/examples/01-minimal.html) | the smallest thing that works |
| [02-columns](https://andriy-viyatyk.github.io/av-grid/examples/02-columns.html) | widths, types, alignment, inference |
| [03-cell-rendering](https://andriy-viyatyk.github.io/av-grid/examples/03-cell-rendering.html) | `render`, `formatValue`, class hooks |
| [04-sorting-filtering](https://andriy-viyatyk.github.io/av-grid/examples/04-sorting-filtering.html) | sorting, search, filters, the filter bar |
| [05-selection-keyboard](https://andriy-viyatyk.github.io/av-grid/examples/05-selection-keyboard.html) | focus, ranges, row selection, the keyboard map |
| [06-editing](https://andriy-viyatyk.github.io/av-grid/examples/06-editing.html) | `editable`, validation, dropdowns |
| [07-clipboard](https://andriy-viyatyk.github.io/av-grid/examples/07-clipboard.html) | copy, cut, paste, Copy as… |
| [08-theming](https://andriy-viyatyk.github.io/av-grid/examples/08-theming.html) | the CSS custom-property contract |
| [09-benchmark](https://andriy-viyatyk.github.io/av-grid/examples/09-benchmark.html) | the 100k harness — run it yourself |
| [10-customization](https://andriy-viyatyk.github.io/av-grid/examples/10-customization.html) | the customization hooks in one file |
| [11-host-integration](https://andriy-viyatyk.github.io/av-grid/examples/11-host-integration.html) | `rowNoun`, `highlightString`, `extraElement`, a menu of your own |
| [12-react](https://andriy-viyatyk.github.io/av-grid/examples/12-react.html) | the React wrapper, no build step |
| [13-report](https://andriy-viyatyk.github.io/av-grid/examples/13-report.html) | pinned columns and a footer band — a report shape |
| [14-groups](https://andriy-viyatyk.github.io/av-grid/examples/14-groups.html) | column groups and multi-column sort |
| [15-external-data](https://andriy-viyatyk.github.io/av-grid/examples/15-external-data.html) | host-owned filtering and sorting, and the text filter |
| [16-dialog](https://andriy-viyatyk.github.io/av-grid/examples/16-dialog.html) | a grid inside a modal `<dialog>` — popovers follow it into the top layer |
| [17-tree-lazy](https://andriy-viyatyk.github.io/av-grid/examples/17-tree-lazy.html) | a tree whose children load on expand — a spinner in the chevron's slot, the gesture off |
| [persephone-board](https://github.com/andriy-viyatyk/av-grid/tree/main/examples/persephone-board) | the grid inside a Persephone board |

## Documentation

| For users of the grid | |
|---|---|
| [`docs/api.md`](docs/api.md) | **The complete reference**: every option, column field, method and callback, filters, keyboard, CSS tokens, DOM contract. Starts with an index |
| [`docs/react-api.md`](docs/react-api.md) | `av-grid/react`: what a React page has to know besides |
| [The engine's reference](https://github.com/andriy-viyatyk/av-grid/blob/main/packages/render-grid/docs/api.md) | `av-render-grid` |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed, and what to look at when you upgrade |

| For work on the grid | |
|---|---|
| [`docs/architecture.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/architecture.md) | The source tree, file by file |
| [`docs/invariants.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/invariants.md) | The three rules that carry the performance. Read it before a change to the render path |
| [`docs/capabilities.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/capabilities.md) | How each subsystem works and what it measures |
| [`docs/decisions.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/decisions.md) | What was decided, and why |
| [`docs/releasing.md`](https://github.com/andriy-viyatyk/av-grid/blob/main/docs/releasing.md) | How a version is published |

## Development

```bash
npm test              # vitest, both packages
npm run typecheck     # tsc --noEmit, strict
npm run build         # typecheck, the engine, then the grid (ESM, UMD, types, CSS)
npm run build:board   # bundle into the test boards
```

The tests run under happy-dom, which does no layout: a green suite says nothing about rendering or speed.
The boards under [`test-boards/`](https://github.com/andriy-viyatyk/av-grid/tree/main/test-boards) are for that, in a real browser.

## License

[MIT](https://github.com/andriy-viyatyk/av-grid/blob/main/LICENSE)
