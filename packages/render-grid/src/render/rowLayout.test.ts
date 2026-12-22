/**
 * The row lengths and starts that are kept from frame to frame, against the plain calculation.
 *
 * Every way a height or the number of rows can change is a step here, in random order. After each
 * one the frame has to be what a grid that remembers nothing would have computed, down to the
 * position of every cell that was *not* rendered again.
 */

import { describe, expect, it, vi } from "vitest";
import { MeasuredRowHeights } from "../measured/MeasuredRowHeights";
import { calcRenderInfo, renderInfoInitialState } from "./renderInfo";
import type {
    CalcRenderInfoInput,
    CellStyle,
    ElementLength,
    RenderCellParams,
    RenderedCell,
    RenderInputPrepared,
} from "./types";

type DrawnCell = { row: number; style: CellStyle };

const renderCell = (p: RenderCellParams): RenderedCell =>
    ({ row: p.row, style: p.style }) as unknown as RenderedCell;
const drawn = (cell: RenderedCell) => cell as unknown as DrawnCell;

const makeInput = (over: Partial<CalcRenderInfoInput> = {}): CalcRenderInfoInput => ({
    offset: { x: 0, y: 0 },
    size: { width: 300, height: 200 },
    rowCount: 300,
    columnCount: 5,
    rowHeight: 20,
    columnWidth: 60,
    renderCell,
    stickyTop: 1,
    stickyLeft: 1,
    stickyRight: 1,
    stickyBottom: 0,
    overscanColumn: 0,
    overscanRow: 0,
    scrollBarWidth: 0,
    scrollBarHeight: 0,
    fitToWidth: false,
    ...over,
});

/** The frame, row by row and without a memory. */
function expectPlain(info: RenderInputPrepared, input: CalcRenderInfoInput): void {
    const { rowHeight, rowCount, stickyTop, stickyBottom } = input;
    const height = (row: number) =>
        typeof rowHeight === "number" ? rowHeight : (rowHeight(row) as number);
    const heights = Array.from({ length: rowCount }, (_, row) => height(row));
    const sum = (from: number, to: number) =>
        heights.slice(from, to).reduce((acc, h) => acc + h, 0);

    if (typeof rowHeight === "number") {
        expect(info.rowLength).toBe(rowHeight);
        expect(info.rowStarts).toBe(rowHeight);
    } else {
        expect(info.rowLength).toEqual(heights);
        expect(info.rowStarts).toEqual(heights.map((_, row) => sum(0, row)));
    }
    expect(info.innerSize.height).toBe(sum(0, rowCount) + (stickyBottom ? 0 : 20));
    expect(info.innerSize.stickyTopHeight).toBe(sum(0, stickyTop));
    expect(info.innerSize.stickyBottomHeight).toBe(sum(rowCount - stickyBottom, rowCount));

    const rowAt = (y: number) => {
        for (let row = 0, end = 0; row < rowCount; row++) {
            end += heights[row];
            if (end > y) return row;
        }
        return rowCount - 1;
    };
    const bandTop = sum(0, stickyTop);
    const bandBottom = sum(rowCount - stickyBottom, rowCount);
    expect(info.visible.top).toBe(rowAt(input.offset.y + bandTop));
    expect(info.visible.bottom).toBe(rowAt(input.offset.y + input.size.height - bandBottom));

    const check = (cells: RenderedCell[], bandStart: number) => {
        for (const { row, style } of cells.map(drawn)) {
            expect([row, style.height, style.top]).toEqual([
                row,
                heights[row],
                sum(bandStart, row),
            ]);
        }
    };
    check(info.cells, 0);
    check([...info.stickyTop, ...info.stickyTopLeft, ...info.stickyTopRight], 0);
    check([...info.stickyLeft, ...info.stickyRight], stickyTop);
    check(
        [...info.stickyBottom, ...info.stickyBottomLeft, ...info.stickyBottomRight],
        rowCount - stickyBottom,
    );
}

function random(seed: number) {
    let state = seed;
    return (below: number) => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        return (state >> 8) % below;
    };
}

/** A host's heights, in a function that says when they change or in one that does not. */
function makeHost(heights: number[], counted: boolean) {
    const own = [...heights];
    const fn = (row: number) => own[row] ?? 20;
    const versioned = Object.assign((row: number) => fn(row), { version: 0 });
    return {
        heights: own,
        rowHeight: counted ? versioned : fn,
        changed: () => void versioned.version++,
    };
}

describe("the rows kept between frames", () => {
    it.each(Array.from({ length: 60 }, (_, seed) => seed))(
        "equal the plain calculation, whatever changes (seed %i)",
        (seed) => {
            const next = random(seed * 7919 + 1);
            const someHeights = () => Array.from({ length: 400 }, () => 10 + next(5) * 10);
            let host = makeHost(someHeights(), next(2) === 0);
            let input = makeInput({ rowHeight: host.rowHeight });
            let info = calcRenderInfo(renderInfoInitialState, input);
            expectPlain(info, input);

            const steps: (() => void)[] = [
                // The host changes its own numbers behind the same function.
                () => void (host.heights[next(input.rowCount)] = 10 + next(9) * 10),
                () => void (host.heights[next(input.stickyTop + 1)] = 10 + next(9) * 10),
                () => void (host.heights[info.rendered.bottom] = 10 + next(9) * 10),
                () => void (host.heights[input.rowCount - 1] = 10 + next(9) * 10),
                () => {
                    const a = next(input.rowCount);
                    const b = next(input.rowCount);
                    [host.heights[a], host.heights[b]] = [host.heights[b], host.heights[a]];
                },
                () => void host.heights.unshift(30),
                () => void host.heights.splice(next(40), 1 + next(5)),
                // Another number of rows.
                () => void (input = { ...input, rowCount: Math.max(5, input.rowCount - next(60)) }),
                () => void (input = { ...input, rowCount: input.rowCount + next(60) }),
                // Another function, and none at all.
                () => {
                    host = makeHost(next(2) ? host.heights : someHeights(), next(2) === 0);
                    input = { ...input, rowHeight: host.rowHeight };
                },
                () => void (input = { ...input, rowHeight: 10 + next(3) * 10 }),
                () => void (input = { ...input, rowHeight: host.rowHeight }),
                // Bands.
                () => void (input = { ...input, stickyTop: next(3) }),
                () => void (input = { ...input, stickyBottom: next(3) }),
            ];

            for (let step = 0; step < 60; step++) {
                const scroll = next(3) === 0;
                const before = input.offset.y;
                if (!scroll) {
                    steps[next(steps.length)]();
                    host.changed();
                }
                const total = Array.from({ length: input.rowCount }, (_, row) =>
                    typeof input.rowHeight === "number"
                        ? input.rowHeight
                        : (input.rowHeight(row) as number),
                ).reduce((acc, h) => acc + h, 0);
                const max = Math.max(0, total - input.size.height);
                const y = scroll ? next(max + 1) : Math.min(before, max);
                input = {
                    ...input,
                    offset: { x: 0, y },
                    direction: { x: 0, y: y - before },
                    // A narrow update that names nothing: the geometry has to notice by itself.
                    rerender: scroll ? undefined : { cells: [] },
                };

                const last = info;
                info = calcRenderInfo(info, input);
                // A scroll inside what is drawn already keeps the frame, with the window it had.
                if (info !== last) expectPlain(info, input);
            }
        },
    );

    it("keeps the same arrays while nothing changed, and new ones when something did", () => {
        const heights = Array.from({ length: 300 }, (_, i) => 20 + (i % 3));
        const input = makeInput({ rowHeight: (row) => heights[row] });
        const first = calcRenderInfo(renderInfoInitialState, input);
        const scrolled = calcRenderInfo(first, {
            ...input,
            offset: { x: 0, y: 2000 },
            direction: { x: 0, y: 2000 },
        });
        expect(scrolled).not.toBe(first);
        expect(scrolled.rowLength).toBe(first.rowLength);
        expect(scrolled.rowStarts).toBe(first.rowStarts);

        // No `update()`, no new function: a scroll finds it all the same.
        heights[250] = 90;
        const changed = calcRenderInfo(scrolled, {
            ...input,
            offset: { x: 0, y: 4000 },
            direction: { x: 0, y: 2000 },
        });
        expect(changed.rowLength).not.toBe(first.rowLength);
        expect((changed.rowLength as number[])[250]).toBe(90);
        expect((first.rowLength as number[])[250]).toBe(21);
        expect((changed.rowStarts as number[])[251]).toBe(
            (first.rowStarts as number[])[251] + 69,
        );
    });

    it("asks a function without a version for every row, and one with it only when it moved", () => {
        const plain = vi.fn((_row: number) => 25);
        const frame = (old: RenderInputPrepared, rowHeight: ElementLength, y: number) =>
            calcRenderInfo(
                old,
                makeInput({ rowHeight, offset: { x: 0, y }, direction: { x: 0, y: 1 } }),
            );
        let info = frame(renderInfoInitialState, plain, 500);
        plain.mockClear();
        info = frame(info, plain, 1000);
        expect(plain).toHaveBeenCalledTimes(300);

        const asked = vi.fn((_row: number) => 25);
        const counted = Object.assign((row: number) => asked(row), { version: 0 });
        info = frame(renderInfoInitialState, counted, 500);
        asked.mockClear();
        info = frame(info, counted, 1000);
        info = frame(info, counted, 2000);
        expect(asked).not.toHaveBeenCalled();
        counted.version++;
        info = frame(info, counted, 3000);
        expect(asked).toHaveBeenCalledTimes(300);

        // The same version of another function says nothing.
        asked.mockClear();
        frame(info, Object.assign((row: number) => asked(row), { version: 1 }), 4000);
        expect(asked).toHaveBeenCalledTimes(300);
    });

    it("asks a function with a version only for the rows that were added", () => {
        const asked = vi.fn((_row: number) => 25);
        const rowHeight = Object.assign((row: number) => asked(row), { version: 0 });
        const info = calcRenderInfo(renderInfoInitialState, makeInput({ rowHeight }));
        asked.mockClear();
        const input = makeInput({ rowHeight, rowCount: 303, rerender: { all: true } });
        const grown = calcRenderInfo(info, input);
        expect(asked.mock.calls).toEqual([[300], [301], [302]]);
        expectPlain(grown, input);
    });

    it("finds the row past rows of no height, and none in an empty list", () => {
        const rowHeight = (row: number) => (row > 0 && row < 40 ? 0 : 20);
        const input = makeInput({ rowHeight, stickyTop: 0 });
        expectPlain(calcRenderInfo(renderInfoInitialState, input), input);

        const empty = calcRenderInfo(
            renderInfoInitialState,
            makeInput({ rowHeight, rowCount: 0, stickyTop: 0 }),
        );
        expect(empty.cells).toEqual([]);
        expect(empty.innerSize.height).toBe(20);
    });

    it("takes a percentage for no height, as a row cannot have one", () => {
        const info = calcRenderInfo(
            renderInfoInitialState,
            makeInput({ rowCount: 4, rowHeight: (row) => (row === 2 ? "50%" : 20) }),
        );
        expect(info.rowLength).toEqual([20, 20, 0, 20]);
        expect(info.rowStarts).toEqual([0, 20, 40, 40]);
    });
});

describe("measured heights", () => {
    it.each(Array.from({ length: 20 }, (_, seed) => seed))(
        "equal the plain calculation, whatever changes (seed %i)",
        (seed) => {
            vi.useFakeTimers();
            const next = random(seed * 104729 + 3);
            const hints: (number | undefined)[] = [];
            const props = { minRowHeight: 15, preferMinHeightForNewRows: seed % 2 === 0 };
            const heights = new MeasuredRowHeights(props);
            let input = makeInput({ rowHeight: heights.rowHeight });
            let info = calcRenderInfo(renderInfoInitialState, input);

            const steps: (() => void)[] = [
                () => heights.setRowHeight(next(input.rowCount), 10 + next(100)),
                () => heights.setRowHeight(info.rendered.bottom, 10 + next(100)),
                () => heights.setProps({ ...props, minRowHeight: 10 + next(30) }),
                () => heights.setProps({ ...props, preferMinHeightForNewRows: next(2) === 0 }),
                // Changed in place, by a host that kept the object.
                () => void (props.minRowHeight = 10 + next(30)),
                () => heights.setProps(props),
                () => heights.setProps({ ...props, getInitialRowHeight: (row) => hints[row] }),
                () => void (hints[next(input.rowCount)] = 10 + next(100)),
                () => void (input = { ...input, rowCount: 200 + next(200) }),
            ];
            for (let step = 0; step < 40; step++) {
                steps[next(steps.length)]();
                vi.advanceTimersByTime(60);
                input = { ...input, rerender: { cells: [] } };
                info = calcRenderInfo(info, input);
                expectPlain(info, input);
            }
            heights.dispose();
            vi.useRealTimers();
        },
    );

    it("are not asked for again on a scroll, unless a host gives hints", () => {
        const heights = new MeasuredRowHeights({ minRowHeight: 30 });
        const before = calcRenderInfo(
            renderInfoInitialState,
            makeInput({ rowHeight: heights.rowHeight }),
        );
        expect(before.rowHeightVersion).toBeDefined();
        expect(heights.rowHeight.version).toBe(before.rowHeightVersion);

        heights.setProps({ minRowHeight: 30, getInitialRowHeight: () => 40 });
        expect(heights.rowHeight.version).toBeUndefined();
    });
});
