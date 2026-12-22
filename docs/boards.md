# Test boards — how to actually run the grid

The unit tests run under happy-dom, which does **no layout**. So a passing test suite says nothing
about whether the grid renders or performs. That is what the boards under `test-boards/` are for:
real browser, real layout, driven by an agent through Persephone's MCP server.

| Board | What it is for |
|---|---|
| [`RenderGridTest/`](../test-boards/RenderGridTest/CLAUDE.md) | The engine alone — the `av-render-grid` package, built into `lib/render-grid.js` — with a stub cell renderer. The 100k-row performance gate. `window.bench` |
| [`AVGridBoard/`](../test-boards/AVGridBoard/CLAUDE.md) | The whole grid: `AVGrid.create()`, inference, sorting, resize, reorder, theming. `window.avg` |
| [`CustomizationBoard/`](../test-boards/CustomizationBoard/CLAUDE.md) | The customization hooks, and whether the docs are true: one pass or fail per claim. `window.custom` |
| [`ReactApp/`](../test-boards/ReactApp/CLAUDE.md) | The `av-grid/react` wrapper under a real React 19. **A Vite app, not a board**: `npm run dev` there, then open the page. `window.__grid` |

Each Persephone board puts its whole harness on one global — `window.bench`, `window.avg`, `window.custom` —
so a session runs without clicking. Each exposes paint timings and pool hit/miss counts, and a
`resetStats()` that isolates a phase.

## Running one

Persephone's MCP server has one tool, `call`, which walks the app's object model. Its
`persephone://guides/boards` guide is the authority when a name here is out of date.

| Step | `call` |
|---|---|
| Build | `npm run build:board` in a shell. Each `lib/` is an artifact and not checked in |
| Open | `boards.openBoard(root)`, then find the page with `editor: "board-view"` and that `boardRoot` in `pages` |
| Drive | `pages[id].editor.evaluate("window.avg.runBenchmark(100000)")` |
| Look | `pages[id].editor.screenshot()` |
| After an edit | `pages[id].editor.reload()`. After one in `src/`, build first |

`ReactApp/` is the exception to all of the above: it is an ordinary Vite dev server
(`cd test-boards/ReactApp && npm run dev`, then open `http://localhost:5199`),
`av-grid` is aliased to `../../src` so **edits hot-reload with no build step**, and its handles are
`window.__grid` (the live instance) and `window.__log` (captured console errors/warnings). Its
[`CLAUDE.md`](../test-boards/ReactApp/CLAUDE.md) has the drive-it recipes.

> **An accessibility snapshot cannot see layout.** A grid drawn as a narrow column and a list whose rows
> lay on top of each other both had a perfect one, and a green benchmark. Take a screenshot and look.

> **An event sent from JavaScript is not a real one**: see
> [Driving the grid from an agent](api.md#driving-the-grid-from-an-agent).

> **`document.hidden` invalidates every timing.** A backgrounded webview is throttled and
> `requestAnimationFrame` does not run, so anything awaiting a settle helper hangs. Keep the
> window visible while measuring.

## Creating a new board

**1. Read the boards guide first**, `persephone://guides/boards`: the sandbox and its offline-first CSP,
the `window.persephone` bridge, the `--p-*` theme contract.

**2. Scaffold with `boards.createBoard(name, dir)`, then write your files into it.** A board made that way
is trusted. One that Persephone did not create shows a trust prompt instead of the page, and nothing can
be evaluated in it.

**3. Add the bundle step.** Each board gets its own `build:board:<name>` script in `package.json`,
chained into `build:board`.

**4. Rewrite the board's `CLAUDE.md` to document it once it works** — what it is for, how to drive
it, and the gotchas it cost to find.

**Add a board for any subsystem that needs eyes on it** — selection, editing, filtering.
