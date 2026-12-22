# History

What each phase added, and where its plan is. A plan has the design, the measurements and a decision log.
You do not have to read them: what still binds is in [decisions.md](decisions.md). Open one when you want the
whole reason behind a line there, or before you undo something.

av-grid is a port of the React grid of [Persephone](https://github.com/andriy-viyatyk/persephone), whose
engine was free of React already. [`architecture.md`](architecture.md#reference-implementation--persephone) has
the map between the two.

| Phase | Tasks | Version | What | Plan |
|---|---|---|---|---|
| 1–5 | 1–20 | 2.0.0 | The port: engine, grid, selection, editing, clipboard, filters, documents | [01](../tasks/plan-done-01.md) |
| 6 | 21–26 | 2.0.0 | Customization: class hooks, `editor`, `filter`, `copyValue`, `sortValue` | [02](../tasks/plan-done-02.md) |
| 7 | 27–32 | 2.2.0 | `highlightString`, menu item ids, `rowNoun`, `whiteSpaceY`, `extraElement` | [03](../tasks/plan-done-03.md) |
| 8 | 33–37 | 2.3.0 | Keyed cell pool, measured rows, no lost scroll position, scrolling after a paint | [04](../tasks/plan-done-04.md) |
| 9 | 38–43 | 2.4.0 | `av-grid/react` | [05](../tasks/plan-done-05.md) |
| 10 | 44–46, 49, 50 | 2.5.0 | 300 columns, pinned columns, `footerRows`, accessibility | [06](../tasks/plan-done-06.md) |
| 11 | 47, 48 | 2.6.0 | `group`, `multiSort` | [07](../tasks/plan-done-07.md) |
| 12 | 51, 52 | 2.7.0 | `externalFilter`, `externalSort`, the text filter | [08](../tasks/plan-done-08.md) |
| 13 | 53 | 2.8.0 | `pinned: "left"` as a data column | [09](../tasks/plan-done-09.md) |
| 14 | 54, 55 | 2.9.0 | *is empty* and *is not empty*, `filterLabel` | [10](../tasks/plan-done-10.md) |
| 15 | 56 | 2.9.1 | The input of a text filter that needs no text | [11](../tasks/plan-done-11.md) |
| 16 | 57 | 2.9.2 | A filter or a sort on a hidden column stays | [12](../tasks/plan-done-12.md) |
| 17 | 58, 59 | 2.10.0 | `disableColumnReorder`, `treeColumn` | [13](../tasks/plan-done-13.md) |
| 18 | 60 | 2.11.0 | `headerHeight` | [14](../tasks/plan-done-14.md) |
| 19, 20 | 61, 62 | 2.11.1, 2.11.2 | A recycled cell keeps nothing of its last user | [15](../tasks/plan-done-15.md), [16](../tasks/plan-done-16.md) |
| 21 | 63 | 2.11.3 | Popovers of a grid in a modal `<dialog>` | [17](../tasks/plan-done-17.md) |
| 22 | 64 | 2.12.0 | `treeColumn.busy` | [18](../tasks/plan-done-18.md) |
| 23 | 65 | 2.12.1 | The grid's own scrollbars | [19](../tasks/plan-done-19.md) |
| 24 | 66–77 | 2.13.0–2.15.1 | The options editor, pinned filter chips, option counts, `initialScroll`, the engine as its own package | [plan.md](../tasks/plan.md) |
| 24 | 78–85 | 2.16.0 | Writes, clipboard, values, options, focus, speed, `onDataChange`, documents: see the [changelog](../CHANGELOG.md) | [plan.md](../tasks/plan.md) |
