// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCellStyle } from "./cellStyle";
import { RenderGrid, type RenderGridShellOptions } from "./RenderGrid";
import type { RenderCellParams, RenderedCell } from "./types";

/**
 * happy-dom does no layout, so `offsetWidth`/`offsetHeight` are always 0 and the grid would
 * measure itself as having no viewport. Pinning them to fixed values gives the model a real
 * size to work with, which is all it reads.
 */
function giveLayout(el: HTMLElement, width: number, height: number, scrollBar = 0) {
    Object.defineProperties(el, {
        offsetWidth: { value: width, configurable: true },
        offsetHeight: { value: height, configurable: true },
        clientWidth: { value: width - scrollBar, configurable: true },
        clientHeight: { value: height - scrollBar, configurable: true },
    });
}

/**
 * Sizes the grid's own elements the moment they are created. RenderGrid measures during its
 * constructor, so the patch has to be in place before that — hence patching createElement
 * for the duration of construction.
 */
function createGrid(over: Partial<RenderGridShellOptions> = {}) {
    const created: HTMLElement[] = [];
    const calls: Array<{ row: number; col: number }> = [];
    const recycled: HTMLElement[] = [];

    const renderCell = (p: RenderCellParams): RenderedCell => {
        calls.push({ row: p.row, col: p.col });
        // The shape a real cell renderer uses: update in place when the cell is already
        // there, take a pooled element when it just scrolled in, allocate only as a last
        // resort.
        if (p.previous) {
            p.previous.setAttribute("data-row", String(p.row));
            p.previous.setAttribute("data-col", String(p.col));
            return p.previous;
        }
        const reused = p.recycle?.();
        if (reused) recycled.push(reused);
        const el = reused ?? document.createElement("div");
        if (!reused) created.push(el);
        el.setAttribute("data-type", "cell");
        el.setAttribute("data-row", String(p.row));
        el.setAttribute("data-col", String(p.col));
        el.style.setProperty("position", "absolute");
        el.style.setProperty("left", `${p.style.left}px`);
        el.style.setProperty("top", `${p.style.top}px`);
        return el;
    };

    const host = document.createElement("div");
    document.body.append(host);

    const originalCreate = document.createElement.bind(document);
    const patched = ((tag: string) => {
        const el = originalCreate(tag) as HTMLElement;
        giveLayout(el, 500, 200);
        return el;
    }) as typeof document.createElement;
    document.createElement = patched;

    let grid: RenderGrid;
    try {
        grid = new RenderGrid(host, {
            rowCount: 1000,
            columnCount: 10,
            rowHeight: 20,
            columnWidth: 100,
            renderCell,
            ...over,
        });
    } finally {
        document.createElement = originalCreate;
    }

    return { grid, host, calls, created, recycled };
}

const cellsIn = (el: HTMLElement) =>
    Array.from(el.querySelectorAll(':scope > [data-type="cell"]'));

/**
 * Advance one full paint cycle.
 *
 * The chain is: scroll -> model recompute -> requestRepaint -> observable notify (microtask)
 * -> schedulePaint -> requestAnimationFrame. The microtasks have to be drained *before* the
 * frame is awaited, or the rAF callback is registered after the one being waited on and the
 * paint slips to the following frame.
 */
async function nextFrame() {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await Promise.resolve();
}

let grids: RenderGrid[] = [];

beforeEach(() => {
    grids = [];
});

afterEach(() => {
    for (const g of grids) g.destroy();
    document.body.innerHTML = "";
});

function track(result: ReturnType<typeof createGrid>) {
    grids.push(result.grid);
    return result;
}

// ---------------------------------------------------------------------------

describe("structure", () => {
    it("builds the root, scroll container and render area", () => {
        const { grid, host } = track(createGrid());

        expect(host.querySelector('[data-type="render-grid"]')).toBe(grid.root);
        expect(grid.root.querySelector('[data-type="render-grid-scroll"]')).toBe(
            grid.container,
        );
        expect(grid.container.querySelector('[data-type="render-grid-area"]')).toBe(
            grid.area,
        );
    });

    it("puts a stable data-type on all nine regions", () => {
        const { grid } = track(createGrid({ stickyTop: 1, stickyLeft: 1 }));

        for (const type of [
            "render-grid-sticky-top",
            "render-grid-sticky-bottom",
            "render-grid-sticky-left",
            "render-grid-sticky-right",
            "render-grid-sticky-top-left",
            "render-grid-sticky-top-right",
            "render-grid-sticky-bottom-left",
            "render-grid-sticky-bottom-right",
        ]) {
            expect(grid.area.querySelector(`[data-type="${type}"]`)).not.toBeNull();
        }
    });

    it("moves a cell between regions without evicting it, when a band count changes", async () => {
        // A column pinned or unpinned migrates its live element from one region's set to
        // another's in a single paint. The losing region must treat that as a migration, not
        // an eviction: evicting detaches the element in one sync order and — worse — releases
        // an on-screen element into the pool in the other, where the next renderer would be
        // handed it as a recycle.
        const { grid, host } = track(createGrid({ columnCount: 4, columnWidth: 100 }));
        await nextFrame();

        const rightRegion = host.querySelector(
            '[data-type="render-grid-sticky-right"]',
        ) as HTMLElement;
        const cellsRegion = host.querySelector(
            '[data-type="render-grid-area"]',
        ) as HTMLElement;
        const cellAt = (row: number, col: number) =>
            host.querySelector(`[data-row="${row}"][data-col="${col}"]`) as HTMLElement;

        // Pin the last column: its cells migrate cells -> stickyRight.
        const before = cellAt(0, 3);
        expect(before.parentElement).toBe(cellsRegion);
        grid.setOptions({ stickyRight: 1 });
        await nextFrame();
        const pinned = cellAt(0, 3);
        expect(pinned.parentElement).toBe(rightRegion);
        expect(pinned.isConnected).toBe(true);

        // Unpin it again: stickyRight -> cells, the direction that used to throw.
        grid.setOptions({ stickyRight: 0 });
        await nextFrame();
        const unpinned = cellAt(0, 3);
        expect(unpinned.parentElement).toBe(cellsRegion);
        expect(unpinned.isConnected).toBe(true);

        // The pool must not be holding an attached element: drain it and check.
        for (;;) {
            const el = grid.pool.acquire();
            if (!el) break;
            expect(el.isConnected).toBe(false);
        }
    });

    it("puts a stable class on every shell element, so host CSS can reach them", () => {
        const { grid } = track(createGrid({ stickyTop: 1, stickyLeft: 1 }));

        expect(grid.container.className).toBe("avg-viewport");
        expect(grid.area.className).toBe("avg-cells-area");
        for (const cls of [
            "avg-sticky-top",
            "avg-sticky-bottom",
            "avg-sticky-left",
            "avg-sticky-right",
            "avg-sticky-top-left",
            "avg-sticky-top-right",
            "avg-sticky-bottom-left",
            "avg-sticky-bottom-right",
        ]) {
            expect(grid.area.querySelector(`.${cls}`)).not.toBeNull();
        }
    });

    it("emits data-name when given one, for disambiguating instances", () => {
        const { grid } = track(createGrid({ name: "left-grid" }));
        expect(grid.root.getAttribute("data-name")).toBe("left-grid");
    });

    it("sizes the render area to the full scrollable extent", () => {
        const { grid } = track(createGrid());
        // 1000 rows x 20px + 20px whitespace
        expect(grid.area.style.height).toBe("20020px");
        expect(grid.area.style.width).toBe("1020px");
    });

    it("hides sticky regions that have no cells", () => {
        const { grid } = track(createGrid());
        const top = grid.area.querySelector(
            '[data-type="render-grid-sticky-top"]',
        ) as HTMLElement;
        expect(top.style.display).toBe("none");
    });

    it("shows and sizes the sticky top band when configured", () => {
        const { grid } = track(createGrid({ stickyTop: 1 }));
        const top = grid.area.querySelector(
            '[data-type="render-grid-sticky-top"]',
        ) as HTMLElement;

        expect(top.style.display).not.toBe("none");
        expect(top.style.height).toBe("20px");
        expect(top.style.top).toBe("0px");
    });
});

// ---------------------------------------------------------------------------

describe("first paint", () => {
    it("renders synchronously, so the grid is on screen when the constructor returns", () => {
        const { grid } = track(createGrid());
        expect(cellsIn(grid.area).length).toBe(11 * 6);
    });

    it("positions cells absolutely from the geometry", () => {
        const { grid } = track(createGrid());
        const cell = grid.area.querySelector(
            '[data-row="2"][data-col="3"]',
        ) as HTMLElement;

        expect(cell.style.top).toBe("40px");
        expect(cell.style.left).toBe("300px");
    });

    it("routes cells into their sticky region rather than the centre", () => {
        const { grid } = track(createGrid({ stickyTop: 1, stickyLeft: 1 }));

        const top = grid.area.querySelector(
            '[data-type="render-grid-sticky-top"]',
        ) as HTMLElement;
        const corner = grid.area.querySelector(
            '[data-type="render-grid-sticky-top-left"]',
        ) as HTMLElement;

        expect(cellsIn(corner).map((c) => c.getAttribute("data-row"))).toEqual(["0"]);
        expect(cellsIn(top).length).toBeGreaterThan(0);
        expect(
            cellsIn(grid.area).every((c) => c.getAttribute("data-row") !== "0"),
        ).toBe(true);
    });
});

// ---------------------------------------------------------------------------

describe("scrolling and the cell pool", () => {
    it("removes only the departed row and appends only the arrived one", async () => {
        const { grid } = track(createGrid());
        const before = grid.stats;

        grid.container.scrollTop = 21;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        const delta = {
            removed: grid.stats.cellsRemoved - before.cellsRemoved,
            appended: grid.stats.cellsAppended - before.cellsAppended,
        };

        // Row 0 leaves, row 11 arrives — six columns each. Nothing else is touched.
        expect(delta).toEqual({ removed: 6, appended: 6 });
        expect(cellsIn(grid.area).length).toBe(11 * 6);
    });

    it("does not write its own offset back over a scroll it has not been told about", async () => {
        const { grid } = track(createGrid());

        grid.container.scrollTop = 40;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // The scroll the paint has not heard about yet. A real one arrives exactly like this:
        // the event is delivered a frame after the position changed, sometimes after that
        // frame's rAF callbacks — so a paint runs with the container ahead of the model.
        grid.container.scrollTop = 200;
        grid.model.requestRepaint();
        await nextFrame();

        // The user's position stands. Putting the model's older offset back here undoes the
        // scroll, and since that write fires a scroll event of its own the two take turns:
        // a list that scrolls every other frame and shows a blank band in between.
        expect(grid.container.scrollTop).toBe(200);
    });

    it("puts the position back after the grid was hidden and reshown", async () => {
        const { grid, host } = track(createGrid());

        grid.container.scrollTop = 200;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // `display: none` zeroes the container's scrollTop behind the model's back — the one
        // case where the container is wrong and the model is right.
        giveLayout(host.firstElementChild as HTMLElement, 0, 0);
        grid.model.checkSize();
        grid.container.scrollTop = 0;

        giveLayout(host.firstElementChild as HTMLElement, 500, 200);
        grid.model.checkSize();
        await nextFrame();

        expect(grid.container.scrollTop).toBe(200);
    });

    it("stops allocating cell elements once the pool has warmed", async () => {
        const { grid, created, recycled } = track(createGrid());
        expect(created.length).toBe(11 * 6);

        const scrollTo = async (y: number) => {
            grid.container.scrollTop = y;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        };

        // The first scroll still allocates: the pool is empty until a paint has evicted
        // something, so whatever this frame admits has to be created.
        await scrollTo(41);
        const warm = created.length;
        expect(recycled.length).toBe(0);

        // From here on, every admitted cell must come out of the pool.
        for (let i = 1; i <= 30; i++) {
            await scrollTo(41 + i * 20);
        }

        expect(recycled.length).toBeGreaterThan(0);
        expect(created.length).toBe(warm);
        expect(grid.stats.pool.misses).toBe(warm);
        expect(grid.stats.pool.hits).toBeGreaterThan(150);
    });

    it("keeps the pool bounded while scrolling a long way", async () => {
        const { grid } = track(createGrid());

        for (let i = 1; i <= 40; i++) {
            grid.container.scrollTop = i * 40;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }

        // Steady state: the pool holds about one frame's evictions, not a growing backlog.
        expect(grid.pool.size).toBeLessThanOrEqual(12);
        expect(cellsIn(grid.area).length).toBe(11 * 6);
    });

    it("never hands out an element that is still in the DOM", async () => {
        const { grid } = track(createGrid());

        for (let i = 1; i <= 5; i++) {
            grid.container.scrollTop = i * 60;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }

        const attached = cellsIn(grid.area);
        expect(new Set(attached).size).toBe(attached.length);
    });

    it("does not repaint when the scroll stays inside the rendered band", async () => {
        const { grid } = track(createGrid());
        const before = grid.stats.paints;

        grid.container.scrollTop = 15;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        expect(grid.stats.paints).toBe(before);
    });
});

// ---------------------------------------------------------------------------

describe("paint scheduling", () => {
    it("coalesces several model updates into one paint", async () => {
        const { grid } = track(createGrid());
        const before = grid.stats.paints;

        grid.model.update({ rows: [1] });
        grid.model.update({ rows: [2] });
        grid.model.update({ rows: [3] });
        await nextFrame();

        expect(grid.stats.paints).toBe(before + 1);
    });

    it("re-renders a dirty cell in place, touching no DOM structure", async () => {
        const { grid } = track(createGrid());
        const target = grid.area.querySelector(
            '[data-row="4"][data-col="2"]',
        ) as HTMLElement;
        const before = grid.stats;

        grid.model.update({ cells: [{ row: 4, col: 2 }] });
        await nextFrame();

        // Same element, still in place: no insertion, no removal, nothing pooled. This is
        // what lets a focused cell or an open editor survive being marked dirty.
        expect(grid.area.querySelector('[data-row="4"][data-col="2"]')).toBe(target);
        expect(grid.stats.cellsAppended).toBe(before.cellsAppended);
        expect(grid.stats.cellsRemoved).toBe(before.cellsRemoved);
    });

    it("re-renders every cell in place on a full repaint", async () => {
        const { grid, created } = track(createGrid());
        const allocatedBefore = created.length;
        const before = grid.stats;

        grid.model.update({ all: true });
        await nextFrame();

        expect(grid.stats.paints).toBe(before.paints + 1);
        expect(grid.stats.cellsAppended).toBe(before.cellsAppended);
        expect(grid.stats.cellsRemoved).toBe(before.cellsRemoved);
        expect(created.length).toBe(allocatedBefore);
    });

    it("stops painting after destroy", async () => {
        const { grid } = track(createGrid());
        const before = grid.stats.paints;

        grid.destroy();
        grid.model.update({ all: true });
        await nextFrame();

        expect(grid.stats.paints).toBe(before);
    });
});

// ---------------------------------------------------------------------------

describe("destroy", () => {
    it("removes the root from the host and disposes the model", () => {
        const { grid, host } = createGrid();

        grid.destroy();

        expect(host.children.length).toBe(0);
        expect(grid.model.disposed).toBe(true);
        expect(grid.pool.size).toBe(0);
    });

    it("is safe to call twice", () => {
        const { grid } = createGrid();
        grid.destroy();
        expect(() => grid.destroy()).not.toThrow();
    });

    it("detaches the scroll listener", () => {
        const { grid } = createGrid();
        const spy = vi.spyOn(grid.model, "onScroll");

        grid.destroy();
        grid.container.dispatchEvent(new Event("scroll"));

        expect(spy).not.toHaveBeenCalled();
    });

    it("leaves other grids on the page untouched", () => {
        const a = track(createGrid());
        const b = track(createGrid());

        a.grid.destroy();

        expect(b.host.querySelector('[data-type="render-grid"]')).toBe(b.grid.root);
        expect(cellsIn(b.grid.area).length).toBe(11 * 6);
    });
});

// ---------------------------------------------------------------------------

describe("keyed pooling", () => {
    /**
     * A list whose rows are not all alike — the case a data grid never hits and a log view or
     * a notebook hits on every frame. `kind` is the consumer's own notion of "same shape"; the
     * engine only carries it.
     */
    function createHeterogeneousGrid() {
        const kinds = ["text", "table", "image"];
        const kindOf = new WeakMap<HTMLElement, string>();
        const builds: string[] = [];
        /** Every time a pooled element was reused for a kind it was not built for. */
        const wrongKind: string[] = [];

        const renderCell = (p: RenderCellParams): RenderedCell => {
            const kind = kinds[p.row % kinds.length];

            // `previous` stays the preferred path — but only when it is the right shape.
            const previous =
                p.previous && kindOf.get(p.previous) === kind ? p.previous : undefined;
            const cell = previous ?? p.recycle?.(kind) ?? document.createElement("div");
            p.setReuseKey?.(cell, kind);

            // The renderer rebuilds the inner structure only when the element it got is not
            // already the right shape. That is the whole point of the key: a correctly keyed
            // recycle skips this.
            const was = kindOf.get(cell);
            if (was !== kind) {
                if (was !== undefined) wrongKind.push(`${was}->${kind}`);
                builds.push(kind);
                cell.replaceChildren(document.createTextNode(kind));
                kindOf.set(cell, kind);
            }

            cell.setAttribute("data-type", "cell");
            cell.setAttribute("data-row", String(p.row));
            cell.setAttribute("data-col", String(p.col));
            cell.setAttribute("data-kind", kind);
            cell.style.setProperty("position", "absolute");
            cell.style.setProperty("left", `${p.style.left}px`);
            cell.style.setProperty("top", `${p.style.top}px`);
            return cell;
        };

        return { ...createGrid({ renderCell }), builds, wrongKind, kindOf };
    }

    it("passes setReuseKey to every renderCell call", () => {
        const seen: Array<boolean> = [];
        track(
            createGrid({
                renderCell: (p: RenderCellParams): RenderedCell => {
                    seen.push(typeof p.setReuseKey === "function");
                    const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
                    el.setAttribute("data-type", "cell");
                    el.style.setProperty("position", "absolute");
                    return el;
                },
            }),
        );

        expect(seen.length).toBeGreaterThan(0);
        expect(seen.every(Boolean)).toBe(true);
    });

    it("never recycles a cell of one kind into a row of another", async () => {
        const h = track(createHeterogeneousGrid()) as ReturnType<
            typeof createHeterogeneousGrid
        >;

        for (let i = 1; i <= 40; i++) {
            h.grid.container.scrollTop = i * 40;
            h.grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }

        expect(h.wrongKind).toEqual([]);
        expect(h.grid.stats.pool.hits).toBeGreaterThan(0);

        // Every painted cell shows the content its row asked for.
        for (const el of cellsIn(h.grid.area) as HTMLElement[]) {
            expect(el.textContent).toBe(el.getAttribute("data-kind"));
        }
    });

    it("still reuses across frames — a keyed pool is not a disabled pool", async () => {
        const h = track(createHeterogeneousGrid()) as ReturnType<
            typeof createHeterogeneousGrid
        >;
        const warm = h.builds.length;
        const warmMisses = h.grid.stats.pool.misses;

        for (let i = 1; i <= 30; i++) {
            h.grid.container.scrollTop = i * 20;
            h.grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }

        // Every element the pool hands back is already the right shape, so the only rebuilds
        // left are the ones the pool could not serve at all. Builds after warm-up equal
        // misses after warm-up, exactly: not one reuse cost a rebuild.
        expect(h.grid.stats.pool.hits).toBeGreaterThan(100);
        expect(h.builds.length - warm).toBe(h.grid.stats.pool.misses - warmMisses);
        expect(h.wrongKind).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// Task 35 — the two faces of scroll loss
// ---------------------------------------------------------------------------

describe("keepCellsAttached", () => {
    it("hides evicted cells instead of detaching them, and restores them on admission", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));
        const first = grid.area.querySelector('[data-row="0"]') as HTMLElement;
        expect(first).toBeTruthy();

        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // Still in the document — that is the whole point. A detached cell loses its iframe's
        // document and every nested scroll position inside it.
        expect(first.isConnected).toBe(true);
        expect(first.parentElement).toBe(grid.area);
        expect(first.style.display).toBe("none");

        grid.container.scrollTop = 0;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // Whatever was re-admitted is visible again: nothing may come back still hidden. The
        // cells still parked in the area are the pooled ones, which are meant to stay hidden
        // and are marked as such — and, crucially, no longer answer to a coordinate.
        const live = grid.area.querySelectorAll(
            ':scope > [data-type="cell"]:not([data-avg-pooled])',
        );
        expect(live.length).toBeGreaterThan(0);
        for (const el of live) {
            expect((el as HTMLElement).style.display).not.toBe("none");
        }
        for (const el of grid.area.querySelectorAll(":scope > [data-avg-pooled]")) {
            expect(el.hasAttribute("data-row")).toBe(false);
        }
        // Exactly one element claims the cell at 0,0 — a hidden cell must not shadow it.
        expect(
            grid.area.querySelectorAll('[data-row="0"][data-col="0"]').length,
        ).toBe(1);
    });

    it("detaches on pool overflow — the one eviction path that still removes a cell", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));
        // A pool that will not take anything forces every eviction down the overflow path.
        (grid.pool as unknown as { maxSize: number }).maxSize = 0;

        const first = grid.area.querySelector('[data-row="0"]') as HTMLElement;
        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // Bounded means bounded: a cell the pool refuses has nothing left to preserve it for,
        // and leaving it hidden in the document forever is the leak the bound exists to stop.
        expect(first.isConnected).toBe(false);
        expect(grid.stats.pool.discarded).toBeGreaterThan(0);
    });

    it("does not re-append a cell that is already in its region", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));
        grid.container.scrollTop = 200;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        const readmitted = grid.area.querySelector("[data-row]") as HTMLElement;
        const spy = vi.spyOn(grid.area, "append");
        grid.container.scrollTop = 220;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // `append` on an existing child is a *move* — remove plus insert — and a move resets
        // every scroller nested in the subtree. Anything already in place must be left alone.
        for (const call of spy.mock.calls) {
            for (const node of call) expect(node).not.toBe(readmitted);
        }
        spy.mockRestore();
    });

    it("re-parks cells rendered by a pass that a later recompute superseded", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));

        // Fill the pool, so the passes below have something to recycle.
        for (const y of [400, 0, 800, 0]) {
            grid.container.scrollTop = y;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }

        // Two recomputes inside one frame — a fast scroll, or two state writes landing in
        // separate microtasks. `renderCell` runs in the *model*, so both passes pull cells out
        // of the pool and un-hide them, but only the second is ever painted.
        grid.container.scrollTop = 600;
        grid.container.dispatchEvent(new Event("scroll"));
        grid.container.scrollTop = 0;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // The dropped pass's cells were never in `attached`, so no `syncRegion` can evict them:
        // without the loan ledger they stay visible for the life of the grid, a block of stale
        // rows sitting below the real content. A pooled cell answers to no coordinate.
        for (const el of grid.area.querySelectorAll(":scope > [data-avg-pooled]")) {
            expect(el.hasAttribute("data-row")).toBe(false);
        }
        const rows = cellsIn(grid.area)
            .filter((el) => !el.hasAttribute("data-avg-pooled"))
            .map((el) => Number(el.getAttribute("data-row")));
        expect(Math.max(...rows)).toBeLessThan(20);
    });

    it("re-pools a cell the renderer recycled and then dropped", async () => {
        let steal: HTMLElement | undefined;
        const { grid } = track(
            createGrid({
                keepCellsAttached: true,
                renderCell: (p: RenderCellParams): RenderedCell => {
                    // Takes a pooled cell and returns a different one: the loan is never
                    // accounted for by the paint, so only the ledger can give it back.
                    if (p.row === 0 && p.col === 0 && !steal) steal = p.recycle?.();
                    const el = p.previous ?? document.createElement("div");
                    el.setAttribute("data-type", "cell");
                    el.setAttribute("data-row", String(p.row));
                    el.setAttribute("data-col", String(p.col));
                    return el;
                },
            }),
        );

        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        grid.container.scrollTop = 0;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // Back in the pool, hidden, and claiming no coordinate — not stranded on screen.
        expect(steal).toBeTruthy();
        expect(steal!.hasAttribute("data-avg-pooled")).toBe(true);
        expect(steal!.style.display).toBe("none");
        expect(grid.stats.pool.released).toBeGreaterThan(0);
    });

    describe("a cell taken from the pool in one layout and not wanted in the next", () => {
        const scroll = (grid: RenderGrid, y: number) => {
            grid.container.scrollTop = y;
            grid.container.dispatchEvent(new Event("scroll"));
        };

        /**
         * Two layouts in most frames, and one in the others, which gets what the frame before it has
         * dropped. Every cell that stands for a coordinate has to be seen.
         */
        async function hiddenAfter(style: (el: HTMLElement, p: RenderCellParams) => void) {
            const { grid } = track(
                createGrid({
                    keepCellsAttached: true,
                    columnCount: 1,
                    renderCell: (p) => {
                        const el =
                            p.previous ?? p.recycle?.() ?? document.createElement("div");
                        style(el, p);
                        el.setAttribute("data-row", String(p.row));
                        return el;
                    },
                }),
            );
            const hidden: string[] = [];
            for (let i = 0; i < 12; i++) {
                if (i % 3) scroll(grid, (i * 337) % 6000);
                scroll(grid, (i * 911) % 6000);
                await nextFrame();
                const { visible } = grid.model.renderInfo.current;
                for (let row = visible.top; row <= visible.bottom; row++) {
                    const el = grid.area.querySelector<HTMLElement>(`[data-row="${row}"]`)!;
                    if (el.style.display === "none" || el.hasAttribute("data-avg-pooled")) {
                        hidden.push(`${i}:${row}`);
                    }
                }
            }
            return { grid, hidden };
        }

        it("shows again, when its renderer does not write `display`", async () => {
            const { hidden } = await hiddenAfter((el, p) => applyCellStyle(el, p.style));
            expect(hidden).toEqual([]);
        });

        it("shows again as the renderer wants it, when it does", async () => {
            const { grid, hidden } = await hiddenAfter((el, p) => {
                applyCellStyle(el, p.style);
                el.style.display = p.row % 2 ? "flex" : "grid";
            });
            expect(hidden).toEqual([]);
            // The one written for this row, not the one the element was hidden with.
            for (const el of grid.area.querySelectorAll<HTMLElement>("[data-row]")) {
                expect(el.style.display).toBe(
                    Number(el.getAttribute("data-row")) % 2 ? "flex" : "grid",
                );
            }
        });
    });

    it("shows the cells it has hidden after the option is switched off", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));
        for (const y of [2000, 0, 2000]) {
            grid.container.scrollTop = y;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
        }
        grid.setOptions({ keepCellsAttached: false });
        for (const y of [0, 2000]) {
            grid.container.scrollTop = y;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
            for (const el of grid.area.querySelectorAll<HTMLElement>("[data-row]")) {
                expect(el.style.display).not.toBe("none");
                expect(el.hasAttribute("data-avg-pooled")).toBe(false);
            }
        }
    });

    it("gives back a cell the pool has no room for as it was", async () => {
        const { grid } = track(createGrid({ keepCellsAttached: true }));
        (grid.pool as unknown as { maxSize: number }).maxSize = 0;
        const first = grid.area.querySelector('[data-row="0"]') as HTMLElement;
        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(first.isConnected).toBe(false);
        expect(first.style.display).toBe("");
        expect(first.hasAttribute("data-avg-pooled")).toBe(false);
    });

    it("leaves the default path detaching, exactly as before", async () => {
        const { grid } = track(createGrid());
        const first = grid.area.querySelector('[data-row="0"]') as HTMLElement;

        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        expect(first.isConnected).toBe(false);
        expect(first.style.display).toBe("");
    });
});

describe("scroll recovery", () => {
    it("exposes revalidate(), and it is safe after destroy", () => {
        const { grid } = track(createGrid());
        expect(() => grid.revalidate()).not.toThrow();
        grid.destroy();
        expect(() => grid.revalidate()).not.toThrow();
    });

    it("watches the host by default and stops watching on destroy", () => {
        const { grid } = track(createGrid());
        const observer = (grid as unknown as { hostObserver?: MutationObserver }).hostObserver;
        expect(observer).toBeDefined();
        const spy = vi.spyOn(observer as MutationObserver, "disconnect");
        grid.destroy();
        expect(spy).toHaveBeenCalled();
    });

    it("does not watch the host when asked not to", () => {
        const { grid } = track(createGrid({ watchHost: false }));
        expect(
            (grid as unknown as { hostObserver?: MutationObserver }).hostObserver,
        ).toBeUndefined();
    });
});

/**
 * Task 65 — the grid owns its scrollbars.
 *
 * The container keeps its native scrolling, so the wheel and the trackpad stay on the
 * compositor with the browser's own animation; only its *bar* is hidden, and the bar the user
 * drags is an empty strip whose scroll event moves the content, recomputes and paints in one
 * task. That last property is the whole point, and it is the one these tests pin: a drag
 * exposes a viewport sharing no row with the last one, so anything that leaves the offset and
 * the cells in different frames shows the reader an empty grid.
 */
describe("own scrollbars", () => {
    const stripsOf = (grid: RenderGrid) => ({
        y: grid.root.querySelector(
            '[data-type="render-grid-scrollbar-y"]',
        ) as HTMLElement | null,
        x: grid.root.querySelector(
            '[data-type="render-grid-scrollbar-x"]',
        ) as HTMLElement | null,
    });

    it("adds a strip per axis, each holding one spacer and no content", () => {
        const { grid } = track(createGrid());
        const { y, x } = stripsOf(grid);

        expect(y).not.toBeNull();
        expect(x).not.toBeNull();
        for (const strip of [y!, x!]) {
            expect(strip.parentElement).toBe(grid.root);
            expect(strip.children.length).toBe(1);
            expect(strip.textContent).toBe("");
            expect(strip.style.position).toBe("absolute");
        }
        // The spacer is what gives the strip something to scroll; it holds no cells.
        expect(y!.firstElementChild!.getAttribute("data-type")).toBe(
            "render-grid-scrollbar-spacer",
        );
    });

    it("leaves the container a real scroller, with only its own bar hidden", () => {
        const { grid } = track(createGrid());

        // Native scrolling is what keeps the wheel and the trackpad on the compositor, and it
        // is also what keeps `position: sticky` working on the nine regions.
        expect(grid.container.style.overflowY).toBe("auto");
        expect(grid.container.style.getPropertyValue("scrollbar-width")).toBe("none");
    });

    it("moves the content, recomputes and paints in the strip's own event — not a frame later", () => {
        const { grid } = track(createGrid());
        const { y } = stripsOf(grid);
        const paints = grid.stats.paints;
        const topRowBefore = grid.area.querySelector("[data-row]")!.getAttribute("data-row");

        y!.scrollTop = 200;
        y!.dispatchEvent(new Event("scroll"));

        // Deliberately no `await`: by the time the event handler has returned, the offset and
        // the cells that belong at it are both already written. Anything asserted after a
        // frame here would pass just as well against the defect.
        expect(grid.container.scrollTop).toBe(200);
        expect(grid.model.offset.y).toBe(200);
        expect(grid.stats.paints).toBe(paints + 1);
        expect(grid.area.querySelector("[data-row]")!.getAttribute("data-row")).not.toBe(
            topRowBefore,
        );
    });

    it("does not take the wheel", () => {
        const { grid } = track(createGrid());

        const wheel = new Event("wheel", { cancelable: true, bubbles: true });
        grid.root.dispatchEvent(wheel);

        // Taking it would mean `preventDefault`, which throws away the browser's own easing —
        // measured as visibly worse than the native scroll it replaced. The lag this leaves on
        // the wheel path is `overscanRow`'s job, which is what a runway is for.
        expect(wheel.defaultPrevented).toBe(false);
    });

    it("puts the thumb back on an offset it did not choose", async () => {
        const { grid } = track(createGrid());
        const { y } = stripsOf(grid);

        // `scrollToRow`, a queued scroll flushed after a paint, the repair of a position the
        // browser discarded: all of them write the container, because that is where the model
        // has always written. The thumb follows from its scroll event rather than from each caller.
        grid.container.scrollTop = 140;
        grid.container.dispatchEvent(new Event("scroll"));
        // With the next frame and not at once: writing `scrollTop` forces a layout, and doing it
        // behind a paint - which has just dirtied two million-pixel-tall boxes - measured five
        // times the paint cost on the gate.
        expect(y!.scrollTop).toBe(0);
        await nextFrame();
        expect(y!.scrollTop).toBe(140);
    });

    it("moves the thumb for a scroll that brings nothing new into view", async () => {
        const { grid } = track(createGrid({ rowCount: 11, whiteSpaceY: 0 }));
        const { y } = stripsOf(grid);
        const { paints } = grid.stats;

        for (const top of [3, 6]) {
            grid.container.scrollTop = top;
            grid.container.dispatchEvent(new Event("scroll"));
            await nextFrame();
            await nextFrame();
            expect(y!.scrollTop).toBe(top);
        }
        expect(grid.stats.paints).toBe(paints);
    });

    it("takes the thumb along when the scrollbar has been away", async () => {
        let rowCount = 100;
        const { grid } = track(createGrid({ rowCount: () => rowCount }));
        const { y } = stripsOf(grid);
        // As in a browser: what is not displayed cannot be scrolled, and comes back where it was.
        let top = 0;
        Object.defineProperty(y!, "scrollTop", {
            configurable: true,
            get: () => (y!.style.display === "none" ? 0 : top),
            set: (value: number) => {
                if (y!.style.display !== "none") top = value;
            },
        });
        const frames = async () => {
            for (let i = 0; i < 3; i++) await nextFrame();
        };
        grid.container.scrollTop = 140;
        grid.container.dispatchEvent(new Event("scroll"));
        await frames();
        expect(y!.scrollTop).toBe(140);

        for (const count of [2, 100]) {
            rowCount = count;
            grid.model.update({});
            await frames();
        }
        expect(grid.model.offset.y).toBe(0);
        expect(y!.style.display).toBe("block");
        expect(y!.scrollTop).toBe(0);
    });

    it("hears a drag that begins in the frame the thumb was put somewhere", async () => {
        const { grid } = track(createGrid());
        const { y } = stripsOf(grid);
        grid.container.scrollTop = 140;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();
        await nextFrame(); // the thumb is written here

        y!.scrollTop = 90;
        y!.dispatchEvent(new Event("scroll"));
        expect(grid.container.scrollTop).toBe(90);
    });

    it("does not read its own thumb write back as a gesture", async () => {
        const { grid } = track(createGrid());
        const { y } = stripsOf(grid);

        grid.container.scrollTop = 140;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();
        // The deferred thumb write lands here, and arms the guard.
        await nextFrame();

        const paints = grid.stats.paints;
        // The echo of the write above, arriving the way a real one does. Acting on it would
        // recompute a position already painted, every frame of every scroll.
        y!.dispatchEvent(new Event("scroll"));
        expect(grid.stats.paints).toBe(paints);
    });

    it("keeps the sticky regions sticky", () => {
        const { grid } = track(createGrid({ stickyTop: 1, stickyLeft: 1 }));

        // The reason the container stayed a scrollport rather than becoming a transform: these
        // resolve against it, and a transform on the area takes the header, the footer band and
        // the pinned columns off the viewport along with the rows.
        for (const part of ["sticky-top", "sticky-left"]) {
            const el = grid.root.querySelector(
                `[data-type="render-grid-${part}"]`,
            ) as HTMLElement;
            expect(el.style.position).toBe("sticky");
        }
    });

    it("takes the thumbs back to the content after the browser has discarded both", async () => {
        const { grid, host } = track(createGrid());
        const { y } = stripsOf(grid);
        grid.container.scrollTop = 140;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();
        await nextFrame();
        expect(y!.scrollTop).toBe(140);

        // Moved to another place in the page: every scroller in it is back at zero, and none of
        // them says so.
        document.body.append(document.createElement("section"));
        document.body.lastElementChild!.append(host);
        y!.scrollTop = 0;
        await new Promise((resolve) => setTimeout(resolve, 0));
        await nextFrame();
        await nextFrame();
        expect(y!.scrollTop).toBe(140);
    });

    it("keeps its strips out of the tab order, and the focus where it is", () => {
        const { grid } = track(createGrid());
        for (const strip of Object.values(stripsOf(grid))) {
            expect((strip as HTMLElement).tabIndex).toBe(-1);
            const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
            strip!.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
    });

    it("takes its strips with it on destroy", () => {
        const { grid } = createGrid();
        expect(stripsOf(grid).y).not.toBeNull();

        grid.destroy();

        expect(grid.root.parentElement).toBeNull();
        expect(document.querySelector('[data-type="render-grid-scrollbar-y"]')).toBeNull();
    });
});

describe("setOptions applies shell layout", () => {
    it("reapplies height and growToHeight, which were read once and never again", () => {
        const { grid } = track(createGrid({ height: "100%" }));

        expect(grid.root.style.height).toBe("100%");
        expect(grid.root.style.maxHeight).toBe("unset");

        grid.setOptions({ height: undefined, growToHeight: "150px" });

        // Before this, all three stayed exactly as constructed: measured in the browser, a
        // grid asked to cap itself at 150px sat at its original 400.
        expect(grid.root.style.height).toBe("unset");
        expect(grid.root.style.maxHeight).toBe("150px");
        expect(grid.container.style.maxHeight).toBe("150px");

        grid.setOptions({ growToHeight: "260px" });
        expect(grid.root.style.maxHeight).toBe("260px");
        expect(grid.container.style.maxHeight).toBe("260px");
    });

    it("reapplies growToWidth and the overflow that follows fitToWidth", async () => {
        const { grid } = track(createGrid({ columnWidth: () => "10%" }));

        expect(grid.container.style.maxWidth).toBe("unset");
        expect(grid.container.style.overflowX).toBe("auto");

        grid.setOptions({ growToWidth: "320px", fitToWidth: true });
        await nextFrame();

        expect(grid.container.style.maxWidth).toBe("320px");
        expect(grid.container.style.overflowX).toBe("hidden");
    });

    it("scrolls sideways under fitToWidth when the columns do not fit", async () => {
        // Ten columns of 100px in a viewport of 500.
        const { grid } = track(createGrid({ fitToWidth: true }));
        expect(grid.container.style.overflowX).toBe("auto");

        grid.setOptions({ columnCount: 4 });
        await nextFrame();
        expect(grid.container.style.overflowX).toBe("hidden");
    });

    it("renames the root, and takes the name off again", () => {
        const { grid } = track(createGrid({ name: "one" }));
        grid.setOptions({ name: "two" });
        expect(grid.root.getAttribute("data-name")).toBe("two");
        grid.setOptions({ name: undefined });
        expect(grid.root.hasAttribute("data-name")).toBe(false);
    });

    it("goes back to filling when the layout fields are cleared", () => {
        const { grid } = track(
            createGrid({ height: undefined, growToHeight: "150px", growToWidth: "320px" }),
        );
        expect(grid.root.style.maxHeight).toBe("150px");

        grid.setOptions({ height: "100%", growToHeight: undefined, growToWidth: undefined });

        expect(grid.root.style.height).toBe("100%");
        expect(grid.root.style.maxHeight).toBe("unset");
        expect(grid.container.style.maxHeight).toBe("unset");
        expect(grid.container.style.maxWidth).toBe("unset");
    });

    it("repaints so the geometry follows the new box, not just the styles", async () => {
        const { grid } = track(createGrid({ height: "100%" }));
        await nextFrame();
        const before = grid.stats.paints;

        grid.setOptions({ growToHeight: "260px" });
        await nextFrame();

        // `applyLayout` reads growTo* for the container's own sizing and only runs on a paint
        // whose geometry changed, so the change has to force one.
        expect(grid.stats.paints).toBeGreaterThan(before);
        expect(grid.container.style.height).toBe("unset");
    });

    it("moves no cells when only the layout changed", async () => {
        const { grid } = track(createGrid({ height: "100%" }));
        await nextFrame();
        grid.resetStats();

        grid.setOptions({ growToHeight: "260px" });
        await nextFrame();

        // The forced paint is a layout pass, not a repaint: the region sync is set arithmetic
        // over the same elements, so it appends nothing and removes nothing.
        expect(grid.stats.cellsAppended).toBe(0);
        expect(grid.stats.cellsRemoved).toBe(0);
    });

    it("a setOptions that touches no layout field leaves the shell alone", async () => {
        const { grid } = track(createGrid({ height: "100%" }));
        await nextFrame();
        const before = grid.stats.paints;

        grid.setOptions({ className: "custom" });
        await nextFrame();

        expect(grid.root.className).toBe("custom");
        expect(grid.root.style.height).toBe("100%");
        expect(grid.stats.paints).toBe(before);
    });
});

describe("after-paint scrolling reaches the shell", () => {
    it("a queued scroll is drained by the paint", async () => {
        const { grid } = track(createGrid({ height: "100%" }));
        await nextFrame();

        grid.model.scrollToRowAfterPaint(50, "top");
        expect(grid.container.scrollTop).toBe(0);

        await nextFrame();
        await nextFrame();

        expect(grid.container.scrollTop).toBe(1000);
    });

    it("a queued scroll is drained even by a paint with nothing to draw", async () => {
        const { grid } = track(createGrid({ height: "100%" }));
        await nextFrame();
        await nextFrame();
        const settled = grid.stats.paints;

        // Nothing about the geometry changes, so the model hands back the identical render
        // info and the paint takes its early return — the branch a late-laid-out grid reaches.
        grid.model.scrollToRowAfterPaint(30, "top");
        await nextFrame();
        await nextFrame();

        expect(grid.stats.paints).toBe(settled);
        expect(grid.container.scrollTop).toBe(600);
    });
});

// ---------------------------------------------------------------------------
// Task 34 — the cell lifecycle seam
// ---------------------------------------------------------------------------

describe("onCellAttached / onCellReleased", () => {
    it("reports every admission and every eviction, and attaches before releasing nothing", async () => {
        const attached: HTMLElement[] = [];
        const released: HTMLElement[] = [];
        const { grid } = track(
            createGrid({
                onCellAttached: (el) => attached.push(el),
                onCellReleased: (el) => released.push(el),
            }),
        );

        // The constructor paints synchronously, so the first window is already reported.
        expect(attached.length).toBe(cellsIn(grid.area).length);
        expect(released.length).toBe(0);
        for (const el of attached) expect(el.isConnected).toBe(true);

        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        expect(released.length).toBeGreaterThan(0);
        expect(attached.length).toBeGreaterThan(cellsIn(grid.area).length);
    });

    it("fires attach again when a retained hidden cell is re-admitted", async () => {
        const attached: HTMLElement[] = [];
        const released: HTMLElement[] = [];
        const { grid } = track(
            createGrid({
                keepCellsAttached: true,
                onCellAttached: (el) => attached.push(el),
                onCellReleased: (el) => released.push(el),
            }),
        );

        const first = grid.area.querySelector('[data-row="0"]') as HTMLElement;
        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // Released while staying in the document: "left the active set", not "detached".
        expect(released).toContain(first);
        expect(first.isConnected).toBe(true);
        expect(first.style.display).toBe("none");

        attached.length = 0;
        grid.container.scrollTop = 0;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // The whole reason the callback is not tied to `parentElement`: this element never
        // left the DOM, measured zero the whole time it was hidden, and must be looked at again.
        const back = grid.area.querySelector(
            '[data-row="0"][data-col="0"]',
        ) as HTMLElement;
        expect(attached).toContain(back);
        for (const el of attached) expect(el.style.display).not.toBe("none");
    });

    it("releases a cell the pool then refuses, before it is detached", async () => {
        const releasedWhileConnected: boolean[] = [];
        const { grid } = track(
            createGrid({
                keepCellsAttached: true,
                onCellReleased: (el) => releasedWhileConnected.push(el.isConnected),
            }),
        );
        (grid.pool as unknown as { maxSize: number }).maxSize = 0;

        grid.container.scrollTop = 2000;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();

        // The contract must not depend on the pool's overflow limit: every release is reported
        // while the element is still where it was.
        expect(releasedWhileConnected.length).toBeGreaterThan(0);
        expect(releasedWhileConnected.every(Boolean)).toBe(true);
    });

    it("costs nothing when neither callback is given", async () => {
        const { grid, calls } = track(createGrid());
        const before = calls.length;
        grid.container.scrollTop = 100;
        grid.container.dispatchEvent(new Event("scroll"));
        await nextFrame();
        expect(calls.length).toBeGreaterThan(before);
    });
});

describe("applyCellStyle", () => {
    /** The renderer of the README: nothing but the element, its place and its text. */
    const renderCell = (p: RenderCellParams): RenderedCell => {
        const el = p.previous ?? p.recycle?.() ?? document.createElement("div");
        applyCellStyle(el, p.style);
        el.textContent = `Item ${p.row}`;
        return el;
    };

    it("puts every cell in its place without a stylesheet", () => {
        const { grid } = createGrid({ renderCell });
        const cell = grid.area.lastElementChild as HTMLElement;
        const row = Number(cell.textContent!.slice(5));
        expect(row).toBeGreaterThan(0);
        expect(cell.style.position).toBe("absolute");
        expect(cell.style.top).toBe(`${row * 20}px`);
        expect(cell.style.height).toBe("20px");
        expect(cell.style.width).toBe("100px");
        grid.destroy();
    });

    it("writes only what changed, and the position once", () => {
        const el = document.createElement("div");
        const at = (left: number, top: number) =>
            ({ display: "inline-flex", position: "absolute", left, top, width: 100, height: 20 }) as const;
        applyCellStyle(el, at(0, 0));
        // A renderer may have a position of its own. It is not taken back.
        el.style.position = "relative";
        applyCellStyle(el, at(100, 40));
        expect(el.style.position).toBe("relative");
        expect([el.style.left, el.style.top]).toEqual(["100px", "40px"]);
        const written = vi.spyOn(el.style, "top", "set");
        applyCellStyle(el, at(200, 40));
        expect(written).not.toHaveBeenCalled();
    });
});

describe("the bands left and right", () => {
    it("are at the top of their line, whatever the height of the one beside them", () => {
        const { grid } = track(
            createGrid({ stickyTop: 1, stickyBottom: 1, stickyLeft: 1, stickyRight: 1 }),
        );
        for (const band of [
            "left",
            "right",
            "top-left",
            "top-right",
            "bottom-left",
            "bottom-right",
        ]) {
            const el = grid.root.querySelector<HTMLElement>(
                `[data-type="render-grid-sticky-${band}"]`,
            )!;
            expect(el.style.getPropertyValue("vertical-align")).toBe("top");
        }
    });
});

/** The heights are what a browser would answer; whether it looks right is a question for one. */
describe("a root that grows with its content", () => {
    const BAR = 15;

    /** 5 rows of 20 px, and columns of `columnWidth` in 500 px. */
    async function grown(columnWidth: number, cap: number, rowCount = 5) {
        const { grid } = track(
            createGrid({
                rowCount,
                columnCount: 8,
                columnWidth,
                whiteSpaceX: 0,
                whiteSpaceY: 0,
                height: undefined,
                growToHeight: `${cap}px`,
            }),
        );
        const { root, container, area } = grid;
        const viewport = () => {
            const max = container.style.maxHeight.includes("calc") ? cap - BAR : cap;
            return Math.min(parseFloat(area.style.height), max);
        };
        const margin = () => parseFloat(container.style.marginBottom) || 0;
        Object.defineProperty(container, "offsetHeight", { configurable: true, get: viewport });
        Object.defineProperty(root, "offsetHeight", {
            configurable: true,
            get: () => Math.min(viewport() + margin(), cap),
        });
        (grid as unknown as { barSize: number }).barSize = BAR;
        for (let i = 0; i < 3; i++) {
            grid.model.checkSize();
            grid.model.update({ all: true });
            await nextFrame();
        }
        const strip = (axis: string) =>
            root.querySelector<HTMLElement>(`[data-type="render-grid-scrollbar-${axis}"]`)!.style
                .display !== "none";
        return {
            grid,
            root: root.offsetHeight,
            viewport: viewport(),
            margin: container.style.marginBottom,
            x: strip("x"),
            y: strip("y"),
        };
    }

    it("grows by the horizontal scrollbar as well, and has no vertical one for it", async () => {
        const g = await grown(130, 300);
        expect(g).toMatchObject({ root: 100 + BAR, viewport: 100, x: true, y: false });
    });

    it("keeps the scrollbar within the cap, and scrolls to the last row above it", async () => {
        const g = await grown(130, 300, 50);
        expect(g).toMatchObject({ root: 300, viewport: 300 - BAR, x: true, y: true });
    });

    it("is what it was without a horizontal scrollbar", async () => {
        expect(await grown(60, 300)).toMatchObject({ root: 100, margin: "", x: false, y: false });
        expect(await grown(60, 300, 50)).toMatchObject({ root: 300, margin: "", x: false, y: true });
    });

    it("gives the room back when the columns fit again", async () => {
        const { grid } = await grown(130, 300);
        grid.setOptions({ columnWidth: 60 });
        await nextFrame();
        expect(grid.container.style.marginBottom).toBe("");
        expect(grid.container.style.maxHeight).toBe("300px");
    });
});

describe("drawing at once", () => {
    it("flush() paints what is marked and what it is given", () => {
        const { grid, calls } = track(createGrid());
        calls.length = 0;
        const { paints } = grid.stats;
        grid.model.update({ cells: [{ row: 1, col: 1 }] });
        grid.flush({ cells: [{ row: 2, col: 2 }] });
        expect(calls).toEqual([
            { row: 1, col: 1 },
            { row: 2, col: 2 },
        ]);
        expect(grid.stats.paints).toBe(paints + 1);
    });

    it("revealCell() has the cell in the document when it returns", () => {
        const { grid } = track(createGrid());
        expect(grid.root.querySelector('[data-row="500"]')).toBeNull();
        grid.revealCell(500, 9);
        expect(grid.root.querySelector('[data-row="500"][data-col="9"]')).not.toBeNull();
        expect(grid.container.scrollTop).toBe(501 * 20 - 200);
        expect(grid.container.scrollLeft).toBe(500);
        expect(grid.model.offset).toEqual({ x: 500, y: 501 * 20 - 200 });
    });

    it("revealCell() does not move a cell that can be seen, the last row included", () => {
        const { grid } = track(createGrid());
        const end = 1000 * 20 - 200; // the room after the last row is not in view
        grid.container.scrollTop = end;
        grid.container.dispatchEvent(new Event("scroll"));
        grid.revealCell(999, 0);
        expect(grid.container.scrollTop).toBe(end);
        grid.revealCell(995, 2);
        expect(grid.container.scrollTop).toBe(end);
    });

    it("revealCell() brings a cell out from under the header and the pinned column", () => {
        const { grid } = track(createGrid({ stickyTop: 1, stickyLeft: 1 }));
        grid.container.scrollTop = 200;
        grid.container.scrollLeft = 150;
        grid.container.dispatchEvent(new Event("scroll"));
        grid.revealCell(10, 2); // drawn, and covered by both
        expect(grid.container.scrollTop).toBe(180);
        expect(grid.container.scrollLeft).toBe(100);
    });

    it("does nothing after destroy", () => {
        const { grid } = createGrid();
        grid.destroy();
        expect(() => {
            grid.flush();
            grid.revealCell(1, 1);
            grid.scrollNow(0, 10);
        }).not.toThrow();
    });
});
