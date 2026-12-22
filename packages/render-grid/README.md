# av-render-grid

A framework-agnostic DOM virtualization engine: lists and grids of **100,000+ rows** that cost what
their viewport costs. Cells are absolutely positioned and pooled, so scrolling reuses elements
instead of creating them, and a full repaint of every visible cell makes no DOM insertions.
**No dependencies, no stylesheet.**

It is the engine under [**av-grid**](https://github.com/andriy-viyatyk/av-grid), extracted so that
anything else that scrolls a lot of things can use it on its own: a virtualized list, a combobox's
dropdown, a log view, a tile view. It is **12 kB gzipped**, about a sixth of the whole grid.

```bash
npm install av-render-grid
```

## A virtualized list

```html
<div id="host" style="height: 400px"></div>
```

```js
import { RenderGrid, applyCellStyle } from "av-render-grid";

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
        applyCellStyle(el, p.style);          // its place and its size
        el.className = "item";
        el.textContent = items[p.row];
        return el;
    },
});

// After the data changes:
list.model.update({ all: true });
```

**The renderer puts the cell in its place**, with `applyCellStyle`. The engine computes `p.style` and does
not write it, because the element is yours: its class, its content, its listeners on an ancestor.
Without that line the cells lie on top of each other or in normal flow.

The other rule is the order in the first line. Without `p.previous` a full repaint costs about 12× as
much, and without `p.recycle()` every scrolled frame makes new elements.

## Without a bundler

Download one file into your page's folder and load it from there:

```
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.js        ESM
https://cdn.jsdelivr.net/npm/av-render-grid/dist/render-grid.umd.cjs   UMD, global AVRenderGrid
```

With the UMD file the class is `AVRenderGrid.RenderGrid`.

## Documentation

[`docs/api.md`](docs/api.md) is the complete reference: every option, sticky rows and columns, reuse keys
for rows that are not all alike, keeping a cell's state across scrolling, rows measured from the DOM and
lists that follow their end (`MeasuredRowGrid`), and scrolling after a paint.

## Versions

`av-render-grid` is released from the av-grid repository together with `av-grid`, always at the
same version number, and `av-grid` depends on exactly the engine of its own version. If you use
both, you get one copy of the engine. `av-grid` re-exports it, so a user of the grid does not need this
package. What changed is in
[the changelog of the repository](https://github.com/andriy-viyatyk/av-grid/blob/main/CHANGELOG.md).

## License

MIT
