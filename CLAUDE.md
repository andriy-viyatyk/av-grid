# AV-Grid

**av-grid** is a virtualized data grid in TypeScript that renders straight to the DOM: no third-party
dependency, no framework. It handles **100,000+ rows** without a lag while scrolling, selecting or editing.
It is a port of the React grid of **Persephone**, and its first users are Persephone Boards, pages
written by AI agents. That shapes the API.

Two npm packages come out of this repository, always with the same version: the engine, **`av-render-grid`**
(`packages/render-grid/`), and the grid, **`av-grid`** (the root), which depends on it.

## Where to look

| You want to… | Read |
|---|---|
| use or change a public member | [`docs/api.md`](docs/api.md). It is long: start at its index |
| … of the React wrapper / of the engine | [`docs/react-api.md`](docs/react-api.md) / [`packages/render-grid/docs/api.md`](packages/render-grid/docs/api.md) |
| find the file that owns something | [`docs/architecture.md`](docs/architecture.md) |
| change how something is drawn | [`docs/invariants.md`](docs/invariants.md), **before** you do |
| know why it is like this | [`docs/decisions.md`](docs/decisions.md): what still binds, one line each. **Read the section you are about to change** |
| know how a subsystem works and what it measures | [`docs/capabilities.md`](docs/capabilities.md) |
| see it run | [`docs/boards.md`](docs/boards.md) |
| see what is planned | [`tasks/plan.md`](tasks/plan.md): the rules of a task, the last tasks, the open questions |
| know what is in scope | [`tasks/goal.md`](tasks/goal.md#scope) |
| release | [`docs/releasing.md`](docs/releasing.md), **before** you touch a version, a workflow or `package.json` |

[`docs/history.md`](docs/history.md) lists the old plans, `tasks/plan-done-*.md`. You need one only for the
whole story behind a decision.

## Commands

```
npm test              # vitest, both packages
npm run typecheck     # tsc --noEmit, strict
npm run build         # typecheck, engine, grid (self-contained, UMD, for bundlers), React, types, CSS
npm run build:board   # bundle into the lib/ of each test board
```

A test is next to its subject, as `*.test.ts`. It runs in Node unless its first line is
`// @vitest-environment happy-dom`. `src/docs.test.ts` checks the documents: every link, and that every
public name is in the reference.

## Map

```
packages/render-grid/src/
    render/      the engine: which cells are in view, what is dirty, the pool, the paint
    measured/    MeasuredRowGrid, heights measured from the content, over the engine
src/
    AVGrid.ts    the class a page uses. It wires the models to the engine
    options.ts   the options. optionTable.ts: the check, the default and the effect of each
    types.ts     columns, filters, events. validate.ts: checks and inference
    cellValue.ts what a value shows, becomes, sorts as and equals. Everybody asks here
    model/       the state: rows, columns, sort, filters, focus, editing, writes, clipboard
    view/        the DOM: cells, header, editors, popovers, menus, every listener
    react/       av-grid/react
docs/            for readers. tasks/: plans and measurements
examples/        one topic per file, the live demo
test-boards/     the grid in a real browser
```

## Working agreements

- **Write the usage first.** For a new public member write the snippet that would be in `examples/`. If it
  needs explaining, change the API. It is made for an agent that has not read the docs: see
  [who this API is for](tasks/goal.md#who-this-api-is-for--read-this-before-designing-anything).
- **Ask before you add a feature** that is not in the [scope](tasks/goal.md#scope).
- **No third-party dependency at run time.** Development dependencies are fine.
- **Measure.** After a change on the render path run the benchmark board and add a row to
  [`tasks/benchmark-results.md`](tasks/benchmark-results.md). It has found a 12× cost that no test saw.
- **Look at it in a browser.** The tests run without a layout, so a green suite can sit on a blank grid.
- **One owner per rule.** A second place that answers the same question is where they start to differ.
- **A change of a public member changes its page in the same commit**, and
  [`CHANGELOG.md`](CHANGELOG.md) when somebody may notice it.
- **No names of consumers** in code, tests or documents. The repository is public.
- **Persephone is read-only.** Its grid was the model for this one; nothing here writes to it.

## Three rules that carry the performance

Each looks like something to clean up. [`docs/invariants.md`](docs/invariants.md) has the reasons.

**1. The scroll offset stays out of `inputChanged()`.** A scroll draws only the cells that came into view.
With the offset in the comparison every visible cell is built again, sixty times a second.

**2. A cell renderer takes its element in this order:**

```js
const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
```

`previous` is the element at this coordinate: nothing is inserted or removed, and focus and editors
survive. `recycle()` gives one **as its last user left it**, so write or remove everything any renderer sets.

- A cell that owns something is not told when it leaves the view. Ask on the scroll.
- The renderer puts the cell in its place, with `applyCellStyle`.

**3. Listeners go on the root, never on a cell.** `GridInteractions` finds the cell from the event. What a
handler wants to show goes on the model, because a repaint writes `className` again. A control inside a
cell answers to **`pointerdown`, not `click`**: a real press repaints the cell before the click comes. A test
that sends both in one task cannot see that.
