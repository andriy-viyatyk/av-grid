# av-render-grid

A framework-agnostic DOM virtualization engine: lists and grids of **100,000+ rows** that cost what
their viewport costs. Cells are absolutely positioned and pooled, so scrolling reuses elements
instead of creating them, and a full repaint of every visible cell makes no DOM insertions.
**No dependencies, no stylesheet.**

It is the engine under [**av-grid**](https://github.com/andriy-viyatyk/av-grid), extracted so that
anything else that scrolls a lot of things can use it on its own: a virtualized list, a combobox's
dropdown, a log view, a tile view. The bundle is **47 KB minified (12 KB gzipped)**, about a sixth
of the whole grid.

```bash
npm install av-render-grid
```

## A virtualized list in fifteen lines

```js
import { RenderGrid } from "av-render-grid";

const items = Array.from({ length: 100_000 }, (_, i) => `Item ${i + 1}`);

const list = new RenderGrid(document.getElementById("host"), {
    rowCount: () => items.length,
    columnCount: 1,
    rowHeight: 28,
    columnWidth: () => "100%",
    height: "100%",
    renderCell: (p) => {
        // Always in this order: the element already here, then a pooled one, then a new one.
        const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
        el.className = "item";
        el.textContent = items[p.row];
        return el;
    },
});

// After the data changes:
list.model.update({ all: true });
```

Position and size come from the engine. Everything else about a cell (its class, its content,
its listeners on an ancestor) is yours. The renderer's three-step resolution order is the one rule
that matters: skipping `p.previous` costs ~12× on full repaints, and skipping `p.recycle()`
allocates on every scroll frame.

## Without a bundler

Download one file into your page's folder and load it from there:

```
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.js        ESM
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.umd.cjs   UMD, global AVRenderGrid
```

With the UMD file the class is `AVRenderGrid.RenderGrid`.

## Documentation

The complete API, written to be read mid-task by a person or an agent, is
[`docs/api.md`](docs/api.md). It covers sticky edges, reuse keys for rows that are not all
alike, keeping a cell's state across scrolling, rows measured from the DOM (`MeasuredRowGrid`),
scrolling to a row after a paint, and the cell lifecycle hooks.

## Versions

`av-render-grid` is released from the av-grid repository together with `av-grid`, always at the
same version number, and `av-grid` depends on exactly the engine of its own version. If you use
both, you get one copy of the engine. `av-grid` also re-exports everything here, so a grid user
never needs to install this package separately.

## License

MIT
