# av-render-grid API reference

The virtualization engine under [av-grid](../../../README.md): a framework-agnostic `RenderGrid`
that lays out a two-axis grid of absolutely positioned cells and draws only the ones in view, so a
list or a grid of 100,000 rows costs what its viewport costs. No dependencies, no stylesheet.

Use it on its own for anything that scrolls a lot of uniform things — a virtualized list, a
combobox's dropdown, a log view, a tile view. For a *data grid* (columns, sorting, filtering,
selection, editing) use `av-grid`, which is built on this package and re-exports all of it.

This page is the complete public surface of the package. The 100k-row benchmark harness in the
repository (`test-boards/RenderGridTest/`) drives exactly this package, with no grid on top.

**Contents**

- [Install](#install)
- [`RenderGrid`](#rendergrid)
- [Reuse keys](#reuse-keys--when-the-rows-are-not-all-alike)
- [Keeping a cell's state](#keeping-a-cells-state--keepcellsattached)
- [Surviving a host that moves the grid](#surviving-a-host-that-moves-the-grid)
- [Scrolling after a paint](#scrolling-after-a-paint--scrolltorowafterpaint)
- [Changing the shell's layout after construction](#changing-the-shells-layout-after-construction)
- [Row heights measured from the DOM — `MeasuredRowGrid`](#row-heights-measured-from-the-dom--measuredrowgrid)
- [`RerenderInfo.fromRow`](#rerenderinfofromrow--geometry-not-content)
- [Cell lifecycle](#cell-lifecycle--oncellattached--oncellreleased)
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
import { RenderGrid } from "av-render-grid";

const engine = new RenderGrid(host, {
    rowCount: () => 100_000,
    columnCount: () => 20,
    rowHeight: 24,
    columnWidth: 120,             // required: a number, or (index) => number | "N%"
    height: "100%",
    renderCell: (p) => {
        const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
        el.className = "my-cell";
        el.textContent = `${p.row}:${p.col}`;
        return el;
    },
});
```

`engine.stats` (on an av-grid instance, `grid.render.stats`) reports `paints`, `cellsAppended`, `cellsRemoved`, `lastPaintMs`,
`totalPaintMs` and the pool's hit/miss counts — which is how any change to the render path is
judged.

**A cell renderer must resolve its element in this order:**

```js
const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
```

`p.previous` is the element already at this coordinate, present when the cell went dirty rather
than scrolled in — updating it in place means the paint does no DOM insertion or removal, and
anything living on the element survives. `p.recycle()` is an element evicted on an earlier frame;
it comes back **dirty**, exactly as its last occupant left it, so overwrite every property you
set. Dropping `previous` costs ~12× on full repaints; dropping `recycle` allocates on every scroll
frame.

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

**The key is yours and the library never inspects it.** A string is the usual choice. Keys compare
by `Map` semantics — identity for objects and symbols, value for strings and numbers.

`p.previous` is **not** filtered by key: it is the element already at that coordinate, and whether
it is still the right shape is a question only the renderer can answer — hence the guard in the
snippet. Checking it is what makes a row that changed kind in place rebuild.

A renderer that passes no key gets the pool it always had, down to the hit/miss counts in
`grid.render.stats.pool`. Nothing about a homogeneous grid changes.

### Keeping a cell's state — `keepCellsAttached`

Ordinary scrolling removes a cell from the DOM the moment it leaves the render window. For a data
grid that is exactly right: the cells are inert, and detaching is the cheapest way to evict one.

It is wrong for a cell that **owns** something. Removing a subtree destroys what is inside it, and
the browser does not put it back on re-insertion. Measured on a cell holding a nested scroller and
an `<iframe>`, scrolled out of the window and back:

| | detached (default) | `keepCellsAttached: true` |
|---|---|---|
| nested scroller position | `300` → **`0`** | `300` → **`300`** |
| iframe `load` events | 1 → **2** (document torn down and reloaded) | 1 → **1** |
| `contentWindow` while evicted | **`null`** | live |

```js
new RenderGrid(host, {
    rowCount, columnCount, renderCell,
    keepCellsAttached: true,     // evicted cells are hidden, not detached
});
```

An evicted cell is given `display: none`, has its `data-row` / `data-col` removed and gains
`data-avg-pooled`, and is left where it is. It contributes no layout and paints nothing, so it
costs what a detached cell costs everywhere except the node count — and it keeps its frames, its
media and its nested scroll offsets. Admission restores the display and clears the marker.

Cells are still detached **when the pool overflows**, which is what bounds how many hidden elements
can accumulate: the cap is the pool's `maxSize`.

**This keeps the element alive; it does not route it back to the same row.** An unkeyed pool hands
out whichever element it has, so pair it with a [reuse key](#reuse-keys--when-the-rows-are-not-all-alike)
per row when the state belongs to a particular row:

```js
renderCell: (p) => {
    const el = p.previous ?? p.recycle?.(p.row) ?? document.createElement("div");
    p.setReuseKey?.(el, p.row);
    ...
}
```

Off by default, because it trades DOM nodes for state and a grid whose cells own nothing gains
nothing. On the stateful cells above it is also **faster** — 0.59 ms a paint against 1.65 ms, and a
quarter of the childList mutations — because the expensive part was rebuilding the iframe.

### Surviving a host that moves the grid

Chromium resets **every scroller inside a detached subtree**, keeps it reset when the subtree is
re-inserted, and fires **no scroll event** either way. So a host framework that re-renders the slot
the grid lives in leaves it painting rows at an offset the container no longer has — measured, a
grid at `scrollTop: 20000` came back at `0` with the model still at `20000` and **the entire
viewport unpainted**, and it did not self-heal until someone scrolled.

The grid handles this itself. There is nothing to call and nothing to configure:

```js
const grid = new RenderGrid(host, { rowCount, columnCount, columnWidth, renderCell });
// host re-renders its slot, detaching and re-appending the grid — the position comes back
```

It works two ways, because one detector cannot see both cases. A detach that spans a frame is
caught by the size the grid measures. A host that removes and re-inserts the subtree **within a
single task** — what a framework does when it moves a node during a commit — produces no size
change at all that any observer can sample, so the grid also watches the child lists of its own
ancestors. Those are nodes it never touches, so on a page that leaves the grid alone this observes
nothing and costs nothing.

| Option / method | |
|---|---|
| `watchHost` | Default `true`. Set `false` to turn the automatic watching off. |
| `grid.revalidate()` | Check now and repair. On `RenderGrid` and on `AVGrid`. |

**A disagreement between the container and the model is never acted on by itself.** A scroll event
is delivered a frame *after* the scroll it reports, so during any user scroll the container is
routinely ahead of the model — writing the model back there would undo the scroll, and because the
write fires a scroll event of its own the two take turns, which reads as a list that scrolls half
the time. What separates the two cases is not the disagreement but what follows it: a scroll the
browser performed is always followed by an event, and a position it discarded is followed by none.
So a disagreement is carried across two frames and any scroll event arriving in that window vetoes
it. Verified: scrolling to the top while the host churns an ancestor every frame lands at the top
and stays there.

### Scrolling after a paint — `scrollToRowAfterPaint`

The engine's two scroll entry points, and the distinction is load bearing.

```js
grid.model.scrollToRow(row, "center");             // the rows have not changed
grid.model.scrollToRowAfterPaint(row, "center");   // the rows have just changed
```

`scrollTop` is clamped to the scrollable extent, and the extent is the sizer's height, which the
**paint** writes. Scrolling before that frame clamps against the old extent: the list renders
correctly and is simply scrolled to the wrong place, with nothing re-issuing the request. Measured
on a grid grown from 20 rows to 3,000 in one turn and asked for row 2,000 (`scrollTop: 48000`), it
landed at **100** — the whole of the old extent — and at 48,000 through `scrollToRowAfterPaint`.
`setTimeout(0)` and a single `requestAnimationFrame` both measured **100** as well; the first lands
after the microtask that recomputes the geometry but before the frame that applies it, and the
second is registered before the paint's own frame.

| | |
|---|---|
| `model.scrollToRowAfterPaint(row, align?)` | Queue a scroll for the end of the next paint. Requests a paint itself, so it is correct on its own. |
| `model.flushPendingScroll()` | Drain the register. The shell calls this at the end of every paint; a host driving `RenderGridModel` without `RenderGrid` must call it itself. |
| `model.measured` | Whether the grid has a layout box the write could land in. |

**One slot, last-wins.** The register holds a single request and is overwritten rather than
appended to, so a burst issued while the extent is unknown collapses to the newest and a stale row
is discarded by construction.

**`scrollToRow` shares it.** A request issued while the grid has no usable size — a list built
inside a popover that lays out later — is queued in the same slot instead of writing a `scrollTop`
the browser will clamp to nothing, and is drained by the same flush. Measured: a request for row
1,500 issued while the host was `display: none` landed at **0** before, and at **36000** after,
once the popover opened.

**A queued scroll outranks the scroll reconciliation above.** Both write `scrollTop`, and they mean
different things: the reconciliation repairs a position the browser *discarded*, while the register
holds one the host explicitly asked for, and asked for later. Within a paint the flush runs last;
across frames the reconciliation stands down while the register is loaded. Restoring first would
write the stale offset, fire a scroll event of its own, and be overwritten a frame later — a
visible jump to the old place and back. Verified together: a host that reparents the grid in the
same turn as an after-paint scroll lands on the requested row (28,800), not on the old offset
(20,000).

### Changing the shell's layout after construction

`height`, `growToHeight`, `growToWidth` and `fitToWidth` are **live**. Pass any of them to
`setOptions` and the shell follows:

```js
// An autocomplete popup that resizes as its filtered list grows.
grid.setOptions({ height: undefined, growToHeight: `${Math.min(rows.length * 24, 300)}px` });
```

There is nothing else to touch — the grid's own elements are private, and a host should never need
to reach into them to resize it. The change reaches the geometry too, not only the styles: measured,
a grid capped at 100px showing 5 rows re-capped to 360px shows **16**.

`fitToWidth` leaves out the slack after the last column, and the sideways scrolling as long as the columns
fit. It does not stretch fixed widths: a column with a percentage takes the space they leave, never less
than 20 px, with or without this option.

Before this these four were read once, at construction. A `setOptions({ growToHeight: "150px" })`
left the root at its original 400px with `max-height: unset`.

A `setOptions` that touches none of them costs nothing: every write goes through the same
skip-if-unchanged path the constructor uses, and no paint is forced.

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

### Row heights measured from the DOM — `MeasuredRowGrid`

`rowHeight` accepts a function, which covers every height that can be **computed**. It does not
cover a height that is only knowable once the row has been laid out: wrapped text of
unpredictable length, a chat bubble, a log entry with a stack trace in it, a comment with an
image in it. `MeasuredRowGrid` is an opt-in companion for that case.

```js
import { MeasuredRowGrid } from "av-render-grid";

const grid = new MeasuredRowGrid(host, {
    rowCount: () => entries.length,
    columnCount: 1,
    columnWidth: () => "100%",
    fitToWidth: true,
    height: "100%",                       // as for RenderGrid: the root needs a definite height
    minRowHeight: 18,
    maxRowHeight: 800,
    getInitialRowHeight: (row) => cache.get(entries[row].id),
    renderCell: (p) => {
        const cell = p.previous ?? p.recycle?.() ?? document.createElement("div");
        applyCellStyle(cell, p.style);    // exactly as for any RenderGrid renderer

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

**Nominate a child, not the cell.** The engine writes the cell's `height` from what it currently
believes the row to be, so measuring the cell reports that belief straight back and the row never
grows. A child is laid out by its own content, which is the height the row actually needs. A
renderer that nominates nothing falls back to measuring the cell — right for a cell the renderer
left unsized, and a harmless no-op for one it sized.

It is a **companion, not a mode**: it owns a `RenderGrid` rather than changing one. A host that
never constructs it runs the same code it ran before this existed, and the 100,000-row fixed-height
benchmark measures the same path it always did.

| Option | Meaning |
|---|---|
| `minRowHeight` | Floor for every height, measured or hinted. Defaults to **24**. |
| `maxRowHeight` | Ceiling for every height. Unbounded when absent. |
| `getInitialRowHeight(row)` | A height already known from somewhere other than the DOM — a cached measurement, a value stored with the record. Used until the row is measured, so the first paint is close instead of uniform. Clamped like a measurement. It may change its answer at any time, so it is asked for every row without a measurement on every recompute: keep it a lookup. |
| `preferMinHeightForNewRows` | Estimate a never-measured row at `minRowHeight` rather than at the last measured height. Right for a list that appends short entries to a tail the user is watching. |
| `rowHeight` | The last-resort estimate, when there is no hint and nothing has been measured. Only a **number** is read here. |
| `followTail` | Keep the end of the list in view while it grows. Default `false`. [Below](#following-the-end--followtail). |

Everything else is `RenderGrid`'s option surface unchanged, `keepCellsAttached` and `watchHost`
included. The members forwarded from the shell are `model`, `root`, `scrollElement`, `stats`,
`addOverlay()`, `revalidate()`, `setOptions()` and `destroy()`; `grid.grid` is the `RenderGrid`
itself and `grid.heights` is the policy, whose `heightOf(row)` is how a host caches a measurement
to feed back through `getInitialRowHeight` next time.

**After inserting, removing or reordering rows, call `grid.invalidate(fromRow)`.** Heights are kept
by row index, so every row below the change would otherwise have the height of another one until it
is drawn. `invalidate` forgets the heights from that row down (from the first one when it is left
out) and draws again, so no `update()` is needed beside it. The rows on screen are measured in the
same call; the others take the height of an unmeasured row until they are drawn. Appending at the end
needs no call.

```js
entries.splice(5, 1);
grid.invalidate(5);
```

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

**How it behaves.** One `ResizeObserver` watches every nominated element. A cell is measured
synchronously when it is rendered, again when it is admitted, and once more in the following
animation frame — the last of those is the only one that can see the layout the admission caused.
Measurements are coalesced **per row on a 50 ms debounce** before the geometry is told, because a
cell settles over several frames as fonts load and images decode. A zero is ignored: a hidden,
detached or not-yet-laid-out element reports zero, and none of those mean the row is zero tall.

**Updating options does not repaint the grid.** `setOptions` mutates the height policy and keeps
the same `rowHeight` and `renderCell` functions — `RenderGridModel` compares those by identity, so
replacing them would make every option change a full geometry invalidation. That includes replacing
your own `renderCell`: it is stored and reached through the stable wrapper.

Measured, on 5,000 rows of wrapped text of random length through a 400 px viewport, against the
same rows and the same renderer at a fixed 48 px: **0.685 ms a paint against 0.119 ms (5.8×)**,
both at 60 fps. That is the price of the feature, and it is paid only while heights are being
discovered — a settled grid is completely idle (**0 paints and 0 pool activity over a second**),
and a full repaint of every visible cell does **0 DOM insertions or removals**, exactly as the
fixed path does.

### `RerenderInfo.fromRow` — geometry, not content

```js
model.update({ fromRow: row });
```

"Every row from here down has moved." Different in kind from `rows`, which says "these rows'
*content* changed". A row that grows or shrinks does not change what any row below it renders — it
changes where each one **starts**, and it changes the total scrollable height.

`{ rows: [row] }` is not a substitute: it repaints one row and leaves the rest of the list drawn at
its old offsets, overlapping or gapped. `{ all: true }` is not either: it invalidates content that
did not change.

Bounded like every other entry in a dirty set — marking from row 12 in a 100,000-row list costs a
viewport, not a dataset. Rows above `fromRow` are untouched. Absent, everything behaves exactly as
it did before the field existed.

Measured on the board: a row grown from 88 px to 296 px moved the **seven** rendered rows below it
by exactly 208 px each, left the row above it at its offset, and re-rendered none of their content.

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

| Export | What it is |
|---|---|
| `RenderGrid` | The shell: the host's DOM, scrolling, the paint loop. Above. |
| `RenderGridModel` | The model a `RenderGrid` drives (`grid.model`): options, the render window, `update()`. |
| `CellPool` | The keyed pool of evicted cell elements behind `recycle()`. |
| `MeasuredRowGrid`, `MeasuredRowHeights` | Row heights measured from the DOM. Above. |
| `calcRenderInfo`, `calcScrollOffset`, `calcScrollOffsetX`, `calcScrollOffsetY`, `renderInfoInitialState`, `whiteSpace`, `prepareRerender` | The pure geometry the model runs on: which cells a viewport needs, the offset that brings a cell into view, what an update invalidates. |
| `getLength(length, index)`, `getStarts(starts, index)` | One element's size or start offset from a `RenderLength` (a uniform number or a per-element array). Engine-only: av-grid does not re-export them. |
| `defaultRowHeight`, `defaultColumnWidth` | The defaults the model applies. |
| `MEASURED_ROW_DEBOUNCE_MS`, `DEFAULT_MIN_ROW_HEIGHT` | `MeasuredRowHeights`' tuning constants. |
| `Observable`, `Model`, `AsyncRef` | The framework-free state primitives the model is built on, the same classes av-grid's models use. |
| `version` | This package's version. |

Every type the engine uses (`RenderCellParams`, `RenderCellFunc`, `RerenderInfo`, `ElementLength`,
`Percent`, `RowAlign`, …) is exported too.
