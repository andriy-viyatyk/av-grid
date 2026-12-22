# av-grid — Implementation Plan 20: phase 24

Tasks 66–77 have shipped, through 2.15.1. Tasks 78–86 go out together as 2.16.0. This plan holds the
standing rules and the open questions, and is where the next task is written. What was decided before and
still binds is in [`docs/decisions.md`](../docs/decisions.md): read its section before you start.

## Ground rules (standing, carried forward)

- Everything is additive; the version follows [`docs/releasing.md`](../docs/releasing.md). What a consumer may
  notice goes into [`CHANGELOG.md`](../CHANGELOG.md) with the change, and a decision that binds later work into
  [`docs/decisions.md`](../docs/decisions.md).
- The core stays dependency-free; every new option reaches the React wrapper through lane 3 (or
  lane 2 for a callback) — verify by test.
- Design the API before implementing it; measure, don't assume (benchmark row per render-path
  change); verify in a browser, not only in tests.
- No consumer names in this repo.
- **Ask before adding a feature** that is not in this plan or in [`goal.md`](goal.md#scope).

## Task tracker

| # | Task | Status |
|---|------|--------|
| 1–65 | Phases 1–23 | see `plan-done-01.md` … `plan-done-19.md` — ✅ Done |
| 66 | The dropdown editor fits its options: no scrollbar on a short list, no search box up to ten options | ✅ Done |
| 67 | `Column.hideZero` — a numeric column shows its zeros as empty cells | ✅ Done |
| 68 | The options editor redesigned: text typed in the cell over a filtered list, strict by default, `Column.freeText` for suggest mode | ✅ Done |
| 69 | A popover placed beside its anchor (a submenu) is capped to the viewport height and scrolls, instead of hanging off the bottom | ✅ Done |
| 70 | The dropdown editor's first and last rows clear the popover's rounded corners: the active row's outline is no longer cut off | ✅ Done |
| 71 | Checklist search matches multiple words in any order | ✅ Done |
| 72 | Pinned filter chips, option counts, and multi-valued filter columns | ✅ Done |
| 73 | Initial scroll position, scroll-change callback, and exact-optional option types | ✅ Done |
| 74 | Public subscription to popover open/close transitions | ✅ Done |
| 75 | A grid created in a host that is not displayed fills the host once it is shown, instead of keeping the 400px fallback for good | ✅ Done |
| 76 | The first click on an element returned by `render`, in a row that is not selected yet, reaches `onCellClick`: a repaint keeps an equal render node instead of replacing it | ✅ Done |
| 77 | The engine as its own package, `av-render-grid`, built and published from this repo; `av-grid` depends on it | ✅ Done (2.15.0) |
| 78 | Code review 2026-12-22, step 1: stop the data loss. Eleven defect fixes in pasting, cutting, editing, stored filters, row keys and column changes | ✅ Implemented — for 2.16.0 |
| 79 | Code review 2026-12-22, step 2: writes go to the right cell. An edit session addressed by key, one batch for every multi-cell write, and a clear end for the held row order | ✅ Implemented — for 2.16.0 |
| 80 | Code review 2026-12-22, step 3: clipboard and values. One module for what a value is, one table for what is on the clipboard, and a copy between grids that keeps the values | ✅ Implemented — for 2.16.0 |
| 81 | Code review 2026-12-22, step 4: options, focus and layout. One table for what every option is, a focus that is found by its key and scrolls only for the user, and columns that cannot disappear | ✅ Implemented — for 2.16.0 |
| 82 | Code review 2026-12-22, step 6: performance. The row layout is kept between frames, and a column change filters and sorts only when it is about the rows | ✅ Implemented — for 2.16.0 |
| 83 | Code review 2026-12-22, step 8: keyboard, IME and accessibility. Tab leaves the grid, an input method keeps its keys, the focused cell is announced; and the open low bugs | ✅ Implemented — for 2.16.0 |
| 84 | Code review 2026-12-22, step 7: the API for consumers. `onDataChange`, the column layout as data, access by key, `getCellAt`, `menuIcons`, `followTail`, and a filter that outlives its column | ✅ Implemented — for 2.16.0 |
| 85 | Code review 2026-12-22, step 5: documents and package. Every document against the code, a changelog, the decisions in one place, `applyCellStyle`, and types that resolve in Node | ✅ Implemented — for 2.16.0 |
| 86 | The last look at the data half before the release: the grid's own inserts and deletes move no other row, `onDataChange` says what the data holds, and `rowKey` is the key of the moment | ✅ Implemented — for 2.16.0 |
| 87 | The last look at the view, the engine and the package before the release: typing on a cell that is not on screen, `invalidate` and the reader, pinned columns, `growToHeight` with a scrollbar, hidden cells | ✅ Implemented — for 2.16.0 |

## Task 77 — the engine as its own package

**Asked for by the author (2026-12-18).** The virtualization engine is useful without the grid: a
virtualized list, a combobox's dropdown, a log view, a tile view, a planned form-control library.
Today such a consumer installs or vendors all of `av-grid` to get it. The engine becomes a
second package, **`av-render-grid`**, which `av-grid` depends on. Both live in this repo and are
built, tested, versioned and published from it.

**No public surface changes for `av-grid`.** Everything `src/index.ts` exports today is still
exported, re-exported from the new package, and the files a board or a CDN user downloads keep
their names and stay self-contained. So the release is a **minor**: it adds a package and changes
nothing.

### Why it is cheap

The engine was kept apart while it was ported, so there is nothing to cut. Outside its own folders
`src/render/` and `src/measured/` import exactly three things:

| Import | Used by | After the split |
|---|---|---|
| `Model`, `Unsubscribe` from `core/observable.ts` | `RenderGridModel`, `RenderGrid` | moves to the engine. `Observable` and `Model` are already public. The three grid files that use them import from `av-render-grid` |
| `AsyncRef` from `core/AsyncRef.ts` | `RenderGridModel` | moves to the engine; still public |
| `debounce` from `core/utils.ts` | `measured/` only | moves with `measured/` as an internal helper, not exported |

The engine has **no CSS**: it sets its layout inline (83 style writes in `RenderGrid.ts`), and the
one stylesheet rule that names it (`[data-type="render-grid"].avg-grid`) is the grid's theming
and stays in `av-grid`.

**Measured on 2026-12-18** (Vite lib build of the current source, ESM, es2022):

| Bundle | Minified | Gzipped |
|---|---|---|
| Engine alone (`render/` + `measured/` + `observable` + `AsyncRef`) | 47 KB | 11.7 KB |
| Whole `av-grid` | 291 KB | 74 KB |

A board that needs only the engine vendors about one sixth of the bytes.

### What moves

To `packages/render-grid/src/`, with `git mv` so `git log --follow` keeps the history:

- `src/render/*`: `RenderGrid`, `RenderGridModel`, `CellPool`, `renderInfo`, `rerender-check`,
  `types`, and their tests
- `src/measured/*`: `MeasuredRowGrid`, `MeasuredRowHeights`, and their tests
- `src/core/observable.ts`, `src/core/AsyncRef.ts`, and their tests
- `debounce`, out of `src/core/utils.ts` (delete it there if nothing else uses it)
- `docs/api.md` § *The engine* (line ~2813 to the end of the `RerenderInfo.fromRow` section), which
  becomes the engine's `docs/api.md`. The grid's `api.md` keeps a short pointer section in its
  place

**Stays in `av-grid`:** `VirtualList`, `Popover` and `Menu`. They are built on the engine but
styled by `av-grid.css`, with `avg-` classes and the grid's icons. The engine stays style-free. See
open question Q1.

### Decisions (confirmed by the author, 2026-12-18)

| # | Proposal | Why | Alternative |
|---|---|---|---|
| D1 | Package name **`av-render-grid`** (unscoped; free on npm as of 2026-12-18) | Reads as part of the av-grid family; matches the class name | `av-grid-engine`; or a scope, `@andriy-viyatyk/render-grid` |
| D2 | **Layout: `av-grid` stays at the repo root; the engine is a workspace at `packages/render-grid/`.** The root `package.json` gains `"workspaces": ["packages/render-grid"]` and stays the publishable `av-grid` (its `files: ["dist"]` keeps `packages/` out of the tarball) | Every existing path stays true: `src/`, `docs/`, `examples/`, `test-boards/`, the workflows, `CLAUDE.md` and twenty decision logs. Only the engine's paths move | The textbook `packages/av-grid` + `packages/render-grid`, which moves every av-grid path for no functional gain |
| D3 | **Lockstep versions.** Both packages always carry the same version, one `npm version` bumps both, one `v*` tag publishes both, and `av-grid` depends on the engine at that **exact** version. The engine's first release is the next av-grid version (2.15.0), not 1.0.0 | One release flow, one tag, no compatibility matrix; `av-grid` can never meet an engine it was not tested with. The cost: the engine sometimes gets a release with no change in it | Independent versions with per-package tags (`render-grid-v1.0.0`): two release flows and a compatibility range to maintain |
| D4 | **Two builds of the grid's ESM.** `dist/av-grid.js` and `dist/av-grid.umd.cjs` stay **self-contained**, with the engine bundled in. A new `dist/av-grid.module.js` imports the engine by name (`av-render-grid` external), and the `exports["."].import` and `module` fields point at it | The single-file downloads are what boards and CDN users use: the boards catalog vendors the **unpinned** `av-grid.umd.cjs`, and the examples vendor `av-grid.js`, so those must keep working as one file. A bundler, on the other hand, should share one engine between `av-grid` and a direct `av-render-grid` import, not ship it twice with two `Model` classes | Bundle the engine into every build. Simpler, but an app using both packages ships the engine twice |
| D5 | `dist/react.js` imports `./av-grid.module.js` (its `output.paths` rewrite), not `./av-grid.js` | It must load the same file the `"."` export resolves to, or `av-grid` and `av-grid/react` give an app two grid instances, the exact failure `vite.config.react.ts` exists to prevent | — |
| D6 | Engine artifacts: `dist/render-grid.js` (ESM), `dist/render-grid.umd.cjs` (UMD, global **`AVRenderGrid`**, class `AVRenderGrid.RenderGrid`), `dist/index.d.ts`, and its own `version` export | Same shape as av-grid's, so vendoring instructions carry over. Not `RenderGrid` as the global, because the namespace and the class would share a name | — |

### Implementation plan

1. **Workspace.** Create `packages/render-grid/package.json`: name, the lockstep version, `type: "module"`,
   an `exports` map (`.` → types / import / require), `files: ["dist"]`, the same `license`,
   `repository` (with `directory: "packages/render-grid"`), `homepage` and keywords, and no
   dependencies. Add `"workspaces"` to the root manifest and `"av-render-grid": "<exact version>"`
   to its `dependencies`. Run `npm install` so the lockfile gains the workspace and
   `node_modules/av-render-grid` links to it.
2. **Move the files** (*What moves*, above) with `git mv`, then fix the imports. The engine's files
   import each other relatively. Grid files import from `"av-render-grid"`, never by a relative
   path into `packages/`. `grep -rn "render/\|measured/\|core/observable\|core/AsyncRef" src`
   must come back empty.
3. **Engine entry, `packages/render-grid/src/index.ts`:** exactly the engine block of today's
   `src/index.ts` (*the engine*, *measured row heights*, `Observable`/`Model`/`AsyncRef` and their
   types, `export * from "./types"`) plus `export const version`.
4. **Grid entry, `src/index.ts`:** replace those blocks with re-exports from `"av-render-grid"`,
   keeping every name and the `defaultColumnWidth` / `defaultGridColumnWidth` pair exactly as they
   are. **Check:** a script diffs the export names of `dist/index.d.ts` before and after; the list
   must be identical.
5. **Source resolution in dev and tests.** Alias `av-render-grid` to
   `packages/render-grid/src/index.ts` in `vite.config.ts` (beside the existing `av-grid` alias)
   and in `tsconfig.json` `paths`, so tests, boards and the ReactApp never need a build step.
   `tests/types/tsconfig.json` maps it to the engine's `dist/index.d.ts`.
6. **Builds.**
   - Engine: `packages/render-grid/vite.config.ts` (ESM + UMD) and a `tsconfig.build.json` for its
     declarations, with the same `rootDir` reasoning as the root one.
   - Grid: the existing config keeps producing the self-contained `av-grid.js` / `av-grid.umd.cjs`.
     A new `vite.config.module.ts` produces `av-grid.module.js` with `external: ["av-render-grid"]`.
   - `vite.config.react.ts`: `output.paths` points at `./av-grid.module.js` (D5).
   - Root `build` script: the engine first (`npm run build -w av-render-grid`), then the grid's
     existing steps plus the module build.
   - `build:board:render`: builds the **engine** package into `test-boards/RenderGridTest/lib/`,
     and the board's four scripts import `./lib/render-grid.js`. This is the proof that an
     engine-only board works.
7. **Tests.** Root `npm test` runs both packages: vitest `include` covers `packages/*/src/**`.
   The engine's tests keep their `// @vitest-environment happy-dom` docblocks. Extend the
   version-agreement test (`src/AVGrid.test.ts:1262`) to the engine's `package.json`, its `version`
   export, and the root's `dependencies["av-render-grid"]`.
8. **Versioning, `scripts/sync-version.mjs`.** From the root version, also write
   `packages/render-grid/package.json` `version`, the engine's `version` constant and the root's
   exact dependency. Then run `npm install --package-lock-only --ignore-scripts`: without it the
   lockfile still names the old workspace version and `npm ci` fails in the release run. The
   `version` lifecycle script `git add`s the engine manifest, its `src/index.ts` and
   `package-lock.json`.
9. **Release, `.github/workflows/release.yml`.**
   - The tag check compares the tag against **both** manifests and the root's dependency.
   - After `npm test` and `npm run build`, publish the **engine first**
     (`npm publish -w av-render-grid --provenance --access public`), then the grid.
   - `docs/releasing.md` gains a recovery row: if the engine published and the grid did not, that
     version is spent for both, so ship the next patch.
   - **One-time manual step:** npm attaches a trusted publisher to an existing package, so the
     engine's very first version is probably published by hand (`npm publish -w av-render-grid`,
     logged in as the maintainer), then configured on npmjs.com like `av-grid`'s. Confirm against
     npm's current docs at the time.
10. **Pages (`pages.yml`).** Add `packages/**` to the trigger paths and copy the engine's `dist/`
    into the site. Adding an engine example page is optional.
11. **Docs.**
    - A new `packages/render-grid/README.md` for npm, with install, vendoring and a 15-line
      virtualized-list example.
    - The moved `packages/render-grid/docs/api.md`, written for an agent like the grid's.
    - Pointers in the root `README.md` and in `docs/api.md` § *The engine*.
    - Update `docs/architecture.md`, the source tree in `CLAUDE.md`, and the *Commands* section
      (`-w` flags).
    - The working agreement *"No runtime dependencies"* becomes *"No third-party runtime
      dependencies"* (the engine is first-party, lockstep).
12. **Measure.** The render path is moved, not changed, but the bundling is new. Run the 100k gate
    on `RenderGridTest`, now built from the engine package, and append a benchmark row. Then open
    `AVGridBoard` and the ReactApp and take a screenshot of each.
13. **Dry runs.** Run `npm publish --dry-run` for both packages and review both file lists and
    tarball sizes. The engine's tarball must contain no grid code, and the grid's no `packages/`.

### Acceptance criteria

- `npm test`, `npm run typecheck` and `npm run build` pass from the root and cover both packages.
- `dist/index.d.ts` of `av-grid` exports exactly the same names as 2.14.1.
- `dist/av-grid.js` and `dist/av-grid.umd.cjs` load as single files with no import of
  `av-render-grid`, while `dist/av-grid.module.js` imports it and does not contain the engine.
- `RenderGridTest` runs from the engine package alone, and its 100k gate is within noise of the
  last benchmark row.
- One `npm version minor` bumps both manifests, the engine's dependency entry and the lockfile in
  one commit, and the tag's release run publishes both packages.

### What was verified (2026-12-18)

- `npm test`: 34 files, 1,294 tests (the engine's tests run from `packages/render-grid/src/`, plus a
  new lockstep-version test). `npm run typecheck` and `npm run build` pass.
- `dist/index.d.ts` and `dist/react/index.d.ts` export exactly the names 2.14.1 did (224 and 9),
  diffed by a TypeScript-compiler script against a build of the previous commit.
- `dist/av-grid.js` and `.umd.cjs` contain the engine and never name `av-render-grid`;
  `dist/av-grid.module.js` imports it and contains no engine code; `dist/react.js` imports
  `./av-grid.module.js`.
- Both tarballs (`npm pack`) installed into an empty project: one engine copy; in ESM
  `av-grid.RenderGrid === av-render-grid.RenderGrid` and the `Model` class is shared; the UMD
  build keeps its own copy, as designed; a strict consumer typecheck passes.
- `npm version minor` in a scratch copy of the repo: one commit with both manifests, both
  `version` constants, the dependency and the lockfile at 2.15.0, tagged; `npm ci` accepts the
  lockfile; the workflow's tag check passes.
- Browser: RenderGridTest from the engine package alone, AVGridBoard from the self-contained file,
  the ReactApp from source, and `examples/12-react.html` from the built files (import map →
  `react.js` → `av-grid.module.js` → `render-grid.js`), all rendering with no console errors.
  Benchmark row 2026-12-18: unmoved.
- **Not verifiable before a release:** the two workflows themselves (`release.yml`, `pages.yml`);
  both parse as YAML and their shell steps were run locally.

### Open questions

- **Q1 — should `VirtualList` (and perhaps `Popover`) move too?** A form library's combobox wants
  a virtualized list and a dropdown, and both already exist here. They are styled by
  `av-grid.css`, though, and moving them means either the engine ships CSS or they become
  unstyled primitives that `av-grid` themes. Proposed: not in this task. Revisit once the form
  library shows which pieces it reuses rather than rewrites.
- **Q2 — boards catalog.** Offering `av-render-grid` to board authors is a change in the app that
  hosts the catalog, outside this repo, and comes after the engine's first release.

## Task 78 — stop the data loss (code review, step 1)

**From the review of 2026-12-22, roadmap item 1.** Direct fixes for AVG-B2, B3, B4, B6, B8, B9, B10,
B11, B12, B16 and B17, and AVG-B15, which the fix of B2 covers. No new public surface, so a **patch**.
Each fix has a test that fails without it; the ones where two things happen at once are in the new
`src/overlaps.test.ts`, which the next steps extend. The edit session, the batch of writes, the order
freeze, the clipboard table and the options table are later steps and were left as they are.

**Verified:** typecheck, the full suite and the build; and in headless Edge on an insecure origin (no
`navigator.clipboard`): a paste with a blank cell, Ctrl+A copied and pasted onto itself beside a
checkbox column, typing `12a`, `12` and nothing into a number column, Delete, and `cut()` with a
stubbed `execCommand` that fails and one that works. The system clipboard was not used.

## Task 79 — writes go to the right cell (code review, step 2)

**From the review of 2026-12-22, roadmap item 2:** R1, R2 and R3, which remove AVG-B1, B5, B7, B13,
B24, B44 and B59 and keep B6 and B16 fixed by structure. They had one cause: a cell was remembered
by its *position*, and host code or a data change moved it before the value was written.

| Part | What it is now |
|---|---|
| `RowsModel` + `RowCarry` | The one owner of "where is this row now". A `RowRef` is a row somebody remembers; tracked, it follows the row through every change or is marked `gone`. The held order has a stated start and end |
| `WriteModel` (new) | Every write into a cell. A batch names its rows and columns before the first `onEdit`, holds the order, skips rows that were removed, stops when the grid is destroyed, and repaints once at the end, also after a throw |
| `EditingModel` | One `EditSession` per edit: a tracked row, a column key, the editor, and an `EditorContext` bound to it. `settle()` decides about it after every change of rows or columns |

**New public surface:** `InvalidEditEvent.reason` (`"invalid" | "rowRemoved" | "columnRemoved"`), and
its type `InvalidEditReason`. Nothing else.

`src/overlaps.test.ts` holds the scenario table (R10): an open editor, a batch, a cut or paste that
waits for the clipboard, and a filter popover × new rows, fewer rows, another order, other columns, a
callback that throws, and `destroy()`. 95 of its scenarios fail on the code before this task.

**Verified:** typecheck, the full suite and the build; in headless Edge with synthetic events: rows
replaced and re-sorted under an open text editor and an open dropdown (it keeps its row, the focus and
the caret, and no `blur` reaches it), then a commit; Delete and paste in a sorted, filtered grid whose
host replaces its rows in `onEdit`; new rows and another data set after an edit. The same page fails on
the build before this task. Timed at 100,000 rows: Delete over three columns 68 ms, and 92 ms sorted,
where it was quadratic before (3.1 s at 10,000 rows, now 10 ms); `setRows()` with rebuilt rows while the
order is held 57 ms against 21 ms, because it now finds what is new and what is gone. No render-path
file changed except where `DataCell` hands the editor over.

## Task 80 — clipboard and values (code review, step 3)

**From the review of 2026-12-22, roadmap item 3:** R4 and R9, which remove AVG-B14, B15, B18 to B23 and
B46 and keep B2, B3, B8, B12 and B17 fixed; AVG-B25 and B26 directly; and B45 and B49, which sat in the
same two functions.

| Part | What it is now |
|---|---|
| `cellValue.ts` (new) | How a value reads, what a typed text becomes, which of two sorts first, when two are the same. It replaces eight answers in six files. Its test is a table of cases, one row per kind of value |
| `clipboardTable.ts` (new) | What is on the clipboard, as cells: the text, and the values a grid's own copy carries beside it, with the rule for when a column takes the value |
| `CopyPasteModel` | Reads the selection once into a table and writes every mode from it |
| `StructureModel` | A blank row or column never gets a key that is taken |

**New public surface:** none. `DisplayFormat` lost `date:…` and `utcToLocal:…`, which drew empty cells.

**The table of cases** (show / as `"date"` / typed into a number column / into a boolean column):

| Value | Shown and copied | As `"date"` | → number | → boolean |
|---|---|---|---|---|
| `0` | `0` | `0` | `0` | `false` |
| `NaN` | `NaN` | `NaN` | `0` | `false` |
| `""` | empty | empty | `0` | `false` |
| `null`, `undefined` | empty; `(null)`, `(undefined)` in a filter list | empty | `null` | `false` |
| `"12"`, `"0"` | the text | — | `12`, `0` | `true`, `false` |
| `"n/a"` | the text | the text | `0` | `true` |
| `Date` | `toLocaleString()` | `toLocaleDateString()` | its milliseconds | `true` |
| invalid `Date` | `Invalid Date` | `Invalid Date` | `0` | `true` |
| `"2026-01-02"`, an ISO text | the text | that day, in local time | `0` | `true` |
| an object | `[object Object]`; copied as JSON | the same | `0` | `true` |

Sorted ascending: missing, numbers, `NaN`, dates, invalid dates, text, booleans, the rest.

**Verified:** typecheck, the full suite and the build. 36 of the new tests fail on the code before this
task. In headless Edge with synthetic events and a stubbed `navigator.clipboard`: a row with an empty
number, a date, a line break and an option copied and pasted; one cell with a line break; a blank cell
of our own and one from elsewhere; a text replaced by another listener; cut, by key and by menu; the
HTML copy; a paste that adds rows and columns; a grid pasted onto itself (0 edits, 10 before).

**Timed at 100,000 rows**, old and new code by turns in one Node process, median: sort by number 17 /
17 ms, text 77 / 78, date 55 / 53, with missing values 41 / 41, boolean 22 / 22; filter by one option
2.4 / 2.7, by three 3.3 / 3.2, by 200 options **52 / 3**, by a date 4.1 / 4.7, by text 5.8 / 5.5; search
over six columns 37 / 35; option list 5.6 / 2.6. The text of a cell costs 14 ns, as before; no other
render-path code changed. In Edge, a copy of 100,000 × 3 cells takes about 250 ms (115 before) and a paste about
250 ms (90 before): that is the price of carrying the values.

## Task 81 — options, focus and layout (code review, step 4)

**From the review of 2026-12-22, roadmap item 4:** R5 and R6, which remove AVG-B27, B28, B30, B36 and
B50 and keep B9 and B10 fixed; AVG-B29, B31 and B32 directly; and the tests of the React wrapper.

| Part | What it is now |
|---|---|
| `optionTable.ts` (new) | One entry per option: its check, its default, its setter or what follows from a change, and what the engine is told. `create()` and `setOptions()` both read it. An option without an entry does not compile. Everything is checked, against the options as they will be, before anything is applied |
| `validate.ts` | One function per check. `resolveOptions` moved to the table |
| `FocusModel` | `place` decides where a focus is, by key, whoever it came from. `validateFocus` never scrolls. `keepInView` wraps the three changes the user makes to the rows: sort, search, filter |
| `renderInfo.ts` (engine) | A percentage column has a minimum. A pinned column or row is in view at every offset |
| `AVGridReact.tsx` | A prop the grid refuses on an update is logged and skipped, and tried again with the next change |

**New public surface:** `AVGridError.option`, the name of the refused option; `minColumnWidth` from the
engine's entry, not re-exported here. The engine's `name` option is live.

**Verified:** typecheck, the full suite and the build. 60 of the new tests fail on the code before this
task. In headless Edge, old build against new:

| | Before | After |
|---|---|---|
| Range, sort, scroll to 15,000, then `setRows()` / a column resize | 10,406 / 10,406 | 15,000 / 15,000 |
| Focused row 4, scrolled to 15,000, a row arrives on top | 0 | 15,000 |
| Focused row found by a search, search cleared (it is row 902 of 1,000) | rows 0–11 in view | rows 896–907 |
| ↓ in a left / right pinned column at `scrollLeft` 200 | 0 / 405 | 200 / 200 |
| `fitToWidth` with fixed columns of 1,200 in 600 | thumb only, `overflow-x: hidden` | scrolls |
| Two `"50%"` columns beside 650 px of fixed ones in 600 | 0 px, 0 px | 20 px, 20 px |
| `growToHeight: "200px"` later, 5 rows / 50 rows, then taken away | 300 / 300 / 300 | 164 / 200 / 300 |

And the wrapper under React 19 in StrictMode, with focus, sort and columns held in state: live rows, a
sort, a resize, a wrong `sort` and `rowHeight` in one commit, `rows={undefined}`, a data set swap and the
layout props. The build before this task unmounts at the wrong `sort`.

**Measured** at 100,000 rows in headless Edge, old and new by turns: a scroll frame and the first paint are
within noise, with fixed and with percentage columns (benchmark row 2026-12-22). `setRows()` with a
focused cell at row 99,000 went from 3.1 ms to 0.1 ms, because the old index is looked at first.

**Noticed, not done here:** a grid created with `rows: []` keeps the per-object key it inferred then, also
when the rows that come later have an `id`; `grid.deleteRows(keys)` moves the focus to the old index
even when the focused row was not one of them; AVG-B60 (a stale filter after `setColumns()`) waits for A8.

## Task 82 — performance (code review, step 6)

**From the review of 2026-12-22, roadmap item 6:** R7 and R8, which remove AVG-B39 and AVG-B40, and
AVG-B52, which sits in the lines R7 touches. (Step 5, the documents and the package, comes later.)

| Part | What it is now |
|---|---|
| `renderInfo.ts` (engine) | `layOutRows` hands the row lengths and starts of the last frame on, as the same arrays, and makes new ones from the first changed row down. A position is found by binary search, and no sum runs over the rows any more |
| `types.ts` (engine) | `LengthFunc`: a height function may carry a `version`, the promise that its answers are the same while the version is |
| `rerender-check.ts` (engine) | The same array means no row changed. The last drawn row, and a pinned bottom row or right column behind the first one, are drawn again when only they changed |
| `MeasuredRowHeights` (engine) | Counts what changes its answers, and promises nothing while the host gives hints |
| `RowsModel`, `gridUtils.ts` | `filterInputs` is all that a search and the filters read from the columns. A column change runs the pipeline only when that is something new |
| `SortColumnModel` | The same levels of a multi-sort get the same comparator back |
| `RowCarry`, `RowsModel` | `setRows()` with the order held and no row moved needs no set of all rows |

**What can change a row height or the number of rows, and how the kept layout hears of it**

| Change | How |
|---|---|
| A host's function answers differently, with or without an `update()` | Every row is asked in every recompute, a scroll too, and compared |
| Another function, or a number | The heights are compared, or there is no array at all |
| `headerHeight`, `rowHeight` or column groups changed on a live grid | `engineRowHeight()` makes another function, and a promise belongs to one function |
| The number of rows: `setRows()`, a filter, footer rows, `rowCount` as a function | Read in every recompute. A shorter list is a copy, a longer one asks for the new rows |
| A measured height committed; `lastHeight`, which every unmeasured row takes; `setProps()`; the props object changed in place | `rowHeight.version`, which reads the props each time |
| A hint of the host (`getInitialRowHeight`) | No version, so every row is asked |

**New public surface:** `LengthFunc`, from both packages. `RenderInputPrepared` has two more fields,
`rowHeight` and `rowHeightVersion`.

**Verified:** typecheck, the full suite and the build. `rowLayout.test.ts` compares every frame with the
plain calculation over random heights and changes, and `columnChanges.test.ts` compares the shown rows
with those of a new grid after random column changes; each guard was taken out once to see them fail. In
headless Edge the build before this task and this one went through the same 126 steps side by side (a
live `headerHeight` and `rowHeight`, groups, footer rows, fewer and more rows, resizing, sorting,
searching, hidden columns, heights changed in place): every cell had the same place, size, text and
classes. A measured list of 100,000 rows equalled the sum of its heights at every check.

**Measured** at 100,000 rows in headless Edge, both builds by turns, medians (benchmark row 2026-12-22, 82):

| | Before | After |
|---|---|---|
| Scroll recompute, `headerHeight` / groups | 4.4–5.8 / 6.4–8.3 ms | 0.4–0.7 / 0.7 ms |
| Scroll recompute, plain rows | 0.13–0.17 ms | the same |
| One cell marked (a hover), `headerHeight` | 4.6–4.9 ms | 0.03–0.06 ms |
| Scroll recompute, measured rows without / with hints | 4.2–6.5 / 6.9–7.9 ms | 0.1 / 2.6–3.4 ms |
| A move of a column resize: sorted / two columns / sorted and searched | 47 / 191 / 105 ms | about 1 ms |
| `setRows()` with 100,000 rebuilt rows, order held | 21–31 ms | 14–15 ms |

The DOM work of a frame is unchanged (840 of 840 and 1,080 of 1,080 cells moved in 60 frames).

**Tried and dropped:** a faster copy. The time is spread over reading, quoting, packing, the fingerprint
and `JSON.stringify`; the largest gain found, in quoting, was 8 of about 100 ms.

**Noticed, not done here:** a grid created with a `sort` sorts its rows twice (it was three times). A list
of 100,000 measured rows with hints still asks for 100,000 hints per frame. AVG-B33 (measured heights stay
with the index) is a different question and waits for its step.

## Task 83 — keyboard, IME and accessibility (code review, step 8)

**From the review of 2026-12-22, roadmap item 8:** AVG-B34, B35, B38, B41, B48, B57 and B63, then B33 and
B37, then the low bugs that were still open: B47, B51, B53 to B56, B58, B61, B62, B64 and B65.

| Part | What it is now |
|---|---|
| `core/keys.ts` (new) | Whose key it is: an input method's, one with the command modifier (Ctrl or Cmd), a plain Tab. Every key handler asks here |
| `FocusModel` | Decides whether Tab has a next cell before it prevents the key. Gives the focused cell an id and names it on the root |
| `EditingModel` | The editors leave Tab to the grid. `mountEditor` moves an open editor with `moveBefore` and waits for a cell that is not in the document yet |
| `StructureModel` | The blank row of `↓` and Tab is `provisional` in both events, and goes when Tab leaves the grid from it |
| `Popover`, `Menu` | The focus goes back only when it is still inside, and through a menu that has closed. An anchor in a pooled header is looked up again |
| `VirtualList`, `FilterBar`, `Menu` | Roles, states and `aria-activedescendant`; select-all and the chips are stops for Tab |
| `MeasuredRowHeights`, `MeasuredRowGrid` (engine) | `invalidate(fromRow?)` forgets heights and measures what is on screen in the same call |
| `RenderGrid` (engine) | Its scrollbars are out of the tab order, and are put back after the grid was moved in the page |

**New public surface:** the option `tabWraps`; `provisional` on `AddRowsEvent` and `DeleteRowsEvent`;
`MeasuredRowGrid.invalidate()`, with `invalidate()` and `commitPending()` on its `heights`.
`VirtualList.listId` and `optionId()` answer for a checklist too.

**Verified:** typecheck, the full suite and the build. The new tests were run against the code before this
task: all fail there but three, which guard what must stay as it is. In headless Edge 159, the build before
against this one, with real keys and with `Input.imeSetComposition`:

| | Before | After |
|---|---|---|
| Tab in the last cell, also from its editor | first column of the row | the next control of the page |
| Shift+Tab into the grid from behind it | the horizontal scrollbar | the grid |
| Tab from the last cell in a modal `<dialog>` | stays in the grid | the dialog's next control |
| Enter, Tab or ↓ of a composition (as a Mac sends them) | commits `に` | goes on composing |
| Typing on a focused cell with an input method | `a2`, unchanged | `日` |
| A row arrives above while `にほ` is composed into `日本` | `に日本` | `日本` |
| The same, when the row moves into a cell that is new on screen | the focus is lost | the focus and the caret stay |
| A menu item that opens the filter popover | the focus goes to the grid | the search box has it, and the grid after it |
| Escape of a composition in a popover | closes it | ends the composition |
| Header clicked: where is the browser's focus | the viewport | the root, which names the focused cell |
| The accessibility tree of the root | no active descendant | `gridcell "s3"`, then `"s2"`, then `"a2"` |
| Popover of a column scrolled out of view, and back | the corner of the window, for good | stays, and follows again |
| Scrollbars after the grid was moved in the page | at the top | at the content |
| Auto-scroll of a range drag, 25 px before the scrollbar | scrolls | does not |

**Measured** at 100,000 rows, old and new by turns (benchmark row 2026-12-22, 83): a scroll frame and a full
repaint cost the same, with the focused cell in and out of view.

**Not verified:** a real input method, a screen reader, a Mac.

**Noticed, not done here:** a boolean cell and the row checkbox have no text, so nothing is announced on
them; a range selection has no `aria-selected`; sorting has no key; the funnel is a button without a
name, because a name would become part of the header's. AVG-B60 waits for A8.

## Task 84 — the API for consumers (code review, step 7)

**From the review of 2026-12-22, roadmap item 7:** A1 to A7 and A9, and AVG-B60. A8 was rejected by the
owner: a filter or a sort of a column that is not in the grid stays. Each member replaces something that
real hosts write by hand today: queues that merge `onEdit`, `onAddRows` and `onDeleteRows`, a debounce
timer per layout, a comparison of array identity, a copy of the display rules, a table of menu icons,
and a scroll that is repeated for 300 ms.

| Part | What it is now |
|---|---|
| `ChangeModel` (new) | What changed and who changed it. Every change of the data is an action in it, and the outermost one is one `onDataChange`. The public methods say that they are the host's |
| `columnState.ts` (new) | The layout of the columns as JSON, and back onto columns that may be others by now |
| `Tail.ts` (new, engine) | Keeps the end in view: moves the view in the recompute, and tells the user's scroll from its own |
| `validateFilters` | Accepts a filter that is held for a column that is gone. `FilterPopover`, `FilterBar` and `getOptions` do without the column |
| `RenderGrid` (engine) | A drag of the scrollbar in the frame the grid itself put the thumb somewhere is heard |

**New public surface:** the options `onDataChange`, `onColumnResizeEnd` and `menuIcons`; the second argument
of `onColumnsChange`; the methods `getColumnState`, `applyColumnState`, `setCellValueByKey`,
`focusCellByKey` and `getCellAt`; `columnDisplayText`; the types `DataChangeEvent`, `DataChangeReason`,
`ChangeSource`, `ColumnState` and `CellAt`; a third argument of `validateFilters`; and `followTail` on
`MeasuredRowGrid`, with `RenderGridModel.setFollowTail()` under it.

**Verified:** typecheck, the full suite, the build and its type tests. In headless Edge with real input, at a
device pixel ratio of 1 and 1.25:

| | |
|---|---|
| A resize with the mouse | three `onColumnsChange` from the user, one `onColumnResizeEnd` with the last width; none for a press |
| A letter typed and Enter; a checkbox; Delete; Ctrl+Delete | one event each |
| `↓` past the end and back; the same with a letter typed | no event; one, with the edit and the row |
| `getCellAt` | right for plain, right-aligned, centered, highlighted, rendered and boolean cells, and says which are cut off. A text that is less than half a pixel too wide is not reported |
| A measured list, frames in which the end was not in view or a gap was | 0 of 60 with a row every third frame, 0 of 20 after 100 rows at once, 0 of 60 with the last row growing, 0 of 60 with two rows every other frame |
| The wheel by 100, 7, 3 and 1 px, and the thumb, while rows arrive | the view stays where the user went, and follows again from the end |
| The list resized, narrowed, moved in the page, hidden and shown, emptied and filled | at the end each time |
| The chip of a removed column | opens its list and removes the filter |

**Measured** at 100,000 rows and three columns, both builds by turns, medians of seven in three rounds:

| | Before | After | After, with `onDataChange` |
|---|---|---|---|
| Paste / fill / Delete over 300,000 cells | 85–116 / 45–53 / 36–45 ms | 93–99 / 42–50 / 37–40 ms | 135 / 125 / 107 ms |
| `addRows` / `deleteRows`, 100,000 | 99–106 / 59–71 ms | 92–113 / 54–63 ms | 210 / 65 ms |
| A scroll frame's paint | 0.12–0.21 ms | 0.18–0.19 ms | — |

**Noticed, not done here:** `setSort(getSort())` throws when the sorted column is gone, as `setFilters` did;
the bar does not redraw a chip when the columns change, only when the filters do.

## Task 85 — documents and package (code review, step 5)

**From the review of 2026-12-22, roadmap item 5**, the last one: the documents, the package, AVG-B42, and the
sort that step 7 left.

| Part | What it is now |
|---|---|
| `docs/api.md` | An index with one line per section. Corrected against the code, and every public name is in it |
| `docs/react-api.md`, the engine's README and `docs/api.md` | The same. The engine's page has tables of its options and members, which it did not have |
| `CHANGELOG.md` (new) | 2.16.0, with every behavior a consumer may notice without changing code |
| `docs/decisions.md`, `docs/history.md` (new) | What still binds from 19 decision logs, one line each with the reason; and which plan belongs to which phase. `CLAUDE.md` is a page now instead of 35,000 characters |
| `src/docs.test.ts` (new) | Every link of the documents leads somewhere, also from inside the package, and every export, option, column field, method and token is in the reference |
| `applyCellStyle` (engine) | Exported, and in every example. It writes `position` too, once per element, so a cell needs no stylesheet to be in its place |
| `scripts/node-types.mjs` (new) | The types resolve with `node16` and `nodenext`, from `import` and `require`. They were missing without a word there. `tests/types/node16/` checks it in the build |
| The packages | `av-grid` ships its two references and the changelog, and says that only the stylesheet has side effects. `package.json` can be imported from both |
| `SortColumnModel`, `validateSort` | `setSort(getSort())` is accepted when the sorted column is gone, in either direction and as one level of several |
| The tree gutter | `--avg-tree-indent`, a documented token, had no effect: the default width was written inline over it |

**New public surface:** `applyCellStyle` from both packages, the type `VirtualListMove` from
av-grid, and the entries of the exports maps above.

**What was wrong in the documents**, the ones that cost a reader the most: the first example of the engine
drew its cells on top of each other. `scrollToRowAfterPaint` was shown with a `grid.data` that does not exist.
A page rule was said to come before the grid's stylesheet; it comes after, so two classes are enough. A host
without a height was said to give a grid of one pixel, and gives 400. `--avg-*` was said to work on an
ancestor. A date in the value of a custom filter was said to come back as a `Date`. The table of the focus
methods was cut in two.

**Verified:** typecheck, the full suite, the build and its type tests. The packed packages in a project of their
own: `import` and `require` in Node, a Vite build (one engine, the stylesheet kept), the types under
`bundler`, `node16` and `nodenext`. In headless Edge: all seventeen examples, the first example of each README,
and the JavaScript blocks of the three references, run one by one.

## Task 86 — the last look at the data half before the release

What a second reading of tasks 78–85 found, before anything of them was published. Most of it was about two of
those steps together: rows may appear while the order is held (79), and a step that adds rows went on counting
from the index it had begun with.

| Part | What it is now |
|---|---|
| `RowsModel.insertRows`, `removeRows` | The grid's own rows come and go without the pipeline. Every other displayed row stays where it is, whatever was changed in place before. That was so in 2.15.1 for an insert, through two internal events, which are gone |
| `StructureModel` | The place of an insert is the row that is there, not an index, so `onAddRows` may change the rows. The new rows are `RowRef`s, and the focus, the scroll, `addedRows` and a paste that grows ask those. A delete looks at the rows again after `onDeleteRows`, and the focus goes to the row behind the deleted ones. The same for columns: what `onAddColumns` and `onDeleteColumns` have set stays |
| `CopyPasteModel.growToFit` | The target is the cells on display when the paste begins and the ones added for it. When the selected cell itself goes meanwhile, nothing is written |
| `GridInteractions` | A pressed checkbox is followed while the focus leaves another cell, which may take the blank row away from above it |
| `ChangeModel` | Every list of `onDataChange` is read from the data when the event is sent |
| `WriteModel` | `rowKey` is asked for per cell. A written `id` is checked for repeats, once per batch and only when that column was in it |
| `RowsModel.followRows` | The row that is being answered comes from its `RowRef`. A host that replaces its rows in `onEdit` paid a pass over all rows for every pasted cell |
| `FiltersModel` | A stored option is written with `packValue`. The marks for dates are gone |
| `isEditableColumn`, `WriteModel.canEdit` | The one answer to "may this column be edited" |

**Verified:** typecheck, the full suite, the build. Over 6,000 random runs of edits, pastes, inserts and deletes in
several kinds of host, among them 3,000 in which rows are changed in place before each step and the displayed
rows, the focus and the written cells are compared with what the step was asked to do.

**Not done:** positions of deleted rows and columns in the event. A host that wants them back in place needs a
copy of its rows, and the documents say so.

## Task 87 — the last look at the view, the engine and the package before the release

The same second reading for what is on screen. Half of it was as old as 2.15.1, and the rest was two of the steps
together: a focus that stays in the grid (83) let more keys through to an edit without an editor.

| Part | What it is now |
|---|---|
| `EditingModel.showEditor`, `takeKey` | A key that opens an edit has the editor drawn before it returns, in view and with the focus. A key that comes for an edit without an editor, after `startEdit()` or a press, does the same and is given to the editor as a copy; unless that is prevented, the browser types it there. Without a layout the value itself takes the letters |
| `EditingModel.onViewportScrolled` | Asks whether the cell has an element, so a column that is scrolled away counts too. The text of an edit that ends here is kept for the next letter, while the cell is out of view |
| `EditingModel.ownsCell` | Knows the cell the editor waits for as well. Painted as another row before it was on screen, by a second `setRows()` in the same frame, it took the editor to that row |
| `RenderGrid.flush`, `revealCell`, `scrollNow` | What a drag of the scrollbar did already, for the layers over the engine: recompute, scroll and paint before the call returns |
| `RenderGrid.hideCell`, `showCell` | A cell of `keepCellsAttached` may be taken from the pool, dropped and hidden again before a paint. `!important` tells the grid's `none` from a renderer's. A renderer's new `display` stands, a cell the pool refuses is shown again, and so are the hidden ones after the option is switched off |
| `RenderGrid.applyStaticStyles` | The six bands left and right are at the top of their line. On the baseline the shorter one hung lower, the content was 3 px higher than the engine knew, and a tall `line-height` of the page moved the header of the pinned columns |
| `RenderGrid.growTo` | The root of a grid that grows is larger than its viewport by the scrollbar. Measured, because the cap is any CSS length |
| `RenderGrid.onScroll`, `showStrip` | The thumb moves also when nothing has to be painted. A scrollbar that appears again is asked where it is: while it was away it could not be moved |
| `MeasuredRowHeights.invalidate`, `MeasuredRowGrid.invalidate` | The old heights stay as estimates and move with their rows. The view goes to the row it was at, and everything is painted, measured and painted again in the call |
| `Tail.settle` | A list emptied while it was hidden comes back at 0 without a scroll event. It took that for a scroll of the user, and stayed blank |
| `FocusModel.moveByKey` | The browser's focus goes back to the root from a link in a cell, unless the host has put it elsewhere |
| `activeElementOf` | Who has the focus, asked of the root the grid is in. In a shadow root the document names its host, and an editor was never seen to have it |
| `refuseNullRow` | `rows`, `footerRows` and `addRows()` |
| Gone | `GridInteractions.owner`, `SelectedModel.setRowSelected`, `AVGridModel.rowKeyAt` |

**Verified:** typecheck, the full suite, the build. In headless Edge, with real keys and wheel:

- 1,440 combinations of pinned columns, header groups, footer, size, zoom and page font: every row and band in its
  place, where 2.15.1 had about half of them wrong by 1 to 20 px.
- 540 combinations of `growToHeight` and `growToWidth`: nothing covered, no scrollbar for nothing, and without a
  scrollbar on the other axis the same boxes to the pixel. Only the 3 px that a grid with right-pinned columns could
  be scrolled for nothing are gone.
- 40 ways of typing at a cell in view, out of view, under the header, in a grid without a size, slowly and in one
  burst, also with an input method and with a wheel that is still turning. In view all is as in 2.15.1.
- Random drawing: 40 seeds of 130 rounds and 20 at a device scale of 1.25, no wrong state. Random lists with measured
  heights, `keepCellsAttached` and `followTail`: no gap, no blank row, no wrong height.

**Not done:** `create()` with 100,000 rows and text keys takes 4 to 8 ms more than in 2.15.1. That is one `Set` of
all keys, which is the check for repeated ones, and no cheaper way to ask was found. A `growToWidth` in pixels in a
block that is wider: the scrollbars are at the edges of the root, not of the viewport. It was so before.

## Decision log

| Decision | Why | Cost / notes |
|---|---|---|
| 66.1 — `VirtualList` passes `whiteSpaceY: 0` to its engine | The dropdown editor sizes its popover to its rows, and the engine's default 20px of trailing slack made the list 20px taller than that box: three options measured 92px of content in a 72px body, and showed a scrollbar. A list has no last column to resize and no row to scroll clear of an edge, so the slack buys it nothing. Applies to every `VirtualList`, the checklist filter included | Measured by test: inner height = rows × rowHeight |
| 66.2 — the dropdown's search box shows only past ten options (`SEARCH_THRESHOLD`), decided when the options resolve | Up to ten options are read at a glance; a search box over three is noise. The count is only known in `fill`, since `options` may be a function or a promise, so the box is built always and shown or hidden there through a new `VirtualList.setSearchVisible` | A promise's options start at zero, so the box appears when they arrive; focus inside the list is carried across the change |
| 66.3 — a type-to-edit keeps the search box at any count | The typed character *is* the search text; hiding the box would drop the keystroke that opened the editor | — |
| 66.4 — hiding the box clears its text | A search the user can no longer see must not keep narrowing the rows | — |
| 67.1 — `hideZero` is a column option, default false, with no grid-level default | Asked for per column by a consumer: a column of offsets that is mostly zeros reads faster blank. Off by default because `0` and empty then look alike, which a library must not decide for every grid; a grid-wide switch was judged unneeded | — |
| 67.2 — display only, and only the default text path | Copy, sorting, the checklist's options, the search and the editor still see `0` — the value has not changed, and a hidden zero copied as blank would lose data. A column with `render`, `formatValue` or `displayFormat` writes its own text and is untouched. Footer cells share `displayText`, so a zero total is blank too | A search for "0" still matches the row, with nothing to mark |
| 68.1 — **approved by the author** (2026-10-14): one options editor, two modes. The text is typed *in the cell* (`input.avg-cell-select-input`, `CellInput`'s caret rules and `caretIndexAt`) and drives the list's filter; the popup is the `VirtualList` with no search box. **Supersedes 66.2–66.4** — there is no search box in this popup to show, hide or seed, so `SEARCH_THRESHOLD` is gone; `VirtualList.setSearchVisible` stays public for other callers | A search box in a popup under a cell is a second place to type for one value: the first keystroke went to the cell's editor and the rest to the list, and a short list hid the box altogether. Typing where the value is matches the text editor and every spreadsheet | 66.1 (`whiteSpaceY: 0`) still applies |
| 68.2 — strict is the default and the only rule without `freeText`: after each keystroke the best match is highlighted (exact case-sensitive, then case-insensitive, then list order); Enter/Tab commit it; with nothing highlighted empty text clears, unmatched text is never sent through `setValue` (Enter is a no-op with `aria-invalid`, Tab cancels and moves); blur commits only unchanged text or an exact option name (case-insensitive, trimmed) and never auto-picks a prefix | A strict column must not be able to hold text outside its options, and a blur is not a decision — picking a prefix on the way out would write a value the user never chose | Committing the cell's own value is a cancel, so a strict cell holding a value outside its options does not fire `onInvalidEdit` for nothing |
| 68.3 — `Column.freeText` (default false; meaningful only with `options`, silently ignored without, like `hideZero` on a non-number column) turns the options into suggestions: nothing highlighted while typing, so Enter/Tab/blur commit the highlighted suggestion if the user arrowed to one, else the option the text names (case-insensitive, trimmed, keeping its type), else the text exactly as typed. The current value is not prepended; with no match the popup hides | A combobox that pre-picks a suggestion turns Enter into "replace what I typed", which is the one thing a free-text column must not do | No dev warning without `options`: the library has no warning for the analogous `hideZero` case |
| 68.4 — `defaultValidate` rejects against an options **array** only when `!col.freeText`; a host `validate` still runs and can reject. Function/async options never reject a paste (unchanged, now documented) | A paste into a free-text column must be accepted, or `freeText` is only half true | — |
| 68.5 — the focus never leaves the input: the popover root cancels `mousedown` (not `pointerdown`, which would also suppress the compatibility mouse events), and `Popover` gains three **internal** options — `closeOnEscape: false`, `closeOnOutside: false`, `onOutside` — so Escape reaches the input and an outside press is reported in the document's capture phase. The `show().then(cancel)` coupling is gone | A row click must not blur-commit first, and an outside press on another grid cell must be decided *before* the grid's own pointerdown moves the focus (which would commit the edit's raw value through `onFocusMoved`). Verified in the board with trusted input, including a click on the list's scrollbar track | Internal like `container`: documented in JSDoc, not in `docs/api.md` |
| 68.6 — Escape is handled by the input and `preventDefault`ed, so inside a modal `<dialog>` it cancels the edit and the dialog stays open; Enter is ignored while `isComposing` | The dialog's close request is Escape's default action | Tested in happy-dom against a `<dialog open>`; the top-layer behaviour itself is not reproducible there |
| 68.7 — `VirtualList` gains `moveActive(n \| "first" \| "last" \| "pageUp" \| "pageDown")` (the list's own key map now runs through it), and `optionId(index)` and the `listId` getter (public, approved by the author), so the input can point `aria-activedescendant` and `aria-controls` at real ids. A single-pick list is an ARIA listbox (`role="listbox"` on the body, `role="option"` + `id` + `aria-selected` written on every paint, because rows are pooled); the checklist used by filters is unchanged | The editor's keys arrive at the input, not the list; the ids are the listbox contract | Benchmark row 2026-10-14: within frame noise |
| 68.8 — strict-mode users get the new editor too (no legacy flag), shipped as a **minor** (2.13.0). DOM contract change: `.avg-cell-select-value` is replaced by `input.avg-cell-select-input`, and the popup has no `.avg-list-search` | One editor is less to explain than two; a host that styled the old span has one selector to change | Release note drafted in the task report |
| 68.9 — filters untouched: the options checklist offers the rows' values and never reads `column.options` (array or function); proven by test for both `freeText` values | The editor's choices and the filter's choices are different questions | — |
| 69.1 — a `left`/`right` placement caps `maxHeight` at the viewport height less both margins (never under `MIN_AVAILABLE_HEIGHT`), then the existing clamp slides it inside | Only `top`/`bottom` placements were capped, so a submenu (`right-start`) of 60 items was clamped to the top margin and ran off the bottom with no scroll: the menu list scrolls only inside a capped root. Beside its anchor a popover may move vertically, so the whole viewport height is its room, not the room below the anchor | A defect fix with no new surface: a **patch**. Two placement tests (capped and clamped; a fitting one stays beside its anchor) |
| 69.2 — the popover's scroll listener ignores a scroll whose target is inside the popover (`onScroll`) | Once capped, the submenu's list scrolled — and every scroll event reached the capture-phase `reposition`, which clears `maxHeight` to measure: the overflow collapsed, the browser reset `scrollTop` to 0, and the list snapped back to its top on each wheel step or thumb drag. A popover's own content scrolling cannot move its anchor; a scroll in the parent menu (the submenu's anchor) is outside it and still repositions | Unit test confirmed failing without the guard |
| 70.1 — `.avg-cell-select-list` is padded `6px 2px` (was `0 2px`), the menu list's 6px, and `PADDING_HEIGHT` is 12 to match | The list sat flush against the popover's top edge, so its 11px corners cut the ends off the first row's active outline (and the last row's at the bottom of a scrolled-to-end list). The 8px `PADDING_HEIGHT` budgeted since task 66 was never laid out as padding — it was empty space under the last row. 6px clears an 11px corner by about 1px at the row's 2px inset; 4px would leave the outline touching it | A defect fix with no new surface: a **patch**. The height test now expects 12 + 3 × 24 |

| 71.1 — checklist search uses the existing `searchWords` projection | Keeps matching consistent with grid-wide search: every lowercased whitespace-separated word must occur in the option label, in any order. The existing `onSearch` host path remains authoritative | Added list tests for unordered words, whitespace, and select-all; no consumer-specific names or requirements carried over |
| 72.1 — `Column.filterValues(row)` is the built-in options filter's value source | A row passes when any returned value is selected; options flatten those values, while display, copy, sort and search keep using the ordinary column value. Hidden columns resolve against the full column set | Custom filter definitions remain authoritative and are not changed |
| 72.2 — option counts are opt-in through the trailing `withCounts` argument | Existing callers receive options without a `count` property, preserving prior output. Counts include each row once per value after the other filters/search and excluding the current column's filter | Checklist renders a count only when supplied |
| 72.3 — pinned chips are configured on detached bars and can be reset with `setPinned()` | Grid-owned bars keep their existing zero-configuration shape. Unknown keys are ignored; inactive pinned chips use the column's normalized title and open the normal filter popover, including for hidden columns | Remove-all is hidden with no applied filters; clearing keeps pinned chips |
| 73.1 — `initialScroll` and row-scroll requests share one pending last-wins register | The viewport offset is restored only after a measured paint has written its extent, and `initialScroll` is create-time only | Added direct model tests; React gets `onScrollChange` through the stable callback lane |
| 73.2 — every optional `AVGridOptions` field explicitly includes `undefined`; React snapshots omit undefined props | Supports `exactOptionalPropertyTypes` without treating an explicitly undefined prop as a new option value. Removing a previously defined prop still resets it through the existing diff | Added a declarations-based fixture to `npm run build`; the emitted type fixture compiles |
| 73.3 — benchmark values left unreported | The render-model path changed, so the benchmark log is required. `npm run build` cannot reach the browser board because Vite's config bundling fails with `spawn EPERM` in this environment | Appended a no-measurement benchmark row rather than estimating results |
| 74.1 — `Popover.onOpenChange` is a static library-wide subscription | A module-level listener set covers every popover, including roots mounted in an open dialog, without requiring DOM/class observation | Emits after attach and after removal; each listener is isolated with `console.error`; no extra public export |
| 72.4 — `<AVGridFilterBar>` passes the current `pinned` to `createFilterBar` | The bar is created in the render after the grid instance arrives; the `pinned` effect had already run against no bar on the first render, so pinned chips given from the start never appeared until the prop changed. Caught by the ported React test | — |
| 75.1 — after the constructor's one-frame re-check still reads a zero-height host, a `ResizeObserver` on the host waits for the first non-zero height, applies the same fill (`100%`, `checkSize()`), and disconnects; `destroy()` disconnects it too | A host that is not displayed at create time — an inactive tab, a collapsed side panel — is still zero a frame later, and the grid kept the 400px fallback for its whole life: it neither filled the host nor followed it when resized. Reported from a consumer's side panel (host 494px, grid 400px). The fill rule itself is unchanged; only how long the grid waits for it | Not on the render path: one observer per grid, only while its host has never been displayed |
| 76.1 — the node arm of `render` keeps the node the cell holds when the hook returns that node, or one `isEqualNode` to it drawn for the same row object in the same column (`drawnFor`, dropped by `claim()` like `written`) | Hover and selection repaint the whole row, and the node arm cleared the cell and appended on every paint: the press that selected a row replaced the element under the pointer before the release, press and release landed on different nodes, and the browser dispatched no `click` — the first click on a status pill or a tooltip span of an unselected row was lost, the second worked. String renders were never affected (`written`). Rejected: skipping `render` on a state-only repaint (the grid does not know why a cell repaints, and renders read search and host state); synthesizing a click on `pointerup` (fixes `onCellClick` but not the host's own listeners or `dblclick`, and adds a second click path) | The row and column in the test keep a kept node's listener bound to the row it was built for; a listener closing over state outside the row is documented in `docs/api.md`. One `isEqualNode` per node-arm cell per repaint, against a detach and an append before. The 100k gate (`RenderGridTest`) paints with a stub renderer and never reaches this arm; the AVGrid board's Status column does |
| 77.1 — the engine's entry exports `getLength` / `getStarts`; av-grid does not re-export them | `GroupHeader` used them from `render/renderInfo` while they were internal. Across a package boundary they must be public; exporting them from av-grid too would have changed its export list, which the task promised to keep identical | Documented in the engine's api.md table as engine-only |
| 77.2 — av-grid's `src/index.ts` lists the engine's names explicitly, types included, instead of `export * from "av-render-grid"` | A star export would have added `getLength` / `getStarts` and anything the engine exports later. av-grid's surface stays a decision made in av-grid | A new engine type is not visible through av-grid until it is added to that list |
| 77.3 — `debounce` moved to the engine as an internal `core/debounce.ts`, out of av-grid's `core/utils.ts` | `MeasuredRowHeights` was its only user | Not exported |
| 77.4 — the engine package is `"sideEffects": false`; av-grid's manifest was not given the field | The engine has no top-level statements (checked); marking av-grid is a separate decision with its stylesheet injection in mind | — |
| 77.5 — the release workflow skips the engine's publish when its version is already on npm | Makes a run that published the engine and failed on av-grid re-runnable, and is what lets the engine's first, hand-published version pass through the same workflow | `docs/releasing.md` documents the first manual publish and the recovery paths |
| 77.6 — `examples/12-react.html`'s import map maps `av-render-grid`, and the Pages site ships `site/packages/render-grid/dist/` | `react.js` → `av-grid.module.js` imports the engine by bare name, which a page without a bundler can only resolve through the map; the site mirrors the repository's paths so the example behaves the same served or opened locally | Verified in the browser from the built files |
| 77.7 — the engine section of `docs/api.md` moved to `packages/render-grid/docs/api.md`; `docs/api.md` keeps a pointer with the raw URL | An engine-only user reads one page for the package they installed. Two links into the old section were redirected. The moved constructor example gained `columnWidth` (required — the old snippet would not type-check) and `engine.stats` replaced `grid.render.stats` | — |
| 77.8 — the ReactApp's typecheck error at `src/App.tsx:300` (`SortState` vs `SortColumn`) is pre-existing and was left alone | Reproduced on a clean checkout of the previous commit; unrelated to the split | Worth a small fix of its own |
| 78.1 — a number column writes `0` for text that is not a number and for emptied text; the Delete key still writes `null` | The owner's decision. Delete passes `undefined`, which is not text, so `defaultValidate` tells the two apart and a `validate` receives what it always did | `1,234` becomes `0`; a column that wants more supplies `validate` |
| 78.2 — the clipboard has its own reader, `clipboardToRecords`; `csvToRecords` stays lenient | A blank line in a one-column copy is a blank cell. Dropping it moved every value below it up | The reader is internal. A line shorter than the widest one is blank for the rest, and the width is the widest line, not the first |
| 78.3 — only the rows that *share* an inferred `id` get a per-object key; the others keep theirs | One repeated id must not change the key of every other row, which hosts save by. Checked on every new row set, and again before the selected rows are deleted, because an id can be typed in | Increasing numeric ids cost 0.5 ms per 100,000 rows, others about 10 ms per `setRows()`. A host's `getRowKey` is looked at once, for a warning |
| 78.4 — `setColumns` with equal columns is applied but not reported | Not reported ends the echo loop. Returning early would have dropped a column changed in place and passed again, which hosts do | — |
| 78.5 — stored filters are version `"2"`: a `Date` carries `valueType: "date"` | The stored text alone cannot say whether it was a `Date`. Version `"1"` is read once with the column's rows as the guide, and dropped with a warning when there are none | `reviveFilters` keeps guessing for hosts that serialize filters themselves |
| 78.6 — `setOptions({ columns, rows })` puts the new rows in place before the new columns | The columns are checked, measured, searched and sorted by against their own rows, and `onVisibleRowsChange` fires once instead of twice | — |
| 79.1 — a removed row or column ends its open edit; what was typed goes to `onInvalidEdit` with a `reason`. Nothing typed, nothing reported | The review's D1. The text is the user's and exists nowhere else, so a host must be able to show it; an untouched editor has nothing to lose. The index of what was removed is `-1` | `deleteRows` / `deleteColumns` no longer cancel every open edit silently: an editor on another row stays open unless the call moves the focus |
| 79.2 — a cell that is only *hidden* (search, filter, `hidden`) takes the value; a column that became `readonly` does not | Hidden is the same case as scrolled out of view, which always committed. A read-only column is the same as `editable: false`, which always cancelled | — |
| 79.3 — an editor follows its row to another position, with the focus and the caret | With the row known by key, closing it on every live update would commit half-typed text each time. Moving a focused input in the document blurs it, so the blur is stopped at the editor's element until the paint is over | A custom editor sees a second `focus` event, never the `blur` |
| 79.4 — the edit is settled *after* the change is complete, not from inside `validateFocus` | Settling may run `onEdit` or `onInvalidEdit`, and a host answers those with `setRows()` — inside a half-finished change event | When a data change closes an edit, `onFocusChange` and `onVisibleRowsChange` now come before `onEdit`. For edits the user ends nothing changed |
| 79.5 — a row rebuilt inside its own `onEdit` is recognised by its position, and only when every other row stands where it stood | `rows.map((r) => (r === e.row ? { ...r, name } : r))` on rows without an id is the commonest host there is, and it worked by position before. Anywhere else position is not evidence: rows that were all rebuilt without ids end the edit | The held order uses the same rule for all rows reported since it froze, since a wrong guess there only misplaces a row |
| 79.6 — the host's own version of a value stands: when `onEdit` replaced the row and its cell no longer holds the previous value, the grid does not write over it | As before, when the grid wrote into the old object and the new one was shown. When the new object still holds the *previous* value, the grid now writes into it; before, the edit was lost | — |
| 79.7 — while the order is held: known rows keep their place, gone ones go, new ones are filtered and come last in a grid that sorts, and in the host's own place in one that does not | The review said "at the end" for both. Without a sort the order is the host's anyway, and a tree that expands a node under a search needs its children below their parent | `onVisibleRowsChange` fires for these changes; it did not while the order was held |
| 79.8 — `paste()` pastes into the cells selected at the call, as `cut()` clears them | Both can wait on a permission prompt, and the review's argument for cut holds for paste | An `onEdit` that throws now rejects the promise of `paste()`, as it always did for `cut()`; it used to resolve `false` |
| 79.9 — a blank trailing row the *host* wrote into is not taken back | Found on the way: with `onEdit` returning `false` the grid never learned that the row had been typed in, and deleted it when the focus left | The cell is compared when the row would be dropped, so a refused edit still lets the row go |
| 80.1 — a `validate` gets the *text* of a copied cell, never its value | It was written for text, and says itself what an empty one means. A value of any type would break the ones that call `.trim()` or parse a formatted number | A column with a `validate` keeps an empty number empty only if its `validate` does |
| 80.2 — a copied value is written as it is into the column it came from (same `key` and `dataType`), and elsewhere only where the target's type can hold it; the table is in `api.md` | A lookup column holds `5` and shows `Smith`. Pasted into itself it must bring `5`, and into a notes column `Smith` | "The same column" is by key, not by grid, so it also holds in another window and after a remount |
| 80.3 — the values carry a fingerprint of their text, and an unmatched text is read as text | A `copy` listener of the page, a clipboard manager or another program may have replaced it. Line endings do not count, because Windows changes them | — |
| 80.4 — for a menu copy the values stay in the page's memory | The async API takes plain text everywhere and a custom type only in Chromium, and there a `paste` event cannot see it. Every later copy a grid makes replaces or voids them | From the menu to another tab goes as text. A text copied elsewhere that is identical to the last menu copy is taken for it: nothing can tell the two apart |
| 80.5 — a blank cell copied alone writes a line break; `getSelectionText()` still gives `""` | An empty text left the clipboard as it was, so the paste wrote whatever had been copied before. A spreadsheet writes the same line break | — |
| 80.6 — a `Date` copies as the cell shows it, in a range too (it was ISO); `rowsToCsvText` keeps ISO | One form, and the one a spreadsheet of the same user reads as a date. A file is another matter: it is read elsewhere, and by programs | Visible in a pasted range of dates without a `displayFormat` |
| 80.7 — a value its `displayFormat` cannot read is shown as it is, not as an empty cell | An empty cell hides data, and *is empty* matched it | `"n/a"` in a date column now shows. A `"date"` of `"2026-01-02"` is that day in every time zone; west of Greenwich it was the day before |
| 80.8 — an option column is held to its options for numbers too, and a text that names an option becomes that option | `coerce` made a number of the text and skipped the check | An emptied text in a number column with options writes `null` when `0` is not one of them |
| 80.9 — `null` set into a number column stays `null` | Only text writes `0`; the owner's decision is about text. A custom editor that clears its cell passes `null` | It wrote `0` |
| 80.10 — values are equal by content: a `Date` by its instant, an object by what is in it, `NaN` to itself; a filter looks its options up in a set | A filter list showed an entry per row for dates and objects, and the entry for `NaN` found nothing | An object that cannot be written down, such as a class instance, is still only itself |
| 80.11 — `newColumn` gets a new index per call and is asked again for a taken key; a key that stays taken throws, in `addColumns` too | Two columns with one key show and edit the same values. The host cannot see the columns of its own batch | `addColumns` accepted a duplicate silently before |
| 80.12 — Delete on an empty cell is not an edit | A cut of blank cells reaches it now, and a host that saves on `onEdit` would save for nothing | It reported `undefined` → `null` |
| 80.13 — `"0"` reads as false in a boolean cell, as it already did when typed | The cell was ticked and a paste of the same text cleared it | — |
| 81.1 — `fitToWidth` does **not** stretch fixed widths; the documentation was wrong, not the code | The review proposed to stretch them, unless a real screen would visibly change. One would: a consumer's two-column table has fixed widths with this option. A stretched grid could not be resized by the grip either, because each drag would be scaled again. A percentage column does the job | What it does is stated now: no trailing slack, and no sideways scrolling while the columns fit |
| 81.2 — the minimum of a percentage column is `minColumnWidth`, 20 px, the limit of the resize grip | One limit for "too narrow to be a column", in the engine because that is where a percentage is resolved | A grid of 0 px, hidden or not laid out, still resolves them to 0 |
| 81.3 — only a sort, a search and a filter scroll to the focused row. Not `setRows()`, not toggling `externalFilter` or `externalSort` | `setRows()` is documented to keep the scroll position. With `externalSort` the new order arrives through it, so the view stays there too | A host that wants the row in view calls `scrollToRow` |
| 81.4 — that scroll waits for the paint (`scrollToRowAfterPaint`) | Clearing a search makes the content taller, and the immediate scroll was clamped to the old height | — |
| 81.5 — keys win over indices for every focus, and a range whose corners moved collapses | It was the rule after a sort already. A stored range over other rows is a paste into the wrong cells | A stored focus whose keys are all unknown is restored by index, for hosts that make new keys on every load |
| 81.6 — a focus with nothing to be put on waits, and is not dropped | A host restores the focus before its rows are loaded. Keys without indices never landed at all before, and did not follow a sort | — |
| 81.7 — the options are checked against each other as they will be, and an error names the option | A refused call must change nothing, and an adapter has to know which prop to leave out | `rows: undefined` and `rows: null` are refused now; no consumer passes them |
| 81.8 — callbacks are stored before the state changes of the same call | The options of one call belong together. `onVisibleRowsChange` that came with `rows` was not told about them | — |
| 81.9 — what follows from an option runs only when it changed; an object passed again counts as changed | `externalFilter: false` again must not end a held order. An array may have been changed in place | — |
| 81.10 — `persistFilters` given later is where the next change is stored; the storage is not read then | Restoring over filters the user has set meanwhile is a surprise, and a React host that writes the object inline would do it on every render | Documented |
| 81.11 — in React a refused prop is retried with every later change and logged once | A `sort` often arrives a render before its column. A rendered value that never arrives is worse than the log line | On the first render a wrong value still throws |
| 81.12 — `multiSort` switched on a live grid resolves the comparator again | A single descending sort is reversed after sorting, a list has the direction inside. Read as the other, the next `setRows()` sorted ascending | Found on the way |
| 82.1 — a host's height function is asked for every row in every recompute; only the arrays are kept | A host may change what it answers without a word, and until now a scroll found it. A stale height is worse than a slow frame, and asking is a tenth of what the frame cost (0.3 of 3.5 ms) | The review proposed to trust the function's identity |
| 82.2 — a `version` on the function itself is the way to say "not again", and not an option beside `rowHeight` | A promise has to go with the function it is about. As an option it would stay behind when the function is replaced | Used by the grid's own header function and by `MeasuredRowHeights`. Not read for `columnWidth`: there are tens of columns |
| 82.3 — `MeasuredRowHeights` has no `version` while there is a `getInitialRowHeight` | The hint is host code over host data. A consumer's log list answers it from a live record | 2.6 ms a frame at 100,000 rows instead of 0.1 |
| 82.4 — the kept layout travels in the render info, so `calcRenderInfo` stays a pure function of the last frame and the input | A cache of its own would have to be told about every reset; the last frame is always the right one to compare with | — |
| 82.5 — a column change is compared by everything the columns say except `width` and `hidden`, as values copied out at the last run | `formatValue` and a filter's `match` are handed the whole column, so no list of fields is safe. A host may change its column objects in place | What a function in a column reads from *outside* cannot be seen: `setColumns(getColumns())` no longer searches again for that, `setRows(getRows())` does. Documented |
| 82.6 — the columns of the search and those of the filters are compared apart | Hiding a column that is filtered *and* searched changes only the search. One list for both missed it, and the comparison with a new grid found that | — |
| 82.7 — a resized or moved column no longer fires `onVisibleRowsChange`, and in a multi-sort no longer ends a held order | The rows did not change | It fired on every pointer move of a sorted grid |
| 83.1 — Tab is left to the browser where there is no next cell, and the grid moves no focus itself | Only the browser knows what comes next, and a focus trap of a dialog has to see an ordinary Tab | What is focusable inside the grid, such as a link of a `render`, comes next. A tab index of `-1` takes it out |
| 83.2 — the option is `tabWraps`, off by default | A host that does nothing gets the grid that can be left. No consumer looked at relies on the wrap: their editable grids add a row there | With it, today's behavior exactly |
| 83.3 — Tab leaves the grid from the end of an untouched blank row, and takes the row back | Every Tab would add a row otherwise, or a blank one would stay in the data of whoever only passed through | A row somebody typed into adds the next one, also when the host writes the values itself |
| 83.4 — Shift+Tab with no cell focused passes the grid | The focus came from behind it, and the first cell is not on the way back | Tab still enters at the first cell |
| 83.5 — Tab with Ctrl, Alt or Cmd is not the grid's | It switches tabs and windows. The grid took it for Tab and stopped it | Seen by a host's own shortcut now |
| 83.6 — one id, on the focused cell, another one for every coordinate | An id per cell is an attribute write per scrolled cell. With one constant id the attribute on the root would never change, and its change is what is reported | Nothing may select by it |
| 83.7 — an input method's key on a focused cell opens an *empty* editor that has changed nothing | The composition starts in the element that has the focus by then. If no text comes, there is nothing to write | A system that switches the input method off outside text fields sends the first letter as a plain one. Documented |
| 83.8 — the editor moves with `moveBefore`, and waits in the grid root between two cells | Everything else ends the composition: the half word stays and the finished one is added. A cell drawn first may be the old one, or not in the document yet | Where the browser has no `moveBefore`, the focus and the caret are given back as before, and the composition ends |
| 83.9 — the filter list keeps its options while it asks for new ones | It emptied on every key. What it has is right, and is narrowed to the text already | "loading…" shows when nothing is left to show |
| 83.10 — a checklist is a listbox with `aria-checked`, against decision 68.7 | It said nothing about its rows, and had no way to say which one is highlighted | The select-all row is a stop for Tab, because Space in the search box is a space |
| 83.11 — `invalidate(fromRow?)`, and no row key | A key would be asked for every row in every frame. The host knows where it changed its rows | Rows that are not on screen are unmeasured until they are drawn |
| 83.12 — `getSelected()` stays in the order of selection; its comment was wrong | Display order costs a pass over all rows, and `getSelectedRows()` has it | Documented |
| 84.1 — `onDataChange` fires for API calls too, with `source: "user" \| "api"` | Every callback of the library does, and a host with one place to save wants both. The host whose own call must not come back asks for the source, which `onColumnsChange` has as well | The public methods say it, once, in `AVGrid.asApi`. Everything else is the user's |
| 84.2 — what is typed into an editor is the user's, whoever closes the editor | A host commits the open editor before it saves, or closes it by `setRows()` without knowing. The text is what has to be saved | `commitEdit()` reports `"user"` |
| 84.3 — one action, one event, sent after everything; a call from inside a callback is an action of its own | A paste that grows the grid is one thing to the user and one entry of an undo list. What the host does meanwhile is not a part of it | Its event comes first, because it is over first |
| 84.4 — `edits` is what the data says after the write, not what the callback answered | A refused cell has its old value. A host that writes itself and returns `false` has a new one, and the grid cannot tell the two answers apart otherwise | A host that writes later, from its own state, is not reported: it knows |
| 84.5 — rows and columns that the host hands over are not reported | It would be told what it has just said. An echo of the event into `setRows()` ends by itself | `applyColumnState()` changes no data either |
| 84.6 — the blank row of `↓` is reported with its first value, and not before | `provisional` in the event would leave the filter to every host, and one that skips the row never hears that it became real | When a search hides the row it stays for good, and that is an `"addRows"` |
| 84.7 — columns that were added and deleted are in the event | A paste that adds one is not described without it, and hosts that write files save on both | Width, order and visibility are not data |
| 84.8 — nothing is recorded without the callback, so `onDataChange` is in `PAINT_PATH_CALLBACK_KEYS` | An adapter that installs a proxy for every callback would make every grid pay for the lists | The constant's name says less than it holds now. A new one would not be read by adapters that exist |
| 84.9 — a column state is `key`, `width`, `hidden`, in order | What a user can change. `pinned` and the rest are the host's to declare, and the sort and the filters have their own getters | — |
| 84.10 — an unknown key is skipped, an unnamed column stays behind its neighbor, a pinned one at its edge | A stored state is older than the columns. At the end of the grid a new column is not found | A state of one column changes that column alone |
| 84.11 — a state that is no state throws | It comes from a storage, but it is the host that reads it, and half a layout is worse than an error at the place where it is parsed | — |
| 84.12 — by key: an unknown row is `false`, an unknown column throws | A row comes and goes with the data. A column key is written in the code, and `setSort` and `setFilters` throw for it | `setCellValueByKey` keeps the rules of `setCellValue`, `editable` included |
| 84.13 — `getCellAt` answers with a `CellContext` and `text`, `truncated`, `element` | The object every cell callback gets. What a rendered column reads as follows the rule that copying has, now one function (`readsAsRendered`) | — |
| 84.14 — `onColumnResizeEnd` has the arguments of `onColumnResize`, and the width the column has then | The host may have snapped it in between | Not for a press that moved nothing, a column that is gone, or `destroy()` |
| 84.15 — `menuIcons` is looked up for the grid's own items, submenus included, before `onGridContextMenu` gets them | A host's own items have their icon already. A host that draws the menu needs the icons as much as the grid does | `undefined` takes an icon away |
| 84.16 — a filter is *held* when the grid has one on that column, whatever its value | Compared by value, a `Date` that went through JSON would be refused, and so would every change | A typo still throws, and so does a filter that arrives before its column: nothing tells the two apart. `hidden: true` makes room for one |
| 84.17 — the chip of a column that is gone opens the checklist or the text filter; for a definition of the column's own it opens nothing | The held filter says all that the built-in bodies need | The console says why |
| 84.18 — `followTail` moves the view in the recompute | Scrolled after the paint, the new rows are on screen a frame late, and a list that grows every frame never catches up | A few lines in `RenderGridModel`, one comparison per recompute for every other grid |
| 84.19 — any scroll away ends it, by a pixel; the end starts it, whoever scrolls there | A threshold pulls back a user who moves slowly. Rows arrive more often than the threshold is crossed | The last row is cut at its estimated height for the 50 ms it is being measured, or there would be two ends |
| 85.1 — `applyCellStyle` writes `position: absolute` with the first `left` of an element, and not on every call | An engine without a stylesheet has to place a cell by itself. In a function of its own: as a branch in the hot one it made a full repaint 10 to 20 % slower, measured | A renderer that gives a cell another position keeps it |
| 85.2 — a changelog in the repository, although releases had generated notes only | The notes list commits. What a consumer has to look at when upgrading is something else, and an agent reads it in `node_modules` | The release workflow is as it was |
| 85.3 — the decision logs stay where they are, and one page has what binds | Nobody reads 690,000 characters before a task, so the rule to do it was not followed | A new decision that binds goes on that page |
| 85.4 — a sort of a column that is gone is accepted while the grid has it. The options hold the sort now, as they hold the filters | The rule for filters, and one place to ask what is held | — |
| 85.5 — the declarations are completed after `tsc`, not written with extensions in the source | The sources are bundled and need none. A `.d.cts` has to be made anyway | 58 and 14 more files in the packages |
| 85.6 — links from a shipped page to a file that is not shipped are URLs | They are dead in `node_modules` otherwise | Checked by `src/docs.test.ts` |
| 86.1 — a delete does not filter and sort either, as an insert never did | One rule for both, and the row the focus goes to is still there. 2.15.1 ran the pipeline | A row changed in place waits for `setRows()` or the next sort, search or filter, as it does without the delete |
| 86.2 — a paste whose selected cell goes while the grid grows writes nothing | The rows that were added for it are not what the user pointed at | They stay, and are reported |
| 86.3 — `rowKey` is the key of the moment, in `onDataChange` too | A host that goes through the edits in order finds every row | 2.15.1 did so in `onEdit` |
| 86.4 — a repeated `id` is looked for when that column is written | Until the next `setRows()` one checkbox would check two rows | A row that was checked under the plain `id` is not checked any more, as after `setRows()` |
| 87.1 — a key paints at once, instead of waiting in a list for the editor | The browser types into what has the focus when the key is over, with its own undo, `maxlength` and input method. A list would have to imitate all that | One paint per edit that is opened by key |
| 87.2 — a key for an edit without an editor is given to it as a copy of the event | An editor's own rules for `Enter`, `Tab` and letters stay in the editor | The original goes no further, so the page hears one key |
| 87.3 — an edit that a scroll has ended goes on with the next letter, only while its cell is out of view | A trackpad scrolls on for a second. Once the cell can be seen it is not being edited, and typing replaces as ever | The value is reported in between, as it was |
| 87.4 — `startEdit()` scrolls as well | An editor that nobody can see is of no use, and the next key would bring it into view anyway | After the task that calls it, so a host may add the row first |
| 87.5 — `fromRow` says where, the number of rows says how many | A second argument would be exact for a log that trims and appends in one go. Two calls are, too | Left out, the row number stays |
| 87.6 — a list at its top stays at its top | Who is at the top wants to see what is inserted there | — |
| 87.7 — `undefined` among the rows is still an empty row | A host may load a page of rows later and leave holes until then | `null` never worked |

## Open questions carried forward

1. **`--avg-control-h` and `--avg-radius` as tokens?** Raised by a consumer on 2026-09-03 and not
   committed — recorded so it is not lost. The filter popovers' input, search box, chips and
   buttons all carry class hooks (`.avg-text-filter-input`, `.avg-list-search`,
   `.avg-text-filter-op`, `.avg-button`), so a host can already restyle them; what it cannot do
   is restyle them *through tokens*, because the control padding and the 4px radius are literals
   in the stylesheet. A host whose own controls are 32px tall with an 8px radius therefore
   overrides rules rather than values — an override that breaks quietly the next time the library
   restyles its own controls. Two tokens would turn that block into two assignments. Against it:
   the stylesheet's structural values are deliberately not all tokenized, and every token is
   public surface forever.
2. **Should `textFilterOps` have a grid-level default?** Deliberately not in task 54 — a host that
   wants the chips everywhere sets the field while building columns. Worth revisiting only if a
   consumer asks with a case where that is not possible.
3. **`textFilterLabels` — the host's words on the popover's operator chips.** `filterLabel`
   (task 55) covers the bar chip only. A localized popover would need a map of op → label; not
   asked for yet.
4. **Should a runtime setter be able to *degrade* instead of throw?** Raised by a consumer on
   2026-09-07 with the task 57 report: the host had saved the hidden column in *its own* browser
   storage, so the throw came back on every reload and a regular user had no way out short of
   clearing site data in dev tools. `plan-done-01.md` decision 15 draws the line today: host input
   throws (a typo in `setFilters` is a bug the author can fix), *stored* input — `persistFilters` —
   is validated one filter at a time and dropped with a warning. That leniency is **not in play
   here**: the host keeps the grid state in its own storage and never uses `persistFilters`, so
   the state arrives as ordinary setter input and nothing on the library's restore path is
   involved. The only lever the library has is what a setter does with input it cannot use.
   Task 57 removes this particular cause; the question is whether the class of failure should
   stay reachable. If
   it is taken up, the shape most in keeping with the library: `create()` stays strict; the
   runtime setters and `setOptions` gain an opt-in, e.g. `onError: (error: AVGridError) => void`
   — when set, a setter that would throw calls it, drops the offending entries (a filter or a sort
   level naming an unknown column) the way the stored-filter restore does, warns, and keeps the
   grid standing; when unset, nothing changes. The React wrapper would surface it as a prop on
   lane 2. Not committed — ask before adding.
   *Task 81:* the React wrapper degrades now, on updates. The setters of the class still throw.
5. **A tree *row engine* in the library?** Raised with task 59 (2026-09-08) and deliberately left
   out of it. Task 59 draws the tree; the host derives the visible rows from its own `expanded`
   state, which keeps *"the host owns the row set"* intact. Lifting the engine — hierarchical input
   (`children` or a parent key), an owned `expanded` map, `expandAll` / `collapseAll`, sort within
   siblings, ancestor-retaining filters — would be a phase of its own and would have to decide
   tree-aware sort and filter semantics for every consumer. Persephone's `TreeModel` is the
   reference if it is taken up. The signal to take it up: a second consumer writing the same
   thirty lines. Not committed — ask before adding.
6. **A `title` hook on data cells?** Raised with task 61 (2026-09-11). Nothing in the public surface
   sets a native tooltip on a data cell — `cellClass` / `onCellClass` give classes, `render` gives
   contents — so a host that wants one has no way to ask. If added, it lands on the same line as
   task 61's `removeAttribute("title")` and the fix becomes *set or remove*, exactly as the header
   does it. Not asked for — ask before adding.
