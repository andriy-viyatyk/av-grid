// @vitest-environment happy-dom
/**
 * What a column change does to the rows: nothing, unless a search, a filter or a sort reads what
 * changed. The last test asks a grid that has just been built whether that was right.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "./AVGrid";
import type { AVGridOptions } from "./options";
import type { Column } from "./types";

interface Row {
    id: number;
    name: string;
    team: string;
    score: number;
}

const TEAMS = ["red", "green", "blue"];
const makeRows = (count = 30): Row[] =>
    Array.from({ length: count }, (_, i) => ({
        id: i,
        name: `name ${(i * 7) % count}`,
        team: TEAMS[i % 3],
        score: (i * 13) % 10,
    }));

let host: HTMLElement;
beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
});
afterEach(() => host.remove());

/** A grid whose every filter call and sort projection is counted. */
function counted(options: Partial<AVGridOptions<Row>> = {}) {
    const match = vi.fn((value: string, row: Row) => row.team === value);
    const project = vi.fn((row: Row) => row.score);
    const onVisibleRowsChange = vi.fn();
    const columns: Column<Row>[] = [
        { key: "name" },
        {
            key: "team",
            filter: {
                name: "team",
                label: (value) => String(value),
                create: () => ({ element: document.createElement("i"), getValue: () => undefined }),
                match,
            },
        },
        { key: "score", sortValue: project },
        { key: "id" },
    ];
    const grid = AVGrid.create<Row>(host, {
        rows: makeRows(),
        columns,
        filters: [{ columnKey: "team", value: "red" }],
        sort: { key: "score", direction: "desc" },
        onVisibleRowsChange,
        ...options,
    });
    const forget = () => [match, project, onVisibleRowsChange].forEach((f) => f.mockClear());
    forget();
    const expectNoWork = () => {
        expect(match).not.toHaveBeenCalled();
        expect(project).not.toHaveBeenCalled();
        expect(onVisibleRowsChange).not.toHaveBeenCalled();
    };
    return { grid, forget, expectNoWork, project, onVisibleRowsChange };
}

const names = (grid: AVGrid<Row>) => grid.getVisibleRows().map((r) => r.name);

describe("a column change that says nothing about the rows", () => {
    const resize = (grid: AVGrid<Row>, columnKey: string, width: number) =>
        grid.model.events.onColumnResize.send({ columnKey, width });
    const reorder = (grid: AVGrid<Row>, sourceKey: string, targetKey: string) =>
        grid.model.events.onColumnsReorder.send({ sourceKey, targetKey });

    it.each([false, true])("a resize filters and sorts nothing (multiSort: %s)", (multiSort) => {
        const sort = { key: "score", direction: "desc" } as const;
        const { grid, expectNoWork } = counted({ multiSort, sort: multiSort ? [sort] : sort });
        const shown = grid.getVisibleRows();
        resize(grid, "score", 200);
        resize(grid, "team", 210);
        resize(grid, "score", 220);
        expectNoWork();
        expect(grid.getVisibleRows()).toBe(shown);
        expect(grid.getColumns().slice(1, 3).map((c) => c.width)).toEqual([210, 220]);
    });

    it("nor does the host's echo of it", () => {
        const { grid, expectNoWork } = counted({
            onColumnsChange: (columns) => grid.setColumns([...columns]),
        });
        resize(grid, "score", 200);
        expectNoWork();
    });

    it("nor do another order and a hidden column, while there is no search", () => {
        const { grid, expectNoWork } = counted();
        reorder(grid, "id", "name");
        grid.setColumns(grid.getColumns().map((c) => ({ ...c, hidden: c.key === "score" })));
        // The filtered and the sorted column hidden: both still apply, and neither runs again.
        grid.setColumns(grid.getColumns().map((c) => ({ ...c, hidden: c.key !== "id" })));
        expectNoWork();
    });

    it("a resize and another order do not search again either", () => {
        const formatValue = vi.fn((_c: Column<Row>, r: Row) => `#${r.id}`);
        const { grid } = counted({ searchString: "name 1", filters: undefined, sort: undefined });
        grid.setColumns(grid.getColumns().map((c) => (c.key === "id" ? { ...c, formatValue } : c)));
        const { rows } = grid.model.data;
        expect(rows.length).toBeLessThan(30);
        resize(grid, "id", 99);
        reorder(grid, "id", "name");
        expect(grid.getColumns()[0].key).toBe("id");
        expect(grid.model.data.rows).toBe(rows);
    });

    it("keeps an order held steady by an edit, also in a multi-sort", () => {
        const { grid } = counted({
            multiSort: true,
            sort: [{ key: "score", direction: "asc" }, { key: "name", direction: "asc" }],
            editable: true,
        });
        const before = names(grid);
        const first = grid.getVisibleRows()[0];
        const { rows } = grid.model.models;
        rows.reportEdit(first, () => void (first.score = 99));
        resize(grid, "score", 200);
        expect(grid.model.data.rowsFrozen).toBe(true);
        expect(names(grid)).toEqual(before);

        grid.setSort([{ key: "score", direction: "asc" }]);
        expect(grid.getVisibleRows().at(-1)).toBe(first);
    });

    it("still paints the columns it was given", () => {
        const { grid } = counted();
        const update = vi.spyOn(grid.render.model, "update");
        const columns = grid.getColumns();
        columns[0].render = () => "<b>changed in place</b>";
        // What a host does that changed a column object of its own.
        grid.setColumns(columns);
        expect(update.mock.calls.some(([r]) => r?.all)).toBe(true);
    });
});

describe("a column change that does", () => {
    it("filters again when the filtered column reads differently, also when changed in place", () => {
        const { grid, onVisibleRowsChange } = counted({
            columns: [{ key: "name" }, { key: "team", filterType: "text" }],
            filters: [{ columnKey: "team", value: { op: "contains", text: "RED!" } }] as any,
            sort: undefined,
        });
        expect(names(grid)).toEqual([]);
        const columns = grid.getColumns();
        columns[1].formatValue = (_c, r) => `${r.team}!`;
        grid.setColumns(columns);
        expect(grid.getVisibleRows()).toHaveLength(10);
        expect(onVisibleRowsChange).toHaveBeenCalledTimes(1);
    });

    it("searches again when a column is hidden or shown", () => {
        const { grid } = counted({ filters: undefined, searchString: "red" });
        const hide = (hidden: boolean) =>
            grid.setColumns(grid.getColumns().map((c) => (c.key === "team" ? { ...c, hidden } : c)));
        expect(grid.getVisibleRows()).toHaveLength(10);
        hide(true);
        expect(grid.getVisibleRows()).toHaveLength(0);
        hide(false);
        expect(grid.getVisibleRows()).toHaveLength(10);
    });

    it.each([false, true])("sorts once by a new projection (multiSort: %s)", (multiSort) => {
        const sort = { key: "score", direction: "asc" } as const;
        const { grid, project, onVisibleRowsChange } = counted({
            multiSort,
            sort: multiSort ? [sort] : sort,
        });
        const backwards = vi.fn((row: Row) => -row.score);
        grid.setColumns(
            grid.getColumns().map((c) => (c.key === "score" ? { ...c, sortValue: backwards } : c)),
        );
        expect(project).not.toHaveBeenCalled();
        expect(backwards).toHaveBeenCalledTimes(10);
        expect(onVisibleRowsChange).toHaveBeenCalledTimes(1);
        const scores = grid.getVisibleRows().map((r) => r.score);
        expect(scores).toEqual([...scores].sort((a, b) => b - a));
    });

    it("takes the rows that come with columns that did not change", () => {
        const { grid, onVisibleRowsChange } = counted({ filters: undefined, sort: undefined });
        const next = makeRows(5);
        grid.setOptions({ rows: next, columns: grid.getColumns() });
        expect(grid.getVisibleRows()).toEqual(next);
        expect(onVisibleRowsChange).toHaveBeenCalledTimes(1);
        onVisibleRowsChange.mockClear();
        grid.setColumns(grid.getColumns());
        expect(onVisibleRowsChange).not.toHaveBeenCalled();
    });
});

it("shows what a new grid with these columns shows, after any changes", () => {
    let state = 7;
    const next = (below: number) => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        return (state >> 8) % below;
    };
    const rows = makeRows(60);
    const pick = <T>(items: T[]) => items[next(items.length)];
    const fresh = (): Column<Row>[] => [
        { key: "name" }, { key: "team", filterType: "text" }, { key: "score" }, { key: "id" },
    ];
    const formats = [undefined, (_c: Column<Row>, r: Row) => `${r.team} ${r.id % 4}`, (c: Column<Row>) => String(c.name)];
    const projections = [undefined, (r: Row) => -r.score, (r: Row) => r.name.length];
    const compares = [undefined, (a: Row, b: Row) => (b.id % 5) - (a.id % 5)];

    for (let round = 0; round < 25; round++) {
        const multiSort = next(2) === 0;
        const options: Partial<AVGridOptions<Row>> = {
            rows,
            multiSort,
            searchString: pick([undefined, "", " ", "1", "red 2"]),
            filters: pick<any>([undefined, [{ columnKey: "team", value: { op: "contains", text: "e" } }]]),
            sort: multiSort
                ? [{ key: "score", direction: "desc" }, { key: "name", direction: "asc" }]
                : pick<any>([undefined, { key: "score", direction: "desc" }]),
        };
        const grid = AVGrid.create<Row>(host, { ...options, columns: fresh() } as AVGridOptions<Row>);
        for (let step = 0; step < 20; step++) {
            let columns = grid.getColumns();
            const at = next(columns.length);
            const change = pick<Partial<Column<Row>>>([
                { width: 50 + next(100) }, { hidden: next(2) === 0 }, { name: `n${next(3)}` },
                { formatValue: pick(formats) as any }, { sortValue: pick(projections) },
                { rowCompare: pick(compares) },
            ]);
            if (next(3) === 0) Object.assign(columns[at], change);
            else columns = columns.map((c, i) => (i === at ? { ...c, ...change } : c));
            if (next(4) === 0) columns = [...columns.slice(1), columns[0]];
            grid.setColumns(columns);

            const other = AVGrid.create<Row>(document.createElement("div"), {
                ...options,
                columns: columns.map((c) => ({ ...c })),
            } as AVGridOptions<Row>);
            expect(grid.getVisibleRows()).toEqual(other.getVisibleRows());
            other.destroy();
        }
        grid.destroy();
    }
});
