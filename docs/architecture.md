# Architecture — the source tree, and what came from where

av-grid is a port of the React grid inside **Persephone**. This file holds the file-by-file map of
what exists, and the mapping back to the reference. For the rules that govern how the render path
is written, see [`invariants.md`](invariants.md); for the public surface, [`api.md`](api.md).

## Project layout

```
av-grid/
    CLAUDE.md                    ← the entry point: where to look, commands, agreements
    CHANGELOG.md                 ← what changed, and what to look at when upgrading
    docs/
        api.md                   ← the complete public surface; in the npm package
        react-api.md             ← what a React page has to know besides; in the npm package
        architecture.md          ← you are here
        capabilities.md          ← how each subsystem works, and what it measures
        decisions.md             ← what was decided and still binds, with the reason
        history.md               ← the phases, and the plan of each
        invariants.md            ← the three rules that carry the performance
        boards.md                ← running and creating the test boards
        releasing.md             ← how a version is published
    tasks/
        goal.md                  ← who the API is for, and the scope
        plan.md                  ← the active plan; plan-done-*.md are the finished ones
        benchmark-results.md     ← performance history; append after render-path changes
    scripts/
        build-css.mjs            ← emits dist/av-grid.css from the stylesheet module
        node-types.mjs           ← makes the emitted types resolve in Node, from `import` and `require`
        sync-version.mjs         ← `npm version` hook: every version string of both packages, the lockfile
    vite.config.ts               ← dist/av-grid.js + .umd.cjs: self-contained, the engine bundled in
    vite.config.module.ts        ← dist/av-grid.module.js: the bundler build, engine external
    vite.config.react.ts         ← dist/react.js: imports ./av-grid.module.js
    packages/
        render-grid/             ← the engine as its own package, `av-render-grid` (task 77)
            package.json         ← lockstep version; av-grid depends on exactly this version
            vite.config.ts       ← dist/render-grid.js + .umd.cjs (global AVRenderGrid)
            README.md            ← the npm page
            docs/api.md          ← the engine's complete public surface
            src/
                index.ts         ← the engine's entry point
                render/          ← the virtualization engine
                    types.ts             ← RerenderInfo and friends
                    renderInfo.ts        ← visible-window geometry (pure, no DOM)
                    rerender-check.ts    ← dirty-set computation (pure, no DOM)
                    RenderGridModel.ts   ← scroll, resize, dirty-set merging
                    RenderGrid.ts        ← the DOM shell: nine regions + rAF paint loop
                    Tail.ts              ← keeping the end in view while the content grows, for `followTail`
                    CellPool.ts          ← element recycling, optionally keyed by cell kind
                    cellStyle.ts         ← `applyCellStyle`, which puts a cell in its place
                measured/        ← measured row heights: an opt-in companion over the engine
                    MeasuredRowHeights.ts ← height policy; no DOM, so it unit-tests without a browser
                    MeasuredRowGrid.ts   ← DOM observation + the RenderGrid it owns
                core/
                    observable.ts        ← replaces TComponentModel / TComponentState
                    AsyncRef.ts          ← awaitable ref, so scrollTo() works before mount
                    debounce.ts          ← internal; MeasuredRowHeights' per-row debounce
    src/                         ← av-grid; imports the engine as `av-render-grid`, never by path
        index.ts                 ← public entry point; re-exports the engine's names explicitly
        AVGrid.ts                ← AVGrid.create() — the façade wiring models to the engine
        options.ts               ← AVGridOptions, the surface an agent writes by hand
        optionTable.ts           ← one entry per option: check, default, what follows from a change. `create()` and `setOptions()` both read it
        validate.ts              ← the checks themselves, and inference for the minimum call
        types.ts                 ← public type surface (Column, CellFocus, Filter, …)
        cellValue.ts             ← what a value is: show, parse, compare, equal — every other file asks here
        clipboardTable.ts        ← the clipboard as a table of cells, with the values behind a grid's own copy
        columnState.ts           ← order, width and visibility of the columns as JSON, and back
        gridUtils.ts             ← row filtering, search words, column and sort questions
        textFilterOps.ts         ← the operators of the text filter: name, label, needs a text
        highlight.ts             ← the search-word markup a matching cell gets
        column-width.ts          ← content-based width detection
        model/                   ← grid state, ported from AVGrid/model/
            AVGridModel.ts       ← the hub every other model hangs off
            AVGridData.ts        ← derived data + batched change events
            AVGridEvents.ts      ← the internal event bus
            CopyPasteModel.ts    ← copy/cut/paste, on the native clipboard events
            WriteModel.ts        ← every write into a cell: one batch, its cells named before the first value
            ChangeModel.ts       ← what changed and who changed it: `onDataChange`, once per action
            ColumnsModel.ts      ← visible columns, resize, reorder
            RowsModel.ts         ← filter → sort pipeline; holding the order during an edit; rows the grid adds and deletes; `RowRef`, a row remembered across changes
            RowCarry.ts          ← which row of a new row set is the row known before
            FiltersModel.ts      ← which filters are applied, and their persistence
            SortColumnModel.ts   ← sort state and its comparator
            FocusModel.ts        ← focus, keyboard nav, range selection; `place` decides where a focus is, `keepInView` whether to scroll to it
            SelectedModel.ts     ← row selection, by row key
            EditingModel.ts      ← in-cell editing: one session per edit, addressed by key
            StructureModel.ts    ← rows and columns added and deleted
            TreeColumnModel.ts   ← what the tree gutter of a row shows, and when it can be toggled
        view/                    ← the DOM, rewritten rather than transliterated
            ContextMenu.ts       ← what right-click offers, and the two hooks that change it
            Menu.ts              ← the menu itself: rows, submenus, keyboard, search
            FilterBar.ts         ← removable chips: edit from one, remove one, remove all
            DataCell.ts          ← the hot path; allocation-light
            CellInput.ts         ← the text editor; owned by EditingModel, never pooled
            CellSelect.ts        ← the options editor (text in the cell over a filtered list), for a column with `options`
            DefaultEditFormatter.ts ← which of the two a cell gets
            HeaderCell.ts        ← label, sort indicator, resize grip, filter funnel
            GroupHeader.ts       ← the column-group band: overlay divs, not pooled cells
            FilterPopover.ts     ← showFilterPopover(): dispatch on filterType, resolve on close
            OptionsFilterContent.ts ← the checklist body: search, select-all, Apply, Clear
            TextFilterContent.ts ← the "text" body: full-width input, operator chips, Enter applies
            CustomFilterContent.ts ← a host definition's body, wrapped in the grid's Apply / Clear
            Button.ts            ← the two buttons the filter UI needs, and nothing else
            Popover.ts           ← the floating panel: anchor, flip, clamp, dismiss, resize
            VirtualList.ts       ← virtualized checklist: search, select-all, keyboard
            SelectColumn.ts      ← the checkbox column, as an ordinary Column
            GridInteractions.ts  ← every listener, all of them delegated from the root
            cellDom.ts           ← setText / appendClass, what every cell does on every paint
            icons.ts             ← SVG source strings
        styles/
            av-grid.css.ts       ← the whole stylesheet; single source of truth
        core/                    ← framework-free primitives replacing Persephone's React deps
            events.ts            ← typed event channel
            csv.ts               ← dependency-free CSV/TSV, lenient for files and strict for the clipboard
            keys.ts              ← whose key it is: an input method's, the command modifier, a plain Tab
            utils.ts             ← the few helpers the grid actually uses
        react/                   ← the `av-grid/react` entry; imports the core by package name
            index.ts             ← the subpath's whole surface
            AVGridReact.tsx      ← create/destroy in a layout effect + the three update lanes
            AVGridFilterBar.tsx  ← the detached filter bar, mounted when the instance arrives
            adapters.tsx         ← `reactEditor` / `reactFilterBody`: a component in a hook of the grid
    test-boards/                 ← Persephone boards used to run and debug the grid
        RenderGridTest/          ← the engine package alone (lib/render-grid.js): the 100k-row harness
        AVGridBoard/             ← the whole grid: rendering, interaction, theming
        CustomizationBoard/      ← the host hooks: every documented claim, checked
        ReactApp/                ← the React wrapper under a real React 19 (a Vite app, not a board)
    examples/                    ← runnable standalone examples, and the live demo
    tests/types/                 ← the published types, compiled as a consumer does
    temp/                        ← gitignored scratch space: notes, working files, nothing shipped
```

Tests sit next to their subject as `*.test.ts`. The exception is `src/overlaps.test.ts`: its subject
is two things at once (an edit, a cut or a paste in progress × new data, a throwing callback), and
each scenario checks which row and column was written. Two more compare what is *kept* with what would
be computed anew, after random changes: `rowLayout.test.ts` in the engine (row heights between
frames) and `src/columnChanges.test.ts` (rows across a column change). `src/keyboard.test.ts` is about
the keys that are not the grid's, and about what a screen reader is told. `src/docs.test.ts` is about the
documents: every link leads somewhere, and every public name is in the reference. Everything runs in the node environment
except the files that begin with `// @vitest-environment happy-dom`.

**The engine is its own package, and the grid reaches it only by name.** Every grid file imports
`av-render-grid`; the aliases in `vite.config.ts` and `tsconfig.json` point that name at the
engine's source, so tests and boards need no build step, while declaration emit
(`tsconfig.build.json`) and `vite.config.module.ts` see the real package boundary. The engine never
imports from the grid. av-grid re-exports its names one by one, all but
`minColumnWidth`, `getLength` and `getStarts`.

**`measured/` is deliberately outside `render/`.** It is composed *over* the engine rather than
being part of it: it constructs a `RenderGrid`, supplies its `rowHeight` and wraps its
`renderCell`, and reaches it through two public seams (`RerenderInfo.fromRow`, and the
`onCellAttached` / `onCellReleased` shell callbacks). Nothing in `render/` imports it. That is what
keeps a `ResizeObserver`, two `WeakMap`s and a debounce off the scroll path of every grid that does
not ask for them — including the one the 100,000-row benchmark measures.

## Reference implementation — Persephone

The React implementation being ported lives in the Persephone project:

```
C:\projects\persephone\src\renderer\uikit\
    AVGrid\        ← grid behavior: columns, rows, selection, focus, editing, copy/paste, filters
    RenderGrid\    ← the virtualization engine: visible-window math + cell-level dirty tracking
```

> **Persephone is a read-only reference. Never modify anything under `C:\projects\persephone`.**
> Read from it freely; write only inside `C:\projects\av-grid`.

Supporting code that AVGrid depends on, also under `C:\projects\persephone\src\renderer\`:

| Path | What it provides | What to do with it |
|------|------------------|--------------------|
| `core/state/model.ts` | `TModel` / `TComponentModel` base classes, `useComponentModel` | Replace with a minimal observable |
| `core/state/state.ts` | `IState`, `TComponentState` reactive state primitive | Replace with a minimal observable |
| `core/state/events.ts` | Event channel used by `AVGridEvents` | Port — small and framework-free |
| `core/utils/csv-utils.ts` | CSV parse/serialize for clipboard copy/paste | ~~Port as-is~~ — it wraps `csv-stringify` / `csv-parse`, so it was **rewritten** dependency-free as `src/core/csv.ts`, keeping both signatures |
| `core/utils/utils.ts`, `core/utils/memorize.ts` | misc helpers | Port the few functions actually used |
| `core/traits/` | Trait-based data binding for UIKit list components | Drop — UIKit-specific |
| `theme/color.ts` | Theme color tokens | Replace with a CSS custom-property contract |
| `shared/utils.ts` | misc helpers | Port the few functions actually used |
| `shared/highlight.ts` | Wraps search words in `.highlighted-text`, as React nodes | **Rewritten** as `src/highlight.ts` — one markup string per cell instead of a node tree, because it runs for every visible cell of every repaint |

Per-file port status for everything under `AVGrid/` and `RenderGrid/` is in
[`tasks/goal.md`](../tasks/goal.md#file-inventory-and-port-status).

Persephone's own docs are worth reading when board integration comes up:
`C:\projects\persephone\assets\board-template\CLAUDE.md` (the board authoring guide, including the
`--p-*` theme contract) and `C:\projects\persephone\boards-assets\manifest.json` (how third-party
components are vendored into boards).
