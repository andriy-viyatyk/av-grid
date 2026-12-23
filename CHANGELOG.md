# Changelog

Both packages of this repository, `av-grid` and `av-render-grid`, always have the same version number.
Earlier versions have [their tags](https://github.com/andriy-viyatyk/av-grid/tags) and no notes here.

## 2.16.1

### Fixed

- A column could not be dragged to another place: 2.16.0 moved the focus during the press on the header, and
  Chromium starts no drag from such a press.

## 2.16.0

Most of this release is about values and focus that ended up in the wrong place. Nothing has to be changed
to upgrade. Read the list in [Upgrading](#upgrading-from-215): some corrected behavior is visible.

### New

- **`onDataChange`**: one event after a change, once per action, with who made it. The place to save.
  ([Saving what changed](docs/api.md#saving-what-changed--ondatachange))
- **The layout of the columns as JSON**: `getColumnState()` and `applyColumnState()`, `onColumnResizeEnd`,
  and a second argument of `onColumnsChange` that says whether the user or your code made the change.
- **By key**: `setCellValueByKey()`, `focusCellByKey()`.
- **`getCellAt(element)`**: the cell under the pointer, what it reads as and whether that is cut off.
  `columnDisplayText()` gives the text of a cell without the cell.
- **`menuIcons`**: your own icons for the built-in items of the context menu.
- **`tabWraps`**: keeps `Tab` inside the grid, as it was before.
- **`provisional`** on the events of the blank row that the grid adds and takes back by itself;
  **`reason`** on `onInvalidEdit`; **`option`** on `AVGridError`.
- **`growToHeight`, `growToWidth` and `name`** can be changed on a live grid.
- **Screen readers** hear the focused cell. Filter lists, chips and menus have roles, and chips and
  *select all* can be reached with the keyboard.
- **Engine:** `applyCellStyle()`, which puts a cell in its place; `followTail` and `invalidate(fromRow?)` on
  `MeasuredRowGrid`; a `version` on a `rowHeight` function; `minColumnWidth`.
- **Packages:** `av-grid` contains its reference (`docs/api.md`, `docs/react-api.md`). The types also
  resolve with `moduleResolution` `node16` and `nodenext`, from `import` and from `require`.

### Faster

With 100,000 rows: a scroll with `headerHeight` or column groups takes under 1 ms of layout, from about 5 ms;
a step of a column resize in a sorted grid about 1 ms, from 47 ms or more; a filter by 200 values
3 ms, from 52 ms.

### Fixed

- A value could be written into another row or column when the rows or columns changed during an edit, a
  paste, a cut or a `Delete`, for example because `onEdit` called `setRows()`.
- A paste moved values up when the copied column had an empty cell, and moved them sideways when the
  selection began at the checkbox column.
- A menu *Cut* deleted the cells although nothing was copied, on a page without `navigator.clipboard`.
- After an edit in a sorted, searched or filtered grid, `setRows()` went on showing the old rows.
- A callback that threw left the grid in an edit that could not be closed.
- A stored filter on text that looks like a date hid every row after a reload.
- Changing `columns` and `rows` in one call threw. In React that took the page down, and passing
  `onColumnsChange` back as `columns` looped.
- Deleting one row deleted every row with the same `id`. An `id` typed into a cell that another row has already
  made one checkbox check both.
- A press on a checkbox flipped the one in the next row, when it took an untouched blank row above it away.
- `deleteRows()` of a row above the focused one moved the focus to the next row.
- Rows or columns that you set inside `onDeleteRows`, `onAddColumns` or `onDeleteColumns` were replaced by the
  ones from before. After a `setRows()` inside `onAddRows` the new row could be in another place.
- A filter by a `bigint` was not stored, and one by `NaN` found nothing.
- An input method lost its `Enter`, `Tab` and arrows to the grid, and its first letter.
- Typing in a focused cell that was scrolled out of view left only the last letter in it, with no editor to
  be seen. So did letters that came faster than the editor, after `End` for example.
- With a column pinned on each side, the left ones were 20 px lower than their rows, and a click on a
  checkbox took the row above.
- The arrow keys in a pinned column scrolled sideways.
- The scrollbar stood still during a scroll that showed no new row or column, and a drag of it jumped back. One
  that had been away for a while, with fewer rows, came back at its old place.
- With `growToHeight` and columns wider than the grid, the horizontal scrollbar covered the end of the last row
  and brought a vertical one with nothing to scroll.
- A `null` among the rows threw from the next paint, where nobody could catch it. It is refused, with its place.
- `--avg-tree-indent` had no effect.
- **Engine:** with `keepCellsAttached`, a cell could stay hidden when two updates came in one frame.

### Upgrading from 2.15

What you may notice without changing your code.

**Values**

- A `"number"` column writes **`0`** for text that is not a number, typed or pasted. It wrote `null`; for
  emptied text it was `0` already. To refuse such text, give the column a [`validate`](docs/api.md#validate) that
  returns `undefined`: the old value stays and `onInvalidEdit` is called. The `Delete` key still writes `null`,
  and so does a `null` from `setCellValue()` or your own editor, which was `0`.
- **A blank cell or line in a paste clears a cell.** Blank lines were dropped.
- **A copy between grids carries the values, not only the text.** In a column with a `formatValue`, a
  `render` or a `copyValue`, a paste into the same column writes the value the row holds, where it wrote the
  text on screen. [The whole table](docs/api.md#what-a-copy-carries). A `validate` still gets the text.
- A `Date` in a copied range is written as the cell shows it. It was ISO.
- A column with an `options` array takes only its options, numbers included, and a pasted text that names an
  option becomes that option with its type.
- A value its `displayFormat` cannot read, `"n/a"` in a date column, is shown. The cell was empty. `"2026-01-02"`
  shows that day in every time zone.
- A column with values of several types sorts by type: missing, number, date, text, boolean.
- The search and the text filter look at a `Date` in a column without a format as the cell shows it: `1/2/2024`
  finds it, and `jan` does not any more.
- The text `"0"` in a `"boolean"` column is false, as `"false"` and `"no"` are, and so is `gridBoolean("0")`.

**Callbacks**

- `onEdit` is no longer called for `Delete` on an empty cell.
- `onInvalidEdit` is also called when the row or column of an open editor was removed and something had been
  typed. Look at `reason` if you only expect refused values.
- `onVisibleRowsChange` no longer fires when a column is resized or moved. It does fire for `setRows()` after
  an edit.
- `onColumnsChange` is not called when the columns are equal to the ones the grid has.
- `onAddRows` and `onDeleteRows` have `provisional: true` for the blank row of `↓` and `Tab`. If you save on
  them, skip those, or use `onDataChange`.
- When new data closes an open editor, `onFocusChange` and `onVisibleRowsChange` come before its `onEdit`.
- `newColumn` gets another index on every call, also within one paste.
- `paste()` rejects when `onEdit` throws. It resolved to `false`.

**Focus and keyboard**

- **`Tab` in the last cell leaves the grid**, and `Shift+Tab` in the first one. `tabWraps: true` brings the old
  behavior back. With `canAddRows`, `Tab` in the last cell adds a row as before.
- **Typing on a focused cell scrolls it into view and opens the editor there**, and so does `startEdit()`.
- An edit that is closed by a scroll leaves the focus in the grid, where it was lost. A letter typed while the
  cell is still out of view goes on with that text.
- A key that moves the focused cell takes the focus from a link or button inside a cell back to the grid.
- **`setRows()` and column changes do not scroll to the focused cell.** Only a sort, a search or a filter
  does. Call `scrollToRow()` if you relied on it.
- An open editor follows its row when the rows change, instead of staying at its position. When its row is
  gone the edit is cancelled.
- A stored `focus` goes to the row with its key, and a range whose corners have moved becomes one cell.
- On a Mac, `Cmd` works like `Ctrl` for every key of the grid.
- A closing menu or popover gives the focus back only if nothing else has taken it.
- The focused cell has an `id`, `avg-cell-…`, for screen readers. A snapshot test sees it.
- For tests that look elements up by role: a filter's checklist is a `listbox`, the rows of a menu are
  `menuitem`, and the body of a chip is a `button`.

**Options**

- **`setOptions()` refuses what `create()` refuses**, and changes nothing then. A `rowHeight` of `-5` or a
  `getRowKey` that is not a function was stored without a word, and `rows: null` was ignored.
  In React a refused prop is written to the console and left out; on the first render it throws, as before.
- `addColumns()` throws for a key that another column has.
- Rows that share an `id` the grid chose as the key get different keys, with a warning. Pass `getRowKey`.
- `setColumns(getColumns())` no longer searches and filters again when only something *behind* a column's
  function changed. Use `setRows(getRows())`.
- Deleting rows no longer sorts and filters the others again. A row you changed in place keeps its place until
  `setRows()` or the next sort, search or filter.
- A filter or a sort whose column is not in the grid is accepted back by `setFilters()` and `setSort()`. It
  threw. Both stay until you clear them.
- Filters stored by this version are not read by an older one.

**Layout**

- A percentage column is never narrower than 20 px. When there is no room the grid scrolls sideways.
- A grid with `growToHeight` and a horizontal scrollbar is higher by the scrollbar, 15 px on Windows, unless it
  is at its maximum. The same for the width with `growToWidth` and a vertical one.
- `fitToWidth` lets the grid scroll when the columns do not fit. It does not stretch fixed widths, and never
  did: give one column `width: "100%"`.

**Types**

- `DisplayFormat` no longer has `date:…` and `utcToLocal:…`, which drew empty cells. Use `formatValue`.
- `grid.model.events` no longer has `onRowsAdded` and `onRowsDeleted`. Use `onDataChange`.
- `grid.model` no longer has `rowKeyAt`, and `grid.model.models.selected` no `setRowSelected`. Nothing used them:
  call your `getRowKey`, and `toggleSelected()`.
- `InvalidEditEvent.reason` is required, which matters to code that builds such an event, a test for example.
- `PAINT_PATH_CALLBACK_KEYS` has `onDataChange`. An adapter of your own installs a proxy for it only when the
  host passes one.
