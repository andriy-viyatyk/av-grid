# av-render-grid API reference

The virtualization engine under [av-grid](https://github.com/andriy-viyatyk/av-grid): a framework-agnostic `RenderGrid`
that lays out a two-axis grid of absolutely positioned cells and draws only the ones in view, so a
list or a grid of 100,000 rows costs what its viewport costs. No dependencies, no stylesheet.

Use it on its own for anything that scrolls a lot of uniform things — a virtualized list, a
combobox's dropdown, a log view, a tile view. For a *data grid* (columns, sorting, filtering,
selection, editing) use `av-grid`, which is built on this package.

This page is the complete public surface of the package.

**Contents**

- [Install](#install)
- [`RenderGrid`](#rendergrid): the constructor, [how a cell is drawn](#how-a-cell-is-drawn),
  [options](#options), [members](#members), [what to repaint](#what-to-repaint--rerenderinfo)
- [Rows of different heights](#rows-of-different-heights--rowheight-as-a-function): `rowHeight` as a function
- [Reuse keys](#reuse-keys--when-the-rows-are-not-all-alike): rows that are not all alike
- [Keeping a cell's state](#keeping-a-cells-state--keepcellsattached): `keepCellsAttached`
- [Scrolling after a paint](#scrolling-after-a-paint--scrolltorowafterpaint): when the rows have just changed
- [Surviving a host that moves the grid](#surviving-a-host-that-moves-the-grid)
- [`MeasuredRowGrid`](#row-heights-measured-from-the-dom--measuredrowgrid): heights measured from the
  content, and [`followTail`](#following-the-end--followtail)
- [Cell lifecycle](#cell-lifecycle--oncellattached--oncellreleased): for a layer over the engine
- [Everything else exported](#everything-else-exported)

---

## Install

```bash
npm install av-render-grid
```

```js
import { RenderGrid } from "av-render-grid";
```

Without a bundler, download one file and load it from a local path:

```
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.js        (ESM)
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.umd.cjs   (UMD)
```

The UMD file puts the module on **`window.AVRenderGrid`**, and the class is
`AVRenderGrid.RenderGrid`. The global is not `RenderGrid`, so that the namespace and the class do
not share a name. Rename the `.cjs` to `.js` if a host decides how to load a file by its extension.

**Versions.** `av-render-grid` and `av-grid` are released together and always carry the same
version number; `av-grid` depends on exactly the engine of its own version. An app that installs
both gets one copy of the engine, shared. `version` is exported.

---

## `RenderGrid`

```js
import { RenderGrid, applyCellStyle } from "av-render-grid";

const engine = new RenderGrid(document.getElementById("host"), {
    rowCount: () => 100_000,
    columnCount: () => 20,
    rowHeight: 24,
    columnWidth: 120,
    height: "100%",
    renderCell: (p) => {
        const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
        applyCellStyle(el, p.style);
        el.className = "my-cell";
        el.textContent = `${p.row}:${p.col}`;
        return el;
    },
});
```

**The root needs a definite height**, from which the engine tells what is in view: `height: "100%"` in a
host that has one, or a number of pixels. A height that follows from the content renders nothing; for a
list that grows up to a limit there is `growToHeight`.

### How a cell is drawn

`renderCell` is called for every cell that comes into view or was marked, and returns its element.

| `p` | |
|---|---|
| `row`, `col` | The coordinate. Sticky rows and columns are counted like the others. |
| `style` | `{ left, top, width, height }` in pixels: where the cell belongs. |
| `previous` | The element that is at this coordinate already, when the cell is drawn again. |
| `recycle(key?)` | An element that has left the view, or `undefined`. |
| `setReuseKey(el, key?)` | See [Reuse keys](#reuse-keys--when-the-rows-are-not-all-alike). |

Two rules, and both are in the example:

**1. Take the element in this order.**

```js
const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
```

With `previous` nothing is inserted or removed, and what lives on the element survives: the focus, an
input, a transition. `recycle()` gives an element **as its last user left it**, so write every property
you use. Without `previous` a full repaint costs about 12× as much; without `recycle` every scrolled
frame makes new elements.

**2. Put the cell in its place: `applyCellStyle(el, p.style)`.** The engine computes the geometry and does
not write it, because the element is yours. The function writes `left`, `top`, `width` and `height`
where they changed, and `position: absolute` on an element it has not placed before. `display` and
`box-sizing` are yours: give a cell with padding or a border `box-sizing: border-box`.

Put listeners on an ancestor and find the cell from the event. An element shows another row a moment
later, and a listener bound to it goes along.

### Options

| Option | Type | Default | |
|---|---|---|---|
| `rowCount`, `columnCount` | `number \| () => number` | required | A function is read on every recompute, so a changed count needs no `setOptions`, only an `update({})`. |
| `renderCell` | `(p) => HTMLElement \| undefined` | required | [Above](#how-a-cell-is-drawn). `undefined` leaves the slot empty. |
| `columnWidth` | `number \| (col) => number \| "N%"` | required | A percentage is of the width that the fixed columns leave, and never less than 20 px (`minColumnWidth`). |
| `rowHeight` | `number \| (row) => number` | `24` | See [Rows of different heights](#rows-of-different-heights--rowheight-as-a-function). |
| `stickyTop`, `stickyBottom` | `number` | `0` | How many of the first and last rows stay in view while the others scroll. |
| `stickyLeft`, `stickyRight` | `number` | `0` | The same for columns. A sticky column needs a width in pixels. |
| `overscanRow`, `overscanColumn` | `number` | `0` | Rows and columns drawn ahead, in the direction of the scroll. A browser scrolls first and tells the page afterwards, so with `0` a fast wheel shows a blank edge. 4 rows cover it. |
| `whiteSpaceY`, `whiteSpaceX` | `number` | `20` | Room after the last row and column. `whiteSpaceY` is `0` by default with `stickyBottom`; `whiteSpaceX` is not used with `stickyRight`, `fitToWidth` or a percentage column. |
| `height` | `string` | — | CSS height of the root. |
| `growToHeight`, `growToWidth` | `string` | — | A cap instead: the root is as large as its content, up to this. A scrollbar on the other axis is part of that size, and within the cap. |
| `fitToWidth` | `boolean` | `false` | No room after the last column, and no sideways scrolling while the columns fit. Fixed widths are not stretched. |
| `className`, `name` | `string` | — | A class of the root, and its `data-name`. |
| `watchHost` | `boolean` | `true` | See [Surviving a host that moves the grid](#surviving-a-host-that-moves-the-grid). |
| `keepCellsAttached` | `boolean` | `false` | See [Keeping a cell's state](#keeping-a-cells-state--keepcellsattached). |
| `onScrollChange` | `({ scrollTop, scrollLeft }) => void` | — | After every scroll of a grid that is displayed. |
| `onResize` | `({ width, height }) => void` | — | The root has another size. |
| `onInnerSizeChange` | `(size: RenderInnerSize) => void` | — | The content has another size: `width`, `height`, and the sizes of the sticky bands. |
| `onAdjustRenderRange` | `(range: RenderRect) => void` | — | May change the range of rows and columns about to be drawn, in place. |
| `onCellAttached`, `onCellReleased` | `(el) => void` | — | See [Cell lifecycle](#cell-lifecycle--oncellattached--oncellreleased). |

`recycle`, `setReuseKey` and `scrollBarSize` are in the type for a host that drives `RenderGridModel`
without the shell. `RenderGrid` sets them itself.

All of them can be changed with `setOptions`, except `watchHost`, which belongs to the constructor. After
`whiteSpaceX`, `whiteSpaceY` or `onAdjustRenderRange` call `model.update({})`.

```js
// A popup that resizes with its list.
engine.setOptions({ height: undefined, growToHeight: `${Math.min(rows.length * 24, 300)}px` });
```

### Members

| `engine` | |
|---|---|
| `setOptions(partial)` | Change options. |
| `model` | The `RenderGridModel`: repainting and scrolling, below. |
| `root`, `container`, `area` | The outer element, the scrolling one, and the sized one the cells are in. |
| `addOverlay(el, region?)` | Put an element of your own among the cells, which the engine never recycles: in the scrolling `"content"` (default) or in the `"header"` band. Position it yourself. |
| `revalidate()` | Check the scroll position after the grid was moved in the page. |
| `flush(what?)`, `revealCell(row, col)`, `scrollNow(x, y)` | Draw what is pending, bring a cell into view, or go to an offset, **before the call returns**. For a layer over the engine that needs the elements at once. Each costs a paint; `model` has what the next frame can do. |
| `stats`, `resetStats()` | `paints`, `syncPaints`, `cellsAppended`, `cellsRemoved`, `lastPaintMs`, `totalPaintMs`, and the hits and misses of the pool: how a change to a renderer is judged. |
| `pool` | The `CellPool`. |
| `destroy()` | Remove the root, the listeners and the observers. |

| `engine.model` | |
|---|---|
| `update(what?)` | Draw again. See [below](#what-to-repaint--rerenderinfo). |
| `scrollToRow(row, align?)` | `align` is `"nearest"` (default), `"top"`, `"center"` or `"bottom"`. |
| `scrollToRowAfterPaint(row, align?)` | The same when the rows [have just changed](#scrolling-after-a-paint--scrolltorowafterpaint). |
| `scrollToOffsetAfterPaint(top, left)` | A raw offset, once the content has its size. |
| `scrollTo(row, col)`, `scrollToCol(col)` | Bring a cell or a column into view. |
| `scrollBy({ x?, y? })` | By pixels, not past the end. |
| `offset`, `size`, `visibleRowCount` | Where the view is, the size of the root, and how many rows are in view. |
| `renderInfo.current` | The geometry of the last recompute: `visible` and `rendered` ranges, `innerSize`, row and column starts and lengths. |
| `checkSize()` | Measure the root now. A `ResizeObserver` does it otherwise. |

The scrolling methods other than the two `AfterPaint` ones return a promise, and work before the grid is laid
out.

### What to repaint — `RerenderInfo`

```js
engine.model.update({ rows: [3], cells: [{ row: 7, col: 2 }] });
```

| Field | |
|---|---|
| `all` | Every cell in view. |
| `rows`, `columns`, `cells` | What these show has changed. |
| `fromRow` | Every row from here down has **moved**: a row got another height, or rows were added. Not what they show, where they are. |
| `force` | Now, instead of at the end of the current task. |

Calls in one task are merged. Only what is in view is drawn, so marking 100,000 rows costs a viewport.
With nothing marked, `update({})` finds a changed `rowCount` or height. `update()` without an object does
nothing.

### Rows of different heights — `rowHeight` as a function

```js
rowHeight: (row) => (entries[row].detailsOpen ? 120 : 24),
```

**The function may answer differently at any time.** The engine asks it for every row on every
recompute, so it finds a height that changed even when nobody told it. To have the change drawn at
once instead of on the next scroll, call `update({ fromRow: row })`. What is kept from one frame to
the next is the arithmetic, not the answers: with 100,000 rows a scroll frame spends well under a
millisecond on asking.

**A function that knows when its answers change can say so**, and is then not asked at all:

```js
const heights = new Array(100_000).fill(24);
const rowHeight = Object.assign((row) => heights[row], { version: 0 });

heights[7] = 60;
rowHeight.version++;                       // without this line, row 7 stays 24 px
grid.model.update({ fromRow: 7 });
```

`version` is a promise: the same function with the same `version` gives the same height for every
index. Rows added at the end need no new version, the engine asks for those. Leave it out when a
change could be missed. It is read for `rowHeight` only, not for `columnWidth`.

### Reuse keys — when the rows are not all alike

A grid's cells are interchangeable, so any pooled element will do. A **list whose rows differ in
structure** — a log of text, tables, images and errors; a notebook of mixed cells — is the case
that breaks: an element built for one kind handed to a row of another has to be torn down and
rebuilt, which costs more than the allocation the pool saved.

So a renderer may stamp each cell with an opaque key of its own and ask for a matching one back.
Both calls are optional and both are one line:

```js
const kindOf = new WeakMap();          // cell element -> the kind it was built for

renderCell: (p) => {
    const kind = entries[p.row].type;             // "text" | "table" | "image" | "error"

    // `previous` is still preferred — but only when it was built for this kind.
    const previous = p.previous && kindOf.get(p.previous) === kind ? p.previous : undefined;
    const cell = previous ?? p.recycle?.(kind) ?? document.createElement("div");
    p.setReuseKey?.(cell, kind);
    kindOf.set(cell, kind);

    if (cell !== previous) buildRow(cell, entries[p.row]);
    return cell;
}
```

| | |
|---|---|
| `p.recycle(reuseKey?)` | With a key, only cells released under that same key are eligible; a request that finds none returns `undefined` — a miss, and a `createElement`, rather than a cell of the wrong shape. With no key, any pooled element will do, exactly as before. |
| `p.setReuseKey(el, reuseKey?)` | Declares what the cell ended up being built for, so the pool can hand it back to a compatible row. Called with no key, the cell returns to the untagged pool. |

**The key is yours.** A string is the usual choice; keys compare as in a `Map`. `p.previous` is **not**
filtered by key, because only the renderer can say whether the element still has the right shape: hence
the check in the example. Renderers that pass no key share one pool.

### Keeping a cell's state — `keepCellsAttached`

A cell that leaves the view is removed from the page, and that destroys what is inside: an `<iframe>` loads
again when it comes back, a nested scroller is at its start, a video stops. With `keepCellsAttached` such a
cell is hidden and stays where it is.

```js
new RenderGrid(host, {
    rowCount, columnCount, columnWidth, renderCell, height: "100%",
    keepCellsAttached: true,     // evicted cells are hidden, not detached
});
```

A hidden cell has `data-avg-pooled` and no `data-row` / `data-col`. Cells are still removed when the pool is
full (2,000 elements), so their number is bounded.

**This keeps the element alive; it does not route it back to the same row.** An unkeyed pool hands
out whichever element it has, so pair it with a [reuse key](#reuse-keys--when-the-rows-are-not-all-alike)
per row when the state belongs to a particular row:

```js
renderCell: (p) => {
    const el = p.previous ?? p.recycle?.(p.row) ?? document.createElement("div");
    p.setReuseKey?.(el, p.row);
    // …
}
```

Off by default: cells that own nothing gain nothing by it.

### Scrolling after a paint — `scrollToRowAfterPaint`

```js
grid.model.scrollToRow(row, "center");             // the rows have not changed
grid.model.scrollToRowAfterPaint(row, "center");   // the rows have just changed
```

A browser limits `scrollTop` to the height of the content, and the paint writes that height. A scroll in the
same turn as a change of the rows is therefore cut off at the *old* height, and the list ends up at the
wrong place without an error. `setTimeout(0)` and one `requestAnimationFrame` run too early as well.

`scrollToRowAfterPaint` scrolls at the end of the next paint, and asks for one itself. One request is kept
and the newest wins. `scrollToRow` waits in the same way while the grid has no size, in a popover that opens
later for example.

A host that drives `RenderGridModel` without `RenderGrid` calls `model.flushPendingScroll()` after each of
its paints; `model.measured` says whether there is a box to scroll.

### Surviving a host that moves the grid

A browser resets every scroller inside an element that is taken out of the page and put back, and fires no
scroll event. A framework does that when it moves a node. The grid finds out by itself and restores its
position; `watchHost: false` turns the watching off, and `revalidate()` checks on request. A scroll of
the user is never undone by it.

### Row heights measured from the DOM — `MeasuredRowGrid`

`rowHeight` accepts a function, which covers every height that can be **computed**. It does not
cover a height that is only knowable once the row has been laid out: wrapped text of
unpredictable length, a chat bubble, a log entry with a stack trace in it, a comment with an
image in it. `MeasuredRowGrid` is an opt-in companion for that case.

```js
import { MeasuredRowGrid, applyCellStyle } from "av-render-grid";

const grid = new MeasuredRowGrid(host, {
    rowCount: () => entries.length,
    columnCount: 1,
    columnWidth: () => "100%",
    fitToWidth: true,
    height: "100%",                       // as for RenderGrid: the root needs a definite height
    minRowHeight: 18,
    maxRowHeight: 800,
    getInitialRowHeight: (row) => knownHeights.get(entries[row].id),   // optional
    renderCell: (p) => {
        const cell = p.previous ?? p.recycle?.() ?? document.createElement("div");
        applyCellStyle(cell, p.style);

        let body = cell.firstElementChild;
        if (!body) cell.append((body = document.createElement("div")));
        body.textContent = entries[p.row].text;

        p.measure(body);                  // ← this row is as tall as `body`
        return cell;
    },
});

grid.model.scrollToRow(entries.length - 1, "bottom");
grid.destroy();
```

A list that is to stay at its end, a log for example, sets [`followTail`](#following-the-end--followtail)
instead of that call.

**Nominate a child, not the cell.** `applyCellStyle` gives the cell the height the engine currently
believes the row to have, so measuring the cell reports that belief straight back and the row never
grows. A child is laid out by its own content, which is the height the row actually needs. A
renderer that nominates nothing falls back to measuring the cell — right for a cell the renderer
left unsized, and a harmless no-op for one it sized.

| Option | Meaning |
|---|---|
| `minRowHeight` | Floor for every height, measured or hinted. Defaults to **24**. |
| `maxRowHeight` | Ceiling for every height. Unbounded when absent. |
| `getInitialRowHeight(row)` | A height already known from somewhere other than the DOM — a cached measurement, a value stored with the record. Used until the row is measured, so the first paint is close instead of uniform. Clamped like a measurement. It may change its answer at any time, so it is asked for every row without a measurement on every recompute: keep it a lookup. |
| `preferMinHeightForNewRows` | Estimate a never-measured row at `minRowHeight` rather than at the last measured height. Right for a list that appends short entries to a tail the user is watching. |
| `rowHeight` | The last-resort estimate, when there is no hint and nothing has been measured. Only a **number** is read here. |
| `followTail` | Keep the end of the list in view while it grows. Default `false`. [Below](#following-the-end--followtail). |

The other options are those of `RenderGrid`. The members forwarded from the shell are `model`, `root`, `scrollElement`, `stats`,
`addOverlay()`, `revalidate()`, `setOptions()` and `destroy()`; `grid.grid` is the `RenderGrid`
itself and `grid.heights` is the policy, whose `heightOf(row)` is how a host caches a measurement
to feed back through `getInitialRowHeight` next time.

**After inserting, removing or reordering rows, call `grid.invalidate(fromRow)`.** Heights are kept
by row index, so every row below the change would otherwise have the height of another one until it
is drawn. The rows on screen are measured and drawn before the call returns, so no `update()` is needed
beside it. The others keep the height they had as an estimate until they are drawn
(`getInitialRowHeight` goes before it). Appending at the end needs no call.

```js
entries.splice(5, 1);
grid.invalidate(5);

entries.splice(0, 100);           // the oldest go
grid.invalidate(0);
entries.push(...newer);           // and new ones come: after the call, not before it
grid.model.update({});
```

**`fromRow` is where the rows came or went**, and with it the reader stays at the same rows, down to the
pixel: the list compares the number of rows with the last one it has drawn, and takes the difference to be
at `fromRow`. So call it once for each such place. Leave it out for a reorder, or when you do not know the
place: the list then stays at the same row *number*. A list that is at its top stays there and shows what is
inserted, and one that [follows its end](#following-the-end--followtail) goes on doing so.

#### Following the end — `followTail`

```js
const grid = new MeasuredRowGrid(host, { ...options, followTail: true, preferMinHeightForNewRows: true });

entries.push(entry);
grid.model.update({});            // the new row is in view, now and once it has its height
```

The list opens at its end and stays there while rows are appended, while they get their measured height,
and when the viewport changes size. The new end is on screen in the same frame as the new rows.

- **The user leaves by scrolling away**, with the wheel, the scrollbar or a key, also while rows arrive.
  From then on the view is left alone. Scrolling back to the end starts it again.
- **Your code counts the same.** `scrollToRow(20)` leaves the end, and
  `grid.model.scrollToRow(last, "bottom")` is how a *to the end* button comes back to it.
- **While everything fits in the viewport**, the end is in view, so it follows.
- **`setOptions({ followTail: true })`** later goes to the end; `false` leaves the view where it is.

Give `preferMinHeightForNewRows` with it, or a `getInitialRowHeight`. By default a row that has not been
drawn is taken to be as high as the last one measured, so the end of a long list moves with every row,
and a user who has scrolled away may find that the content has become shorter than where they were.

A last row that is still being measured (50 ms) is cut off at its estimated height.

**How it behaves.** A row is measured when it is drawn and whenever its element changes size. The
measurements of a row are collected for 50 ms before the layout is told, because a cell settles over
several frames while fonts load and images decode. An element that measures zero is hidden or not laid out
yet, and is ignored. While heights are being discovered a paint costs about 6× as much as with fixed ones;
a settled list costs the same.

### Cell lifecycle — `onCellAttached` / `onCellReleased`

Two optional `RenderGrid` callbacks, for a layer built **over** the engine. An ordinary renderer
needs neither; it hears about a cell through `renderCell`.

```js
new RenderGrid(host, {
    onCellAttached: (el) => observer.observe(el),
    onCellReleased: (el) => observer.unobserve(el),
    // …
});
```

**"Released" means "left the active render set", not "detached from the DOM".** With
`keepCellsAttached` the element stays in the document, hidden, and is still released; when the pool
overflows it is detached *after* the callback. Tying the meaning to detachment would make the
contract depend on the pool's overflow limit and would skip retained cells entirely.

`onCellAttached` fires for **every** admission, including the re-admission of a retained cell whose
`parentElement` never changed — a hidden element measures **zero**, so a re-admitted cell needs a
fresh look. It runs after the element is attached and after any hiding is undone, so it is the
first moment a measurement is meaningful.

Neither is a cleanup hook: a cell is released and re-admitted constantly while scrolling, so
anything torn down there is rebuilt within a frame.

---

## Everything else exported

av-grid re-exports all of these except `minColumnWidth`, `getLength` and `getStarts`.

| Export | What it is |
|---|---|
| `RenderGrid`, `MeasuredRowGrid`, `applyCellStyle` | Above. |
| `RenderGridModel` | The model a `RenderGrid` drives (`grid.model`): options, the render window, `update()`. |
| `CellPool` | The keyed pool of evicted cell elements behind `recycle()`. |
| `MeasuredRowHeights` | The heights behind `MeasuredRowGrid` (`grid.heights`), without the DOM. |
| `calcRenderInfo`, `calcScrollOffset`, `calcScrollOffsetX`, `calcScrollOffsetY`, `renderInfoInitialState`, `whiteSpace`, `prepareRerender` | The pure geometry the model runs on: which cells a viewport needs, the offset that brings a cell into view, what an update invalidates. |
| `getLength(length, index)`, `getStarts(starts, index)` | One element's size or start offset from a `RenderLength` (a uniform number or a per-element array). |
| `defaultRowHeight`, `defaultColumnWidth`, `minColumnWidth` | 24, 120 and 20. `defaultColumnWidth` is a constant to use; `columnWidth` itself has no default. |
| `MEASURED_ROW_DEBOUNCE_MS`, `DEFAULT_MIN_ROW_HEIGHT` | `MeasuredRowHeights`' tuning constants. |
| `Observable`, `Model`, `AsyncRef` | The framework-free state primitives the model is built on, the same classes av-grid's models use. |
| `version` | This package's version. |

Every type the engine uses (`RenderCellParams`, `RenderCellFunc`, `RerenderInfo`, `ElementLength`,
`Percent`, `RowAlign`, …) is exported too.
