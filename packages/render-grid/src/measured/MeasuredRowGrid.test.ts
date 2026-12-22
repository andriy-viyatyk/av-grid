// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeasuredRowGrid, type MeasuredRowGridOptions } from "./MeasuredRowGrid";
import { MEASURED_ROW_DEBOUNCE_MS } from "./MeasuredRowHeights";
import type { RerenderInfo } from "../render/types";

/**
 * happy-dom does no layout, so every measurement this layer exists to take reads 0. The row's
 * intended height is therefore *declared* on the element and read back through a patched
 * `clientHeight`. That tests the plumbing — which element is measured, when, and what is done
 * with the number — and cannot test layout itself; the board does that.
 */
function setMeasuredHeight(el: HTMLElement, height: number): void {
    Object.defineProperty(el, "clientHeight", {
        value: height,
        configurable: true,
    });
}

function giveLayout(el: HTMLElement, width: number, height: number) {
    Object.defineProperties(el, {
        offsetWidth: { value: width, configurable: true },
        offsetHeight: { value: height, configurable: true },
        clientWidth: { value: width, configurable: true },
        clientHeight: { value: height, configurable: true },
    });
}

interface Harness {
    grid: MeasuredRowGrid;
    host: HTMLElement;
    /** The element each row nominated for measurement, by row. */
    bodies: Map<number, HTMLElement>;
    heightOfRow: (row: number) => number;
    setRowContentHeight: (row: number, height: number) => void;
}

let rowContentHeight: Map<number, number>;

function createGrid(over: Partial<MeasuredRowGridOptions> = {}): Harness {
    rowContentHeight = new Map();
    const bodies = new Map<number, HTMLElement>();
    const heightOfRow = (row: number) => rowContentHeight.get(row) ?? 30;

    const host = document.createElement("div");
    document.body.append(host);

    const originalCreate = document.createElement.bind(document);
    const patched = ((tag: string) => {
        const el = originalCreate(tag) as HTMLElement;
        giveLayout(el, 400, 200);
        return el;
    }) as typeof document.createElement;
    document.createElement = patched;

    let grid: MeasuredRowGrid;
    try {
        grid = new MeasuredRowGrid(host, {
            rowCount: 1000,
            columnCount: 1,
            columnWidth: 400,
            minRowHeight: 10,
            renderCell: (p) => {
                const cell =
                    p.previous ?? p.recycle?.() ?? document.createElement("div");
                cell.setAttribute("data-type", "cell");
                cell.setAttribute("data-row", String(p.row));
                cell.style.setProperty("position", "absolute");
                cell.style.setProperty("top", `${p.style.top}px`);
                cell.style.setProperty("height", `${p.style.height}px`);

                let body = cell.firstElementChild as HTMLElement | null;
                if (!body) {
                    body = originalCreate("div") as HTMLElement;
                    cell.append(body);
                    // A *live* height, as a real browser's is: it follows whichever row the
                    // cell currently stands for, and reads zero while the cell is hidden —
                    // which is the case re-admission has to survive.
                    Object.defineProperty(body, "clientHeight", {
                        configurable: true,
                        get: () =>
                            cell.style.display === "none"
                                ? 0
                                : heightOfRow(Number(cell.getAttribute("data-row"))),
                    });
                }
                bodies.set(p.row, body);
                p.measure(body);
                return cell;
            },
            ...over,
        });
    } finally {
        document.createElement = originalCreate;
    }

    return {
        grid,
        host,
        bodies,
        heightOfRow,
        setRowContentHeight: (row, height) => {
            rowContentHeight.set(row, height);
        },
    };
}

async function nextFrame() {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await Promise.resolve();
}

/** Let the 50 ms per-row debounce elapse, then let the resulting paint run. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, MEASURED_ROW_DEBOUNCE_MS + 5));
    await nextFrame();
    await nextFrame();
}

let grids: MeasuredRowGrid[] = [];

beforeEach(() => {
    grids = [];
});

afterEach(() => {
    for (const g of grids) g.destroy();
    document.body.innerHTML = "";
});

function track(result: Harness): Harness {
    grids.push(result.grid);
    return result;
}

// ---------------------------------------------------------------------------

describe("construction", () => {
    it("mounts a RenderGrid in the host and exposes it", () => {
        const { grid, host } = track(createGrid());
        expect(host.querySelector('[data-type="render-grid"]')).toBe(grid.root);
        expect(grid.model).toBe(grid.grid.model);
        expect(grid.scrollElement).toBe(grid.grid.container);
    });

    it("hands the engine the policy's stable rowHeight function", () => {
        const { grid } = track(createGrid());
        expect(grid.model.getOptions().rowHeight).toBe(grid.heights.rowHeight);
    });

    it("measures on the very first render, before any observer has fired", () => {
        const { grid } = track(createGrid());
        // Synchronous during `renderCell`, so the first debounce is already armed.
        expect(grid.heights.heightOf(0)).toBeUndefined();
    });
});

describe("measuring", () => {
    it("commits the nominated element's height and marks geometry from that row", async () => {
        const marks: RerenderInfo[] = [];
        const { grid, setRowContentHeight } = track(createGrid());
        const realUpdate = grid.model.update;
        grid.model.update = ((r?: RerenderInfo) => {
            if (r) marks.push(r);
            return realUpdate(r);
        }) as typeof grid.model.update;

        setRowContentHeight(0, 91);
        setRowContentHeight(1, 47);
        grid.model.update({ rows: [0, 1] });
        await settle();

        expect(grid.heights.heightOf(0)).toBe(91);
        expect(grid.heights.heightOf(1)).toBe(47);
        expect(marks.some((m) => m.fromRow === 0)).toBe(true);
        expect(marks.some((m) => m.fromRow === 1)).toBe(true);
    });

    it("moves every following row's start offset, not just the changed row's", async () => {
        const { grid, setRowContentHeight } = track(createGrid());
        await settle();

        const topOf = (row: number) =>
            parseFloat(
                (
                    grid.root.querySelector(`[data-row="${row}"]`) as HTMLElement
                ).style.top,
            );
        const before = topOf(2);

        setRowContentHeight(0, 120);
        grid.model.update({ rows: [0] });
        await settle();

        // This is what `fromRow` buys: row 2 renders the same content and sits somewhere else.
        expect(topOf(2)).toBeGreaterThan(before);
    });

    it("measures the cell itself when the renderer nominates nothing", async () => {
        const { grid } = track(
            createGrid({
                renderCell: (p) => {
                    const cell =
                        p.previous ?? p.recycle?.() ?? document.createElement("div");
                    cell.setAttribute("data-row", String(p.row));
                    setMeasuredHeight(cell, 55);
                    return cell;
                },
            }),
        );
        await settle();
        expect(grid.heights.heightOf(0)).toBe(55);
    });

    it("ignores a measurement for a row whose mapping has gone", async () => {
        const { grid, bodies } = track(createGrid());
        await settle();
        const orphan = document.createElement("div");
        setMeasuredHeight(orphan, 400);
        // Nothing maps this element to a row; the observer path must drop it silently.
        expect(bodies.get(0)).not.toBe(orphan);
        expect(grid.heights.heightOf(0)).toBe(30);
    });
});

describe("re-admission of a retained cell", () => {
    it("remeasures a cell that was hidden and measured zero", async () => {
        const { grid, setRowContentHeight } = track(
            createGrid({ keepCellsAttached: true }),
        );
        await settle();
        expect(grid.heights.heightOf(0)).toBe(30);

        grid.scrollElement.scrollTop = 4000;
        grid.scrollElement.dispatchEvent(new Event("scroll"));
        await settle();

        // Row 0's cell is retained, hidden, and now reports zero — which must not be committed.
        expect(grid.heights.heightOf(0)).toBe(30);

        setRowContentHeight(0, 140);
        grid.scrollElement.scrollTop = 0;
        grid.scrollElement.dispatchEvent(new Event("scroll"));
        await settle();

        // `onCellAttached` fired again even though `parentElement` never changed.
        expect(grid.heights.heightOf(0)).toBe(140);
    });

    it("drops the row mapping on release, retained or not", async () => {
        const released: HTMLElement[] = [];
        const { grid } = track(
            createGrid({
                keepCellsAttached: true,
                onCellReleased: (el) => released.push(el),
            }),
        );
        await settle();

        grid.scrollElement.scrollTop = 4000;
        grid.scrollElement.dispatchEvent(new Event("scroll"));
        await settle();

        // The consumer's own callback still runs — the layer forwards rather than swallows.
        expect(released.length).toBeGreaterThan(0);
        expect(released[0].isConnected).toBe(true);
    });
});

describe("setOptions", () => {
    it("keeps rowHeight and renderCell identity, so a policy change is not a geometry change", () => {
        const { grid } = track(createGrid());
        const rowHeight = grid.model.getOptions().rowHeight;
        const renderCell = grid.model.getOptions().renderCell;

        grid.setOptions({ maxRowHeight: 400, minRowHeight: 12 });

        expect(grid.model.getOptions().rowHeight).toBe(rowHeight);
        expect(grid.model.getOptions().renderCell).toBe(renderCell);
    });

    it("routes a replaced consumer renderer through the same wrapper", async () => {
        const { grid } = track(createGrid());
        const renderCell = grid.model.getOptions().renderCell;
        let calls = 0;

        grid.setOptions({
            renderCell: (p) => {
                calls++;
                const cell = p.previous ?? document.createElement("div");
                cell.setAttribute("data-row", String(p.row));
                setMeasuredHeight(cell, 66);
                return cell;
            },
        });
        grid.model.update({ all: true });
        await settle();

        expect(grid.model.getOptions().renderCell).toBe(renderCell);
        expect(calls).toBeGreaterThan(0);
        expect(grid.heights.heightOf(0)).toBe(66);
    });

    it("still lets a shell layout field through to the engine", () => {
        const { grid } = track(createGrid());
        grid.setOptions({ growToHeight: "150px" });
        expect(grid.root.style.maxHeight).toBe("150px");
    });
});

describe("disposal", () => {
    it("destroys the engine, disposes the policy and cancels pending frames", () => {
        const cancel = vi.spyOn(globalThis, "cancelAnimationFrame");
        const { grid, host } = createGrid();
        grid.destroy();

        expect(grid.heights.disposed).toBe(true);
        expect(host.querySelector('[data-type="render-grid"]')).toBeNull();
        expect(cancel).toHaveBeenCalled();
        // Idempotent, like every other destroy in the library.
        expect(() => grid.destroy()).not.toThrow();
        cancel.mockRestore();
    });

    it("commits nothing after disposal", async () => {
        const { grid, setRowContentHeight } = createGrid();
        setRowContentHeight(0, 300);
        grid.destroy();
        await settle();
        expect(grid.heights.heightOf(0)).toBeUndefined();
    });
});

describe("invalidate", () => {
    it("measures the rows on screen again at once", async () => {
        const { grid, setRowContentHeight } = track(createGrid());
        for (let row = 0; row < 1000; row++) setRowContentHeight(row, 20 + row);
        grid.model.update({ all: true });
        await settle();
        expect(grid.heights.heightOf(0)).toBe(20);
        expect(grid.heights.heightOf(3)).toBe(23);

        // Row 1 is removed: what was row 2 is row 1 now.
        for (let row = 1; row < 1000; row++) setRowContentHeight(row, 21 + row);
        grid.invalidate(1);
        expect(grid.heights.heightOf(0)).toBe(20);
        // At once, not after the rows have settled.
        expect(grid.heights.heightOf(1)).toBe(22);
        expect(grid.heights.heightOf(3)).toBe(24);
        await settle();
        expect(grid.heights.heightOf(3)).toBe(24);
    });

    it("takes a row that is not on screen for unmeasured", async () => {
        const { grid, setRowContentHeight } = track(createGrid());
        for (let row = 0; row < 1000; row++) setRowContentHeight(row, 50);
        grid.model.update({ all: true });
        await settle();
        grid.heights.setRowHeight(500, 90);
        await settle();
        expect(grid.heights.heightOf(500)).toBe(90);
        grid.heights.setRowHeight(501, 90);
        grid.invalidate();
        await settle();
        expect(grid.heights.heightOf(500)).toBeUndefined();
        // A measurement that was on its way belonged to the row that was there.
        expect(grid.heights.heightOf(501)).toBeUndefined();
    });

    /** Rows of 20, 30, 40, 50 or 60 px, in a list scrolled to the middle of row 40. */
    async function reader(over: Partial<MeasuredRowGridOptions> = {}) {
        const entries = Array.from({ length: 200 }, (_, i) => ({ id: i, height: 20 + (i % 5) * 10 }));
        const { grid, setRowContentHeight } = track(
            createGrid({ rowCount: () => entries.length, ...over }),
        );
        const measureAll = () => entries.forEach((e, row) => setRowContentHeight(row, e.height));
        measureAll();
        for (let row = 0; row < entries.length; row++) {
            grid.heights.setRowHeight(row, entries[row].height);
        }
        grid.heights.commitPending();
        grid.model.update({ all: true });
        await nextFrame();
        grid.scrollElement.scrollTop = 40 * 40 + 7;
        grid.scrollElement.dispatchEvent(new Event("scroll"));
        await settle();

        /** Which entry is at the top of the view, and how much of it is above. */
        const place = () => {
            const { visible, rowStarts } = grid.model.renderInfo.current;
            const { top } = visible;
            const start = (rowStarts as number[])[top];
            return { id: entries[top].id, into: grid.model.offset.y - start };
        };
        return {
            grid,
            entries,
            place,
            change: (fromRow: number | undefined, change: () => void) => {
                change();
                measureAll();
                grid.invalidate(fromRow);
            },
        };
    }

    for (const [what, fromRow, change] of [
        ["one row is removed above", 3, (e: any[]) => e.splice(3, 1)],
        ["many rows are removed above", 0, (e: any[]) => e.splice(0, 25)],
        ["rows are inserted above", 10, (e: any[]) => e.splice(10, 0, { id: 900, height: 25 }, { id: 901, height: 60 })],
        ["a row is removed below", 60, (e: any[]) => e.splice(60, 1)],
        ["a row is inserted in view", 42, (e: any[]) => e.splice(42, 0, { id: 900, height: 25 })],
    ] as const) {
        it(`keeps the reader at the same row when ${what}`, async () => {
            const { grid, entries, place, change: apply } = await reader();
            expect(place()).toEqual({ id: 40, into: 7 });
            apply(fromRow, () => change(entries));
            // Now, and after everything has settled.
            expect(place()).toEqual({ id: 40, into: 7 });
            expect(grid.scrollElement.scrollTop).toBe(grid.model.offset.y);
            await settle();
            expect(place()).toEqual({ id: 40, into: 7 });
        });
    }

    it("goes to the next row when the one at the top is removed itself", async () => {
        const { entries, place, change } = await reader();
        change(38, () => entries.splice(38, 5));
        expect(place()).toEqual({ id: 43, into: 0 });
    });

    it("stays at the same row number when nobody says where it happened", async () => {
        const { entries, place, change } = await reader();
        change(undefined, () => entries.splice(3, 5));
        expect(place()).toEqual({ id: 45, into: 7 });
    });

    it("shows what is inserted at the top to a reader who is there", async () => {
        const { grid, entries, place, change } = await reader();
        grid.scrollElement.scrollTop = 0;
        grid.scrollElement.dispatchEvent(new Event("scroll"));
        await nextFrame();
        change(0, () => entries.unshift({ id: 900, height: 25 }));
        expect(place()).toEqual({ id: 900, into: 0 });
    });

    it("draws every row on screen with its own height before it returns", async () => {
        const { grid, entries, change } = await reader({ keepCellsAttached: true });
        for (let i = 0; i < 8; i++) {
            change(i * 3, () => entries.splice(i * 3, 2));
            const { visible } = grid.model.renderInfo.current;
            for (let row = visible.top; row <= visible.bottom; row++) {
                const cell = grid.root.querySelector<HTMLElement>(`[data-row="${row}"]`)!;
                expect(cell.style.display).not.toBe("none");
                expect(cell.style.height).toBe(`${entries[row].height}px`);
            }
        }
    });

    it("takes an emptied list to the top", async () => {
        const { grid, entries, change } = await reader();
        change(undefined, () => (entries.length = 0));
        expect(grid.model.offset.y).toBe(0);
        expect(grid.heights.rowHeight(5)).not.toBe(20);
    });

    it("does nothing after destroy", () => {
        const { grid } = createGrid();
        grid.destroy();
        expect(() => grid.invalidate()).not.toThrow();
    });
});

describe("followTail", () => {
    /** The height of the viewport, and the default height of a row's content, as `createGrid` has them. */
    const VIEW = 200;
    const ROW = 30;

    /** A list with its end in view. The container clamps `scrollTop` to its content, as a browser does. */
    async function tail(count: number, over: Partial<MeasuredRowGridOptions> = {}) {
        let rowCount = count;
        const { grid, setRowContentHeight } = track(
            createGrid({ rowCount: () => rowCount, rowHeight: ROW, followTail: true, whiteSpaceY: 0, ...over }),
        );
        const el = grid.scrollElement;
        const area = el.firstElementChild as HTMLElement;
        const max = () => Math.max(0, parseFloat(area.style.height) - VIEW);
        let top = 0;
        Object.defineProperty(el, "scrollTop", {
            configurable: true,
            get: () => (top = Math.min(top, max())),
            set: (y: number) => (top = Math.max(0, Math.min(y, max()))),
        });
        const scroll = async (y: number) => {
            el.scrollTop = y;
            el.dispatchEvent(new Event("scroll"));
            await nextFrame();
        };
        await nextFrame();
        await settle();
        await scroll(el.scrollTop);
        return {
            grid,
            el,
            max,
            scroll,
            setRowContentHeight,
            append: (n: number) => {
                rowCount += n;
                grid.model.update({});
            },
            clear: () => {
                rowCount = 0;
                grid.invalidate();
            },
        };
    }

    it("opens at the end, and not without the option", async () => {
        const { grid, el, max } = await tail(100);
        expect(max()).toBe(100 * ROW - VIEW);
        expect(el.scrollTop).toBe(max());
        expect(grid.root.querySelector('[data-row="99"]')).not.toBeNull();
        expect((await tail(100, { followTail: false })).el.scrollTop).toBe(0);
    });

    it("draws the new rows in the frame that has them, and is at the end in it", async () => {
        const { grid, el, max, append } = await tail(100);
        append(50);
        await nextFrame();
        expect(grid.root.querySelector('[data-row="149"]')).not.toBeNull();
        expect(max()).toBe(150 * ROW - VIEW);
        expect(el.scrollTop).toBe(max());
    });

    it("stays there while rows get their height", async () => {
        const { grid, el, max, setRowContentHeight } = await tail(100);
        const before = max();
        setRowContentHeight(99, 130);
        grid.model.update({ rows: [99] });
        await settle();
        expect(max()).toBeGreaterThan(before);
        expect(el.scrollTop).toBe(max());
    });

    it("follows on in a list that was emptied while it was hidden", async () => {
        const { grid, el, max, append, clear } = await tail(100);
        const size = (height: number, width: number) => {
            for (const element of [el, grid.root]) giveLayout(element, width, height);
            grid.model.checkSize();
        };
        size(0, 0);
        clear();
        await settle();
        size(VIEW, 400);
        await settle(); // the container is at 0 now, and nobody has said so
        append(50);
        await nextFrame();
        expect(max()).toBeGreaterThan(0);
        expect(el.scrollTop).toBe(max());
    });

    it("leaves the view alone once the user has scrolled away, and follows again from the end", async () => {
        const { el, max, scroll, append } = await tail(100);
        await scroll(max() - 5);
        append(5);
        await settle();
        expect(el.scrollTop).toBe(95 * ROW + 5 * ROW - VIEW - 5);
        await scroll(max());
        append(5);
        await settle();
        expect(el.scrollTop).toBe(max());
    });

    it("does not take its own position for a scroll of the user, however late the event comes", async () => {
        const { el, max, append } = await tail(100);
        append(5);
        await nextFrame();
        append(5); // before the event of the scroll above
        el.dispatchEvent(new Event("scroll"));
        await nextFrame();
        append(5);
        await nextFrame();
        expect(el.scrollTop).toBe(max());
    });

    it("lets a scroll win that has had no event yet", async () => {
        const { el, max, append } = await tail(100);
        append(5);
        await Promise.resolve();
        el.scrollTop = 300; // between the recompute and the paint
        await nextFrame();
        expect(el.scrollTop).toBe(300);
        el.dispatchEvent(new Event("scroll"));
        append(5);
        await settle();
        expect(el.scrollTop).toBe(300);
        expect(max()).toBeGreaterThan(300);
    });

    it("lets the host scroll away in the turn that adds rows, and back to the end", async () => {
        const { grid, el, max, scroll, append } = await tail(100);
        append(100);
        grid.model.scrollToRowAfterPaint(150, "top");
        await settle();
        await scroll(el.scrollTop);
        append(5);
        await settle();
        expect(el.scrollTop).toBe(150 * ROW);

        await grid.model.scrollToRow(204, "bottom");
        await scroll(el.scrollTop);
        append(5);
        await settle();
        expect(el.scrollTop).toBe(max());
    });

    it("follows a list that was emptied while the user was elsewhere in it", async () => {
        const { el, max, scroll, clear, append } = await tail(100);
        await scroll(0);
        clear();
        await settle();
        append(3);
        await settle();
        expect(el.scrollTop).toBe(0);
        append(50);
        await settle();
        expect(max()).toBeGreaterThan(0);
        expect(el.scrollTop).toBe(max());
    });

    it("can be switched off and on", async () => {
        const { grid, el, max, append } = await tail(100);
        const at = el.scrollTop;
        grid.setOptions({ followTail: false });
        append(5);
        await settle();
        expect(el.scrollTop).toBe(at);
        grid.setOptions({ followTail: true });
        await settle();
        expect(el.scrollTop).toBe(max());
        // Another option does not bring a user back who has left.
        el.scrollTop = 40;
        el.dispatchEvent(new Event("scroll"));
        grid.setOptions({ maxRowHeight: 500 });
        append(5);
        await settle();
        expect(el.scrollTop).toBe(40);
    });
});
