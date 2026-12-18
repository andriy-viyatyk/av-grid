# AV-Grid

**av-grid** is a dependency-free, framework-agnostic virtualized data grid written in
TypeScript that renders directly to the DOM. It targets **100,000+ rows** with no lag while
scrolling, selecting a range, or editing.

It is a port of the React grid inside **Persephone**, whose virtualization engine is already
framework-free — this project reimplements its rendering layer in plain DOM so the same
performance is available to any plain-JavaScript page. The first consumer is Persephone
Boards, which are written by AI agents; that shapes the API design.

## 🗺 Where everything is

| Read this | When |
|---|---|
| [`tasks/goal.md`](tasks/goal.md) | **Before starting any work.** The goal, success criteria, the architecture being ported, the per-file port status, the API design principles, and **scope** |
| [`tasks/plan-done-01.md`](tasks/plan-done-01.md) | The finished plan for the port, tasks 1–20. **Read its decision log before starting any task** — it records every deliberate divergence from the reference, several reference bugs fixed rather than carried over, and the traps that each cost a debugging session |
| [`tasks/plan-done-02.md`](tasks/plan-done-02.md) | The finished plan for phase 6, customization, tasks 21–26. **Its decision log applies too** |
| [`tasks/plan-done-03.md`](tasks/plan-done-03.md) | The finished plan for phase 7, the Persephone adoption gaps, tasks 27–32. **Its decision log applies too** |
| [`tasks/plan-done-04.md`](tasks/plan-done-04.md) | The finished plan for phase 8, the Persephone consolidation, tasks 33–37. **Its decision log applies too** |
| [`tasks/plan-done-05.md`](tasks/plan-done-05.md) | The finished plan for phase 9, the React wrapper, tasks 38–43. **Its decision log applies too** |
| [`tasks/plan-done-06.md`](tasks/plan-done-06.md) | The finished plan for phase 10, tasks 44–46 and 49–50: the wide-grid gate, pinned columns, `footerRows`, accessibility. **Its decision log applies too** — and it holds the full designs for the deferred tasks 47–48 |
| [`tasks/plan-done-07.md`](tasks/plan-done-07.md) | The finished plan for phase 11, tasks 47–48: `Column.group` (the two-row header) and multi-column sort. **Its decision log applies too** |
| [`tasks/plan-done-08.md`](tasks/plan-done-08.md) | The finished plan for phase 12, tasks 51–52: `externalFilter` / `externalSort` (the host owns the row set) and the built-in `"text"` filter type. **Its decision log applies too** — including the four review resolutions and the loan-ledger patch record |
| [`tasks/plan-done-09.md`](tasks/plan-done-09.md) | The finished plan for phase 13, task 53: `pinned: "left"` as a data column — sticky split from chrome. **Its decision log applies too** — it supersedes the phase-10 equivalence rule |
| [`tasks/plan-done-10.md`](tasks/plan-done-10.md) | The finished plan for phase 14, tasks 54–55: `blank` / `notBlank` on the built-in `"text"` filter (opt-in chips via `textFilterOps`) and `filterLabel`. **Its decision log applies too** |
| [`tasks/plan-done-11.md`](tasks/plan-done-11.md) | The finished plan for phase 15, task 56: the text filter's input read-only and cleared under a text-free operator, and `avg-text-filter-text-unused` into the DOM contract. **Its decision log applies too** — it refines `plan-done-10.md` decision 5 |
| [`tasks/plan-done-12.md`](tasks/plan-done-12.md) | The finished plan for phase 16, task 57: a filter or a sort on a `hidden` column survives the column being hidden — identity resolves over the full column set (`ColumnsModel.columnByKey`), geometry over the visible one. **Its decision log applies too** |
| [`tasks/plan-done-13.md`](tasks/plan-done-13.md) | The finished plan for phase 17, tasks 58–59: `disableColumnReorder` (header drag-reorder off by host choice, one predicate for the three reorder gates) and `treeColumn` (the tree *gutter* on one column in front of the column's ordinary content, over a host-derived flat row list; the gesture exists only with `onTreeToggle`). **Its decision log applies too** — including the review claims it corrects |
| [`tasks/plan-done-14.md`](tasks/plan-done-14.md) | The finished plan for phase 18, task 60: `headerHeight` — the header *band* sized on its own, defaulting to `rowHeight`, read through `AVGridModel.headerBand()` by the engine's row 0, `HeaderCell` and `GroupHeader`. **Its decision log applies too** — including the two plan claims it corrects |
| [`tasks/plan-done-15.md`](tasks/plan-done-15.md) | The finished plan for phase 19, task 61: a cell recycled from the header no longer carries the header's `title`, `aria-sort` or `draggable` — the shared-pool rule, *an attribute set by any renderer that draws from the pool must be set or removed by every other renderer that draws from it*, stated in `CellPool` and `DataCell`. **Its decision log applies too** |
| [`tasks/plan-done-16.md`](tasks/plan-done-16.md) | The finished plan for phase 20, task 62: a cell recycled from the header no longer keeps the header's *children* — `claim(el, kind)` reads `data-type` before the renderer overwrites it and drops the element-keyed caches (`mode`, `written`, `treeState`) on a kind change; `setMode` trusts `mode`. **Its decision log applies too** — it corrects plan-done-13 decision 59 (the tree content host was rebuilt on every paint until now) |
| [`tasks/plan-done-17.md`](tasks/plan-done-17.md) | The finished plan for phase 21, task 63: every popover was unreachable when the grid sat inside a modal `<dialog>` — `popoverHost()` mounts into the nearest open `<dialog>` above the anchor instead of always on `document.body`. **Its decision log applies too** — including the second point-anchored call site the plan missed |
| [`tasks/plan-done-18.md`](tasks/plan-done-18.md) | The finished plan for phase 22, task 64: `treeColumn.busy` — the chevron *replaced* by a spinner in its own slot while a node's children load, with the gesture off for exactly that long. **Its decision log applies too** — including the `aria-expanded` claim it corrects, the header's ARIA leak it fixes in passing, and the 1.13× a bound thunk cost per scroll frame |
| [`tasks/plan-done-19.md`](tasks/plan-done-19.md) | The finished plan for phase 23, task 65: the grid was blank for the length of a scrollbar drag — it now **draws its own scrollbars**, a pair of empty strips whose drag writes the offset and the cells in one task. **Its decision log applies too** — including the reported cause that measured false, the two wheel-emulation dead ends, and the five-fold paint cost of writing a scrollbar thumb from inside a paint |
| [`tasks/plan.md`](tasks/plan.md) | **The active plan** — phase 24, no open tasks yet: the standing rules and the open questions. Read the archived decision logs before starting anything |
| [`docs/api.md`](docs/api.md) | The complete public surface: options, columns, methods, callbacks, filters, keyboard, CSS tokens, DOM contract |
| [`packages/render-grid/docs/api.md`](packages/render-grid/docs/api.md) | The engine's public surface — `av-render-grid`, its own package since task 77: `RenderGrid`, reuse keys, `keepCellsAttached`, `MeasuredRowGrid`, the cell lifecycle |
| [`docs/react-api.md`](docs/react-api.md) | The React API, agent-focused and self-routing: the `<AVGrid>` component and props, the three update lanes, the instance ref, the filter bar, `reactEditor` / `reactFilterBody`. `docs/api.md` stays vanilla-only |
| [`docs/architecture.md`](docs/architecture.md) | The source tree file by file, and the mapping back to Persephone |
| [`docs/capabilities.md`](docs/capabilities.md) | What the grid does today and what each subsystem measures, by subsystem |
| [`docs/invariants.md`](docs/invariants.md) | The three rules below, in full, with what breaking each one cost |
| [`docs/boards.md`](docs/boards.md) | Running and creating the test boards |
| [`docs/releasing.md`](docs/releasing.md) | Cutting a release: `npm version` → push the tag → Actions publishes. **Read before touching the version, the workflow, or `package.json`** |
| [`tasks/benchmark-results.md`](tasks/benchmark-results.md) | Performance history. **Append a row after any render-path change** |

**[`tasks/plan.md`](tasks/plan.md) is the active plan** — phase 24, with no task written yet. It
carries the standing rules and six open questions (control-size tokens for the popovers' inputs; a
grid-level `textFilterOps` default; `textFilterLabels` for the popover's own chips; a runtime
setter that degrades instead of throwing; a tree row engine in the library; a `title` hook on data
cells).
(Plan 09's earlier open questions 1–5 were removed at a consumer's request, 2026-09-01 —
handled consumer-side; the git history and the archived logs keep them if re-asked.)
A plan is archived as `plan-done-<nn>.md` once
all its tasks are ✅; the next `plan.md` starts at the new phase, carrying forward the standing rules
and a pointer back to the logs. **Every archived
decision log still applies** — they are read before starting a task, not filed away.

The React implementation being ported is `C:\projects\persephone\src\renderer\uikit\AVGrid\` (grid
behaviour) and `…\RenderGrid\` (the virtualization engine); the supporting modules and what became
of each are mapped in [`docs/architecture.md`](docs/architecture.md#reference-implementation--persephone).

> **Persephone is a read-only reference.** Never modify anything under `C:\projects\persephone`.
> Read from it freely; write only inside `C:\projects\av-grid`.

## 📊 Current state

**The port is done** — tasks 1–20, phases 1–5 — and so is **phase 6, customization** (tasks 21–26):
the class hooks, custom cell editors, custom filter types, `copyValue`, `sortValue`, and the docs,
example and board that cover them. There is a working, fast grid with sorting, filtering, selection,
keyboard navigation, editing, clipboard, a context menu, a filter bar, and full theming.

**Phase 7, the Persephone adoption gaps, is done too** (tasks 27–32, shipped as **2.2.0**): the five
additions Persephone's adoption of the library measured against its own call sites —
`highlightString` (mark words without filtering rows), stable `avg-` **ids on every built-in
context-menu item**, `rowNoun` (what this grid calls a row), `whiteSpaceY` (the trailing slack, now
exposed) and `extraElement` (one host element after the last row). All five are additive: no
existing option default, signature or CSS selector moved.

**Phase 8, the Persephone consolidation, is done as well** (tasks 33–37, shipped as **2.3.0** —
see [`tasks/plan-done-04.md`](tasks/plan-done-04.md)): the keyed cell pool, measured row heights,
the scroll-loss fix, after-paint scrolling, and `setOptions` applying shell layout.

**Phase 9, the React wrapper, is done** (tasks 38–43, shipped as **2.4.0** — see
[`tasks/plan-done-05.md`](tasks/plan-done-05.md)): `av-grid/react` is a subpath export of this same
package, with `react`/`react-dom` as **optional** peer dependencies, so a vanilla install pulls in
neither and `dist/av-grid.js` is unchanged. `<AVGridReact>` is a **thin lifecycle adapter, not a
controlled component**: three update lanes (`rows` → `setRows`; callbacks → stable proxies, never
re-sent; everything else → one diffed `setOptions`), the real instance through `ref`,
`<AVGridFilterBar>` for a bar mounted away from the grid, and **`reactEditor` / `reactFilterBody`**
— adapters that mount a React component as a `Column.editor` or a `FilterDefinition.create`, the
two hooks where a React root is safe (singleton, gesture-opened, explicit destroy; cell *content*
stays DOM, that is the pooling invariant). The component is exported as **`AVGrid`**
(with `AVGridReact` as the alias that cannot collide with the class). See
[`docs/react-api.md`](docs/react-api.md).

**Phase 10, the reporting-consumer features, is done** (tasks 44–46 and 49–50, shipping as
**2.5.0** — see [`tasks/plan-done-06.md`](tasks/plan-done-06.md); tasks 47–48 were deferred to
phase 11 by the author). The wide-grid gate proved the thesis holds sideways — **300 columns
scroll horizontally at a 0.99× flat ratio**, `hidden` costs nothing per hidden column, the filter
pass is row-bound. **`pinned: "left" | "right"`** pins columns positionally (right-pinned columns are data —
sorting, filtering, editing and copying like any column, resize grip on their left edge, reorder
confined to the band; `pinned: "left"` shipped as exactly `isStatusColumn`, an equivalence
**deliberately superseded by task 53** — left-pinned columns are data now too, chrome is
`isStatusColumn` alone). **`footerRows`** pins rows to the bottom through the same columns as the
data and is invisible to everything that treats a row as data — the exclusion list is one test
per line. And the **accessibility claim** is now explicit: keyboard-operable (17/17 board checks,
Alt+↓ opens the filter popover, the Menu key opens the context menu at the focused cell) with
`role="grid"`/`gridcell`/`columnheader`, live `aria-rowcount`/`colcount` and `aria-sort` — but
**not a fully conformant ARIA grid**, because there are deliberately no row elements; sorting has
no keyboard binding and says so. Shipping it fixed one engine defect: a cell migrating between
sticky regions in one paint is no longer evicted by the region losing it.

**Phase 11 is done** (tasks 47–48, shipped as **2.6.0** — see
[`tasks/plan-done-07.md`](tasks/plan-done-07.md)). **`Column.group`** is the two-row header: one
string on the columns that belong together and the band appears — no switch, interleaved columns
gathered stably, reorder off while groups show, pinned columns cannot group. The engine was not
touched: row 0 doubles via a per-row `rowHeight` function, grouped headers shrink to its lower
half, and the band is an `addOverlay(el, "header")` **overlay — one div per group, not pooled
cells**, positioned from the engine's own column geometry (aligned to 0.0 px, zero mutations per
scroll frame, measured). **`multiSort: true`** sorts by several columns — arity follows the
option (`sort`/`getSort()`/`onSortChange` hold arrays only when it is on; the single-column path
is untouched by construction), plain click resets, **Ctrl/Cmd+click appends a level**, position
numbers appear only with 2+ sorted columns, `aria-sort` stays on the primary. The list resolves
to one decorate tuple + one composite comparator, so `sortValue` keeps its once-per-row contract.
Sorting still has **no keyboard binding** — Ctrl+click is a pointer gesture; the gap stays named.

**Phase 12 is done** (tasks 51–52, shipped as **2.7.0** — see
[`tasks/plan-done-08.md`](tasks/plan-done-08.md)). **`externalFilter` / `externalSort`** let a
host that filters and sorts server-side keep the whole filter and sort UI while the grid never
re-filters or reorders the page it was handed — two independent flat booleans, the whole change
two guards in `RowsModel`, measured at 100k rows as 12–17 ms per filter change removed down to
0.2–0.4 ms. `FilterDefinition.match` is optional under the flag (typed `match?:` for everyone,
required-ness enforced at `create()`, re-checked when the flag is toggled off), `searchString`
deliberately stays local (`highlightString` is the server-search pairing), and the docs name the
checklist's exact failure under server-filtered rows — pass `onGetOptions`. **`filterType:
"text"`** is the built-in text filter: one full-width input over three operator chips — contains
/ equals / starts with, radio semantics, Enter applies — matching case-insensitively against the
*displayed* text (the search box's projection), with a public JSON value `{ op, text }` a host
reads to build a server predicate. A bare string normalizes to `contains`; trimmed-empty text is
no filter. The needle lowercases once per pass in `filterRows`' resolved tuple, never per row and
never into the value.

**Phase 13 is done** (task 53, shipped as **2.8.0** — see
[`tasks/plan-done-09.md`](tasks/plan-done-09.md)): **`pinned: "left"` as a data column**,
sticky split from chrome. `isPinnedLeft()` stays the *geometry* predicate (the
sticky band, `data-pinned`, `draggable`, the reorder band hit-test); a new `isChromeColumn()`
(= `isStatusColumn === true`) carries the *behavior* — focus, editing, copy, the funnel, the
resize grip, the context-menu column items, the keyboard clamp (now
`AVGridData.firstDataColumnIndex`, computed beside `lastIsStatusIndex`). So `pinned: "left"`
alone is a sticky, unreorderable, otherwise ordinary data column — the identity-column case —
and validation now enforces left-pinned columns are the **leading** run, mirroring the right.

**Phase 14 is done** (tasks 54–55, shipped as **2.9.0** — see
[`tasks/plan-done-10.md`](tasks/plan-done-10.md)). **`blank` / `notBlank`** are two text-free
*state* operators on the built-in `"text"` filter — *is empty* / *is not empty*, testing the same
displayed text the other three compare, empty after trim, `notBlank` the exact complement. The
**chips are opt-in per column** through `Column.textFilterOps` (default: the three comparisons,
so nothing changed for anyone); the **operators are not** — `{ op: "blank" }` validates and
matches on any text column, and the popover shows an applied op's chip even when the column's
list omits it. `TextFilterValue` is now a union discriminated on `op` (a deliberate compile-time
nudge for strict hosts reading `.text`), the operator table lives once in `src/textFilterOps.ts`,
and the checklist's `(null)` / `(undefined)` entries deliberately stay a different notion of
empty. **`filterLabel`** is the host's word on a filter-bar chip: grid-level, runs for every
filter type after a definition's own `label`, receives the built-in text, `undefined` keeps it,
and `describeFilter()` honours it — the bar now builds every chip from that one resolver. Measured
at 100k: the state operators cost at or under `contains`; no render-path file changed.

**Phase 15 is done** (task 56, shipped as **2.9.1** — see
[`tasks/plan-done-11.md`](tasks/plan-done-11.md)): the text filter's input is `readOnly` and cleared
under *is empty* / *is not empty*, and `avg-text-filter-text-unused` is styled and in the DOM contract.
**Phase 16 is done** (task 57, shipped as **2.9.2** — see
[`tasks/plan-done-12.md`](tasks/plan-done-12.md)): **a filter or a sort on a `hidden` column
survives the column being hidden.** A filter's or a sort's
*identity* now resolves over the full column set through `ColumnsModel.columnByKey` — `FiltersModel`,
`setSort`, `SortColumnModel` and `describeFilter` — while `data.columns` stays the geometry; a hidden
column matches and sorts exactly as a shown one (its `formatValue` / `filter` definition, its
`sortValue` / `rowCompare`), and `searchString` stays over the visible columns, which is why
`filterRows` gained an optional trailing `filterColumns`. The unknown-column error is unchanged.
**Phase 17 is done** (tasks 58–59, shipped as **2.10.0** on 2026-09-08 — see
[`tasks/plan-done-13.md`](tasks/plan-done-13.md)). **`disableColumnReorder`** takes header
drag-reorder off by the host's choice through one model predicate the three reorder gates share;
sort, filter, resize and `hidden` are untouched and it flips live. **`treeColumn`** is the tree
*gutter* on one column — indent guides and a chevron or stub, synced in place on the pooled cell —
in front of the column's **ordinary content** (`render`, `formatValue`, the default text) in an
`avg-tree-content` host; the host owns the flat row list and the expanded state, the gesture exists
only with `onTreeToggle` (a presence-sensitive option, lane 3 under React), `chevrons` removes the
slot for the grid or per row, `→` / `←` toggle only where that changes state and otherwise navigate,
and a tree cell copies its `path`. Measured: the gutter costs 1.01× per scroll frame, 0 gutter
mutations on repaint. The tree *engine* stays a non-goal (`goal.md`, open question 5).
**Phase 18 is done** (task 60, shipped as **2.11.0** on 2026-09-09 — see
[`tasks/plan-done-14.md`](tasks/plan-done-14.md)): **`headerHeight`**, the header's own height.
It defaults to `rowHeight` — live, not frozen at create — and is one header *band*, so with
`Column.group` the header is `headerHeight * 2`; footers keep `rowHeight`. One accessor,
`AVGridModel.headerBand()`, feeds the engine's row 0, `HeaderCell`'s two-row offset and
`GroupHeader`'s band, and a grid that never sets it still hands the engine a plain number.
Measured: the band-to-leaf seam 0.00 px at 100k, the per-row height function within frame noise.
**Phase 19 is done** (task 61, shipped as **2.11.1** on 2026-09-11 — see
[`tasks/plan-done-15.md`](tasks/plan-done-15.md)): a data or footer cell recycled from a header
cell no longer keeps the header's `title` (the stale native tooltip a consumer saw), `aria-sort` or
`draggable`. The header and data cells share one unkeyed pool and `release()` hands an element on
as it was left, so **an attribute set by any renderer that draws from the pool must be set or
removed by every other renderer that draws from it** — the rule is now stated in `CellPool` and
`DataCell`, and tested through the pool. Measured: 38 of 574 data cells stale before, 0 after; the
100k gate unmoved.
**Phase 20 is done** (task 62, shipped as **2.11.2** on 2026-09-14 — see
[`tasks/plan-done-16.md`](tasks/plan-done-16.md)): the same defect one layer in — a data, footer or
tree cell recycled from a header kept the header's *children* whenever its own markup rendered to
the same string as before, because `DataCell`'s element-keyed caches (`mode`, `written`,
`treeState`) outlived the header's visit and `renderDataCell` overwrote `data-type`, the only
evidence of it, before checking. Now `claim(el, kind)` reads the attribute first, the way
`HeaderCell` always has, and drops the caches on a kind change. The same change fixed a second
defect it exposed: the tree content host has no `data-type`, so it had been emptied and rebuilt on
every paint. Measured: 70 of 275 data cells showing header children before, 0 after; a tree
`refresh()` 48 child-list mutations before, 0 after; the 100k gate unmoved.
**Phase 21 is done** (task 63, shipped as **2.11.3** on 2026-09-16 — see
[`tasks/plan-done-17.md`](tasks/plan-done-17.md)): a grid inside a `<dialog>` opened with
`showModal()` had **no usable context menu and no reachable filter popover**. `Popover` mounted on
`document.body`, and a modal dialog is in the browser's **top layer** and makes the rest of the
document inert — so the popover was built correctly and was then invisible and unclickable, with
no error. It now mounts into the **nearest open `<dialog>` above its anchor**, and on
`document.body` when there is none: auto-detected, no new public option, nothing asked of the
host. An element anchor answers for itself, so the funnel, the filter-bar chip and the cell
dropdown needed no change; the two *point*-anchored callers — the context menu, and the point arm
of the public `showFilterPopover` — pass the grid root's answer. Escape still closes the popover
and leaves the dialog standing. Verified by hit-testing a real `showModal()` dialog
(`examples/16-dialog.html`), because happy-dom has no top layer and no inertness.
**Phase 22 is done** (task 64, shipped as **2.12.0** on 2026-09-21 — see
[`tasks/plan-done-18.md`](tasks/plan-done-18.md)): **`treeColumn.busy`**, for a tree whose deepest
level is fetched when a node is expanded. While the host says a row is loading, the chevron is
**replaced** by a spinner in the same slot — not joined by one, because a spinner beside a live
chevron leaves the toggle armed and a reader whose rows have not moved presses again — and the
gesture goes with it through the existing `interactive` flag, so the pointer and the keyboard come
off together. The slot keeps its `data-part` and its 16px box, so nothing shifts (measured: 0 px);
the cell carries `aria-busy` and keeps `aria-expanded` saying what the node is. Nothing polls: a
`busy` set inside `onTreeToggle` is picked up by the repaint that already follows the callback. The
built-in spinner is Persephone's `ProgressIcon`, copied with its `steps(10)` timing so the dial
ticks once per spoke, and `treeColumn.spinner` replaces it with the host's own markup or element.
Two defects fixed in passing: the branch restoring the chevron had to learn about `busy` or a row
would come back from its fetch still spinning, and the **header**, which shares the cell pool and
has no `claim()`, had been leaking a tree cell's `aria-expanded` since task 59. Measured: the
gutter back at **1.00×** per scroll frame after a per-paint closure was removed (it cost 1.13×),
0 gutter mutations, the 100k gate unmoved.
**Phase 23 is done** (task 65, shipped as **2.12.1** on 2026-09-24 — see
[`tasks/plan-done-19.md`](tasks/plan-done-19.md)): dragging the scrollbar of a 100,000-row grid
left it **blank for the length of the drag**. A browser scrolls a viewport on the compositor and
tells JavaScript afterwards, so for one frame the content has moved and the cells have not; at
wheel speed `overscanRow` covers that frame, but a drag can cross thousands of rows in one frame
and expose a viewport sharing no row with the last, which no runway can cover. **The grid now
draws its own scrollbars** — one **empty strip** per axis, holding a spacer and no cells — while
the viewport keeps its native scrolling so the wheel and the trackpad stay on the compositor with
the browser's own animation. A strip's scroll event writes the viewport's offset, recomputes and
paints **in one task**, so the two can never be a frame apart; because a strip holds nothing, the
browser scrolling it exposes nothing. Blank probes went **100 % → 0 %** on a drag and 25 % → 0 %
on a fast scroll, with the 100k gate unmoved (0.210 / 0.195 ms a paint against 0.207 / 0.193,
0.93× flat, 60 / 60 fps, 0 pool misses). The reported cause — *"the paint lands one frame
late"* — measured **false** (149 of 149 paints already ran at the first opportunity after their
scroll event) and the prototype built on it changed nothing an eye could see; `overscanRow` keeps
its default of 4, since its remaining job is the wheel.

**Phase 24 shipped in 2.14.0** (tasks 69–75): checklist search matches every word in any order;
filter bars can pin chips and option lists can show per-row counts or filter multi-valued columns;
`initialScroll` and `onScrollChange` expose viewport restoration and observation; and
`Popover.onOpenChange()` reports library-wide popover transitions.

**Task 77 (unreleased; ships as 2.15.0): the engine is its own package, `av-render-grid`.** It lives
in `packages/render-grid/` (an npm workspace; av-grid stays at the root), is versioned in
**lockstep** with av-grid, and av-grid depends on exactly its own version and re-exports every
engine name it exported before (the export list is byte-identical to 2.14.1). `dist/av-grid.js` and
`dist/av-grid.umd.cjs` stay self-contained for boards and CDN users; bundlers get
`dist/av-grid.module.js`, which imports the engine by name, so an app using both packages has one
engine. Grid code imports `av-render-grid`, never a path into `packages/`. The decisions are D1–D6
in [`tasks/plan.md`](tasks/plan.md#task-77--the-engine-as-its-own-package).

**Every piece of grid state is an option, so every piece of it is a prop.** `focus` was the last
one that was not, and it joined them in the same release: `sort`, `filters`, `selected`,
`searchString` and `focus` may all be held in host state and echoed straight back, because each
setter guards on **value** and returns early on no change — which is what makes the round trip
terminate. Those guards are load-bearing; `src/react/AVGridReact.test.tsx` and
`src/model/FocusModel.test.ts` drive the full loop so that removing one fails a test rather than
hanging a consumer. **`isDragging` is the exception**: it belongs to the pointer, and a
host-supplied focus never sets it.

**The gate holds at 100,000 rows**: first paint ~6 ms, 60 fps at the top and at row 99,000, a
flat-cost ratio around 1.0×, and a full repaint of every visible cell doing **zero DOM mutations**.
Per-subsystem gates and every measured number are in
[`docs/capabilities.md`](docs/capabilities.md).

**Open question**, not urgent:

- Whether the `--avg-*` defaults should move to `:root`, so an ancestor's `--avg-*` works. Today an
  ancestor's `--p-*` reaches everything and its `--avg-*` is shadowed — see
  [Theming](docs/capabilities.md#theming).

## Commands

```
npm test              # vitest, all tests
npm run test:watch
npm run typecheck     # tsc --noEmit, strict
npm run build         # typecheck + the engine package + core lib (ESM + UMD + module) + dist/react.js + dist/av-grid.css
npm run build -w av-render-grid   # the engine package alone → packages/render-grid/dist/
npm run build:board   # bundle into each board's lib/ (RenderGridTest gets the engine alone)
```

Tests sit next to their subject as `*.test.ts`, in the node environment — except
`RenderGrid.test.ts`, `AVGrid.test.ts` and `react/AVGridReact.test.tsx`, which opt into happy-dom
with a per-file `// @vitest-environment happy-dom` docblock. `npm test` runs both packages' tests
(the engine's are under `packages/render-grid/src/`).

`npm run build` builds the engine package first (`packages/render-grid/dist/`), then the core in two
shapes — `dist/av-grid.js` / `dist/av-grid.umd.cjs`, **self-contained** with the engine bundled in
(what boards and CDN users download), and `dist/av-grid.module.js` from
[`vite.config.module.ts`](vite.config.module.ts), with the engine **external** (what the `exports`
map gives a bundler) — and the React entry (`dist/react.js` + `dist/react/*.d.ts`) from
[`vite.config.react.ts`](vite.config.react.ts), which keeps `react` and the core **external** and
imports `./av-grid.module.js` — the react bundle must never contain a second copy of the grid.

## Test boards — how to actually run the grid

happy-dom does **no layout**, so a green suite says nothing about whether the grid renders or
performs. The boards under `test-boards/` are the real browser: [`RenderGridTest/`](test-boards/RenderGridTest/CLAUDE.md)
(`window.bench`, the 100k gate), [`AVGridBoard/`](test-boards/AVGridBoard/CLAUDE.md) (`window.avg`,
the whole grid), [`CustomizationBoard/`](test-boards/CustomizationBoard/CLAUDE.md)
(`window.custom`, 29 pass/fail claims from the docs) and [`ReactApp/`](test-boards/ReactApp/CLAUDE.md)
(`window.__grid`, the React wrapper under a real React 19 — a Vite dev app, not a board:
`npm run dev` there, then `open_url`; `av-grid` is aliased to `src/`, so **no build step**).

```
npm run build:board                     # each lib/ is a gitignored build artifact
open_board { path: ".../test-boards/AVGridBoard" }
browser_evaluate { pageId, expression: "window.avg.runBenchmark(100000)" }
browser_take_screenshot { pageId }      # a11y snapshots hide layout bugs — look
```

Boards do not auto-reload: apply file edits with **`board_refresh { pageId }`**, and run
`npm run build:board` first after editing `src/`. Full guide, including how to scaffold a new
board so it is trusted: [`docs/boards.md`](docs/boards.md).

## Working agreements

- **TypeScript**, strict mode. The library ships its own type definitions.
- **No third-party runtime dependencies.** The one runtime dependency is first-party: the engine,
  `av-render-grid`, built from this repo and versioned in lockstep. Dev dependencies (build, test,
  lint) are fine.
- **The API is designed for an AI agent to use without reading docs.** This governs every
  interface decision — see *Who this API is for* in [`tasks/goal.md`](tasks/goal.md#who-this-api-is-for--read-this-before-designing-anything).
- **Design the API before implementing it.** For any new public surface, write the usage
  snippet first — the one that would appear in `examples/`. If the snippet is awkward to
  write or needs explaining, fix the API before writing the code behind it.
- **Measure, don't assume.** After any change to the render path, re-run the benchmark board
  and append a row to [`tasks/benchmark-results.md`](tasks/benchmark-results.md). A regression
  there is the only kind of bug that matters for this project's purpose. It has already earned
  its keep once: it found a 12× cost on full repaints that no unit test could have seen.
- **Verify in a browser, not only in tests.** happy-dom does no layout, so a green suite can
  sit on top of a grid that renders as a blank box. Before calling UI work done, open the
  board, screenshot it, and look.
- **Port behavior, improve structure.** Do not transliterate React idioms into DOM code. The
  models are worth keeping close to the original — the render layer should be written fresh.
- **Read the reference before writing.** The Persephone files are the specification. When
  behavior is unclear, read the original rather than inventing.
- **Ask before adding a feature** that is not in the scope section of
  [`tasks/goal.md`](tasks/goal.md#scope).

## Three invariants that carry the performance

Everything else is ordinary code. These three are not — each is easy to break with a change that
looks like a cleanup, and breaking any one costs the project its reason to exist. **The full
version, with what each one cost to learn, is [`docs/invariants.md`](docs/invariants.md) — read it
before changing `packages/render-grid/src/render/` (the engine) or `src/view/`.**

**1. The scroll offset stays out of `inputChanged()`.** Scrolling goes through
`onScroll → updateRenderInfo(undefined, direction)`, which renders only the newly exposed cells.
Adding the offset "for symmetry" rebuilds every visible cell 60 times a second.

**2. A cell renderer resolves its element in this order:**

```js
const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
```

`previous` is the element already at this coordinate — using it means the paint does **no** DOM
insertion or removal, and focus, an open editor and transitions all survive. `recycle()` comes back
**dirty**, so overwrite every property you set. Dropping `previous` costs ~12× on full repaints and
breaks editing; dropping `recycle` allocates on every scroll frame. Two corollaries:

- **A cell that owns something cannot rely on its own repaint to hear that it lost it** — a long
  scroll *evicts* the element instead of repainting it, and a renderer is never called for that.
  Ask the render window on the scroll.
- **The stylesheet has to position what a renderer returns absolutely**, and anything inserted
  between the host and the grid root must carry the root's `flex: 1 1 auto`. Both failures render
  wrong while every benchmark stays green.

**3. Listeners go on the root, never on a cell.** `GridInteractions` binds ten listeners for the
whole grid and resolves each event by reading `data-row` / `data-col` / `data-column-key` off the
nearest cell. This is a correctness requirement of pooling, not an optimization. So: **state a
handler wants to show goes on the model, not on the element** (a repaint reassigns `className`),
and **an affordance *inside* a cell must be resolved on `pointerdown`, never `click`** — a real
press repaints the cell in between, so the element the press landed on is gone by the time `click`
fires. A test that dispatches all three in one task cannot catch it; there has to be a frame in the
middle.
