# Decisions that still bind

What was decided about av-grid, and why, in one line each. A change that goes against one of these is a
change of the decision: ask first, and edit this page. The number is the task; the full reasoning is in the
plan with that task, see [history.md](history.md).

What the code does today is in [api.md](api.md) and [capabilities.md](capabilities.md), and the three rules
of the render path are in [invariants.md](invariants.md). They are not repeated here.

## The API

| Decision | Why | Task |
|---|---|---|
| `key` and `name`, no aliases | Two spellings of one thing drift apart in examples and generated code | plan 1 |
| The grid owns its state. Every piece of it is an option, a getter, a setter and a callback | A page without a framework has nowhere to keep it. A host that wants to can still hold it | 6, 10 |
| Every setter compares **values** and returns early on no change | It is what ends the loop when a host echoes a callback back. Removing one hangs a React page | 15, 39, 78 |
| One way to do one thing: `render` is the one content hook, `editor` the one editor hook | The reference had two of each | 1, 22 |
| No registration calls, no plugin system. A hook is a property of a column or an option | Nothing to call in the right order; reuse is a shared `const` | 22, 23 |
| An option is not needed to turn on what its data already says: `group` shows the band | An option that silently does nothing without another one is a trap | 47 |
| `can*` options govern the user's gestures only. Methods always work | Your own code must not need a permission from your own options | 14 |
| Callbacks that can refuse come **before** the change, and `false` refuses. `onDataChange` comes after, once per action | A confirm needs the first, a save the second | 14, 84 |
| Host input is checked and throws, and the message has the wrong value, the fix and what is available. Input from the storage is checked one item at a time and dropped with a warning | A typo is a bug its author can fix. An old filter in a user's browser is not | 6, 15 |
| Everything is checked before anything is applied, by one table for `create()` and `setOptions()` | A refused call changes nothing. Two lists of options drifted apart | 81 |
| A key of a row that is not there gives `false`; a key of a column that is not there throws | Rows come and go with the data, a column key is written in the code | 84 |
| A destroyed grid warns once and does nothing; its getters still answer | A late callback must not take a framework's unmount down | 18 |
| Two flat switches instead of an object: `externalFilter`, `externalSort` | Each is useful alone | 51 |
| The type of `sort` follows `multiSort`, and nobody handles a union at run time | No existing host sees another type | 48 |
| No undo in the grid | It writes into the host's rows. A host builds one from `onDataChange` and a copy of its rows: the event has no positions | 84, 86 |
| No escaping or sanitizing beyond plain cells and `highlight()` | The grid shows values as text. Markup that a hook returns is its author's responsibility | owner |
| No `whiteSpaceX`, `columnNoun`, `externalSearch`, `prepare` or `pasteValue` | Each was considered and has an answer that exists already. Do not add one for symmetry | 23, 24, 29, 30, 51 |

## Rows, columns and values

| Decision | Why | Task |
|---|---|---|
| A write is addressed by row key and column key, never by position. Every write goes through `WriteModel` | Host code and new data move the cells while a write is going on | 79 |
| Adding and deleting rows does not filter or sort. Exactly those rows come or go, and a step that adds rows knows them by `RowRef`, not by the index it began with | A row changed in place would appear in the middle of the step, and every index behind it would name another row | 86 |
| `onDataChange` is read from the data when it is sent, not from what was recorded | A callback may have changed the same cells since | 86 |
| While somebody edits, the order of the rows is held. `RowsModel` owns the start and the end of that | A row must not jump away from the value typed into it | 12, 79 |
| An open editor follows its row. When its row is gone the edit is cancelled, and the text goes to `onInvalidEdit` | The text exists nowhere else | 79 |
| The host's own version of a value stands | A host that writes itself knows better | 79 |
| What a value shows, becomes, sorts as and equals is `cellValue.ts` and nowhere else | Eight answers in six files disagreed about `0`, `null` and dates | 80 |
| A number column writes `0` for text that is not a number, and for emptied text. `Delete` writes `null`. `validate` changes that | Decided by the owner | 78 |
| Only text is coerced: `null` set by code stays `null` | — | 80 |
| `validate` gets text, never the value of a copied cell | Existing ones call `.trim()` | 80 |
| A copy carries the values beside the text, with a fingerprint of the text | Another program may have replaced the text | 80 |
| A filter or a sort names a column in the **full** set. Only `searchString` follows the visible columns | `hidden` is about the screen, not about the data | 57 |
| A filter and a sort outlive their column. The grid never drops them, and accepts back what it holds. An unknown key throws | A host may keep such a filter on purpose and show its chip | owner, 84, 85 |
| Every column can be filtered unless it says no | A missing funnel is not noticed | 16 |
| The text filter and the search look at the text on screen | The one rule a user can predict | 52, 54 |
| All text operators are accepted everywhere; only their chips are opt-in | A stored filter must work after the chips changed | 54 |
| The order of a grouped header is a prepared view: groups are gathered, dragging is off, pinned columns cannot be grouped | — | 47 |
| `pinned` is where a column is, `isStatusColumn` is that it is no data | One flag for both cost an identity column its editing and copying | 53 |
| Pinned columns stand at the edge of the array and have a width in pixels | The bands are counted from the ends, and a percentage is of what they leave | 45, 53 |
| A stored column state has the order, `width` and `hidden`, and unknown keys are skipped | What a user can change. The state is older than the columns | 84 |
| The checkbox column is the grid's and not in `getColumns()` | A host would have to put it back after every `setColumns()` | 11 |
| Footer rows are only drawn: they have no `data-row`, so nothing can reach them | An exclusion by structure cannot be forgotten in a new feature | 46 |
| The tree is a gutter. The host makes the flat list | Sorting and filtering a tree is a product of its own | 59 |
| `fitToWidth` does not stretch fixed widths | A grip could not resize a stretched column | 81 |

## Focus, keyboard and accessibility

| Decision | Why | Task |
|---|---|---|
| The root has the browser's focus, never a cell | A cell element is another cell in the next frame | 10 |
| Only the user's sort, search and filter scroll to the focused cell | `setRows()` keeps the scroll position | 81 |
| `Tab` leaves the grid from the last cell. `tabWraps` keeps it | Somebody without a pointer has to get out | 83 |
| A key of an input method is not the grid's | — | 83 |
| A key that comes while an edit is open belongs to the edit. The editor is drawn at once for it, in view | A letter taken for the grid's own ends the edit and replaces what it held | 87 |
| Sorting has no key, and the page says so | There is no standard one while a header cannot have the focus | 49 |
| No row elements, so no claim of a complete ARIA grid | They would cost every scrolled row its few node moves | 49 |
| One id, on the focused cell alone | An id per cell is a write per scrolled cell | 83 |

## Drawing

| Decision | Why | Task |
|---|---|---|
| No class, attribute or listener is put on a cell by a handler. State goes on the model | A repaint overwrites the element, and the pool gives it to another cell | 8 |
| **An attribute that one renderer sets on a pooled cell is set or removed by every other renderer.** The kind of the last user is read from `data-type` before it is overwritten | A data cell kept the tooltip and the children of a header | 61, 62 |
| A `render` that returns an equal node keeps the one in the cell | Hover and selection repaint the row, and a replaced element loses its click | 76 |
| The open editor is one element that `EditingModel` owns. A cell only holds it | The pool would take it away | 12 |
| Overlays (`addOverlay`) for what is no cell: buttons, the group band, `extraElement` | The paint removes only what it has added | 14, 31, 47 |
| Never write the grid's scroll offset back because the container has another one. Wait for the scroll event first | It undid the scrolls of the user | 16, 35 |
| The grid draws its own scrollbars, and leaves the wheel to the browser | Only so a drag cannot show an empty frame; the animation of a wheel cannot be imitated | 65 |
| Measured heights, `followTail` and their observer stay outside the engine's paint | A grid that does not ask for them pays nothing | 34, 84 |
| `invalidate(fromRow)` takes the difference in the number of rows to be at `fromRow`, and keeps the reader at the same rows | It is all the list can know, and it is right for one change at a time | 87 |
| A grid that grows with its content is larger than the viewport by a scrollbar on the other axis | The scrollbar would cover the end of the content, where no scroll brings it out | 87 |
| What the grid writes on a hidden cell is told from what its renderer writes: `display: none !important` | A pooled cell may be hidden twice before it is shown | 87 |
| A host's height function is asked for every row in every frame, unless it carries a `version` | A stale height is worse than 0.3 ms | 82 |
| One stylesheet, injected as the **first** one of the page, without `!important` | A rule of the page with the same weight wins | 9 |
| Every colour is a token that falls back to a `--p-*` one. The script never reads a colour | A change of theme costs no paint | 9 |
| A popover goes into the nearest open `<dialog>`, else on the body. Never anchor one to a data cell | The rest of the page cannot be reached under a modal dialog. A data cell becomes another row | 14a, 63 |

## React

| Decision | Why | Task |
|---|---|---|
| A thin adapter with three lanes: `rows`, callbacks, everything else | No second copy of the state, and nothing that puts it back | 39 |
| A callback is a stable proxy. A function whose mere presence changes the grid is an ordinary prop | A proxy for one that is absent would turn the behavior on | 39, 59 |
| Callbacks that cost work per cell are proxied only when they are there | `PAINT_PATH_CALLBACK_KEYS` | 39, 84 |
| React components as an editor and as a filter body, not as cell content | One at a time and with an end. A root per cell is what the grid exists to avoid | plan 5 |
| A prop the grid refuses on an update is logged and left out | An error out of an effect removes the page around the grid | 81 |

## Packages

| Decision | Why | Task |
|---|---|---|
| Two packages with one version, and av-grid depends on exactly that engine | No matrix of versions to test | 77 |
| The grid imports `av-render-grid`, never a path into `packages/`. The engine never imports the grid | — | 77 |
| av-grid lists the engine's names one by one | Its public surface is decided here | 77 |
| `dist/av-grid.js` has the engine in it, the build for bundlers does not | One file for a page, one engine for an app | 77 |
| No third-party dependency at run time | — | goal |
| `docs/api.md` and `docs/react-api.md` are in the package, and link to anything that is not by URL | An agent reads them in `node_modules` | 85 |
| Every public name is in the reference, and a test checks that | They had drifted | 85 |
| A fix is a patch, new members or a corrected behavior that somebody may notice is a minor, and code that has to be changed is a major | — | releasing |
