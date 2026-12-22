// @vitest-environment happy-dom
/**
 * Contract tests for the React wrapper.
 *
 * happy-dom does no layout, so nothing here says whether the grid *renders* — that is what
 * `examples/13-react.html` and the boards are for. These pin the wrapper's lifecycle and its
 * three update lanes: which core call each prop change makes, and which it must not make.
 */

import { StrictMode, useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { AVGrid } from "../AVGrid";
import type { AVGridOptions, CallbackOptionKey } from "../options";
import { CALLBACK_OPTION_KEYS, PAINT_PATH_CALLBACK_KEYS } from "../options";
import type { CellFocus, Column, Filter, SortColumn } from "../types";
import { AVGridFilterBar } from "./AVGridFilterBar";
import { AVGrid as AVGridAlias, AVGridReact } from "./index";

/**
 * Every element measures 0×0 under happy-dom, so the grid would decide it has no viewport.
 * `AVGrid.test.ts` patches `createElement` around construction; here the host element is made
 * by React during a commit, so the patch has to stand for the whole file.
 */
let originalCreateElement: typeof document.createElement;

beforeAll(() => {
    originalCreateElement = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
        const el = originalCreateElement(tag) as HTMLElement;
        Object.defineProperties(el, {
            offsetWidth: { value: 600, configurable: true },
            offsetHeight: { value: 300, configurable: true },
            clientWidth: { value: 600, configurable: true },
            clientHeight: { value: 300, configurable: true },
        });
        return el;
    }) as typeof document.createElement;
});

afterAll(() => {
    document.createElement = originalCreateElement;
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

interface Row {
    id: number;
    name: string;
    score: number;
}

/**
 * Rebuilt per test: the grid writes committed edits straight into the row objects, so a shared
 * fixture would carry one test's edit into the next.
 */
let rows: Row[];

beforeEach(() => {
    rows = [
        { id: 1, name: "Ada", score: 3 },
        { id: 2, name: "Alan", score: 5 },
        { id: 3, name: "Grace", score: 8 },
    ];
});

const columns: Column<Row>[] = [
    { key: "name", name: "Name" },
    { key: "score", name: "Score", dataType: "number" },
];

/** The row pipeline is asynchronous — two frames is what `AVGrid.test.ts` waits, too. */
async function settle(): Promise<void> {
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
}

/** The instances `AVGrid.create` handed out during a test, in order. */
function spyOnCreate(): AVGrid<Row>[] {
    const made: AVGrid<Row>[] = [];
    const real = AVGrid.create.bind(AVGrid);
    vi.spyOn(AVGrid, "create").mockImplementation(((host: any, options: any) => {
        const grid = real(host, options) as AVGrid<Row>;
        made.push(grid);
        return grid;
    }) as typeof AVGrid.create);
    return made;
}

// ===========================================================================================
// Lifecycle
// ===========================================================================================

describe("lifecycle", () => {
    it("mounts one live grid, and destroys the extra instance StrictMode creates", () => {
        const made = spyOnCreate();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const error = vi.spyOn(console, "error").mockImplementation(() => {});

        render(
            <StrictMode>
                <AVGridReact<Row> rows={rows} columns={columns} />
            </StrictMode>,
        );

        // React 19 dev double-invokes mount → cleanup → mount, so two instances exist and
        // exactly one of them is still alive.
        const live = made.filter((g) => !g.getState().destroyed);
        expect(live).toHaveLength(1);
        expect(made.length).toBeGreaterThanOrEqual(1);
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it("destroys the grid on unmount", () => {
        const made = spyOnCreate();
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const grid = made.at(-1)!;
        expect(grid.getState().destroyed).toBe(false);

        view.unmount();
        expect(grid.getState().destroyed).toBe(true);
    });

    it("puts className and style on the host element, not on the grid root", () => {
        const view = render(
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                className="my-grid"
                style={{ height: 300 }}
            />,
        );
        const host = view.container.firstElementChild as HTMLElement;
        expect(host.className).toBe("my-grid");
        expect(host.style.height).toBe("300px");
        expect(host.querySelector(".avg-grid")).not.toBeNull();
        expect(host.querySelector(".avg-grid")!.classList.contains("my-grid")).toBe(false);
    });
});

// ===========================================================================================
// Lane 1 — rows
// ===========================================================================================

describe("the rows lane", () => {
    it("sends a new rows reference through setRows, with no setOptions and no re-create", () => {
        const made = spyOnCreate();
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const grid = made.at(-1)!;

        const setRows = vi.spyOn(grid, "setRows");
        const setOptions = vi.spyOn(grid, "setOptions");
        const next = [...rows, { id: 4, name: "Edsger", score: 1 }];

        view.rerender(<AVGridReact<Row> rows={next} columns={columns} />);

        expect(setRows).toHaveBeenCalledTimes(1);
        expect(setRows).toHaveBeenCalledWith(next);
        expect(setOptions).not.toHaveBeenCalled();
        expect(made).toHaveLength(1);
        expect(grid.getRows()).toEqual(next);
    });

    it("does nothing when the rows reference is unchanged", () => {
        const made = spyOnCreate();
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const grid = made.at(-1)!;
        const setRows = vi.spyOn(grid, "setRows");
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} />);

        expect(setRows).not.toHaveBeenCalled();
        expect(setOptions).not.toHaveBeenCalled();
    });

    it("routes rows through setOptions when columns change in the same commit", () => {
        // Order matters in the core: columns are applied before rows, because row filtering
        // matches against them. Splitting the two calls would apply them the wrong way round.
        const made = spyOnCreate();
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        const nextRows = rows.slice(0, 2);
        const nextColumns: Column<Row>[] = [{ key: "name", name: "Who" }];
        view.rerender(<AVGridReact<Row> rows={nextRows} columns={nextColumns} />);

        expect(setOptions).toHaveBeenCalledTimes(1);
        const payload = setOptions.mock.calls[0]![0];
        expect(payload.rows).toBe(nextRows);
        expect(payload.columns).toBe(nextColumns);
    });
});

// ===========================================================================================
// Lane 3 — the option diff
// ===========================================================================================

describe("the option diff lane", () => {
    it("passes initialScroll from the React prop into create-time options", () => {
        const made = spyOnCreate();
        render(
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                initialScroll={{ top: 240, left: 80 }}
            />,
        );
        expect(made.at(-1)!.model.options.initialScroll).toEqual({ top: 240, left: 80 });
    });

    it("passes a Column.filterValues hook through the columns prop", () => {
        const made = spyOnCreate();
        const filterValues = (row: Row) => [row.name.split(" ")[0]];
        render(
            <AVGridReact<Row>
                rows={rows}
                columns={[{ key: "name", filterValues }]}
            />,
        );
        expect(made.at(-1)!.getColumns()[0]?.filterValues).toBe(filterValues);
    });

    it("sends exactly the changed key, once", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} editable rowHeight={24} />,
        );
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(
            <AVGridReact<Row> rows={rows} columns={columns} editable rowHeight={32} />,
        );

        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ rowHeight: 32 });
        expect(grid.getState().rowHeight).toBe(32);
        expect(made).toHaveLength(1);
    });

    it("carries the phase-10 options — footerRows and pinned columns — with no wrapper change", () => {
        // The claim task 50 makes: every new core option reaches the wrapper through lane 3
        // by construction. Verified by test, not by reading.
        const made = spyOnCreate();
        const pinnedColumns = [
            { key: "id", name: "ID", width: 60, pinned: "left" as const },
            { key: "name", name: "Name", width: 120 },
            { key: "score", name: "Score", width: 80, pinned: "right" as const },
        ];
        const footer = [{ id: 0, name: "Total", score: 60 }];
        const view = render(
            <AVGridReact<Row> rows={rows} columns={pinnedColumns} footerRows={footer} />,
        );
        const grid = made.at(-1)!;
        expect((grid.render.model as any).options.stickyRight).toBe(1);
        expect((grid.render.model as any).options.stickyBottom).toBe(1);

        // A changed footer array goes through one diffed setOptions, like any option.
        const setOptions = vi.spyOn(grid, "setOptions");
        const footer2 = [{ id: 0, name: "Total", score: 61 }];
        view.rerender(
            <AVGridReact<Row> rows={rows} columns={pinnedColumns} footerRows={footer2} />,
        );
        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ footerRows: footer2 });
        expect(made).toHaveLength(1);
    });

    it("carries the phase-12 options — externalFilter and externalSort — with no wrapper change", () => {
        // Same claim as phase 10's: every new core option reaches the wrapper through lane 3
        // by construction. Verified by test, not by reading.
        const made = spyOnCreate();
        const unsorted = [...rows].reverse();
        // One object across renders: an inline literal would be re-sent by Object.is, which is
        // the wrapper's documented contract for object props.
        const sort = { key: "name", direction: "asc" as const };
        const view = render(
            <AVGridReact<Row>
                rows={unsorted}
                columns={columns}
                externalSort
                sort={sort}
            />,
        );
        const grid = made.at(-1)!;
        // The sort is state, but the host owns the order.
        expect(grid.getVisibleRows()).toEqual(unsorted);

        const setOptions = vi.spyOn(grid, "setOptions");
        view.rerender(
            <AVGridReact<Row>
                rows={unsorted}
                columns={columns}
                externalSort
                externalFilter
                sort={sort}
            />,
        );
        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ externalFilter: true });
        expect(made).toHaveLength(1);
    });

    it("carries the phase-17 option — disableColumnReorder — with no wrapper change", async () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} disableColumnReorder />,
        );
        const grid = made.at(-1)!;
        const draggable = () =>
            Array.from(grid.element.querySelectorAll('[data-type="header-cell"]')).map(
                (el) => (el as HTMLElement).draggable,
            );
        expect(draggable().some(Boolean)).toBe(false);

        const setOptions = vi.spyOn(grid, "setOptions");
        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} />);
        // The prop disappeared: lane 3 sends `undefined`, the default (reorder on) is back.
        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ disableColumnReorder: undefined });
        await settle();
        expect(draggable().every(Boolean)).toBe(true);
        expect(made).toHaveLength(1);
    });

    it("carries the phase-18 option — headerHeight — on lane 3 with no wrapper change", async () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} rowHeight={48} headerHeight={24} />,
        );
        const grid = made.at(-1)!;
        await settle();
        const header = () =>
            grid.element.querySelector('[data-type="header-cell"]') as HTMLElement;
        expect(header().style.height).toBe("24px");
        expect(grid.getState().headerHeight).toBe(24);

        const setOptions = vi.spyOn(grid, "setOptions");
        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} rowHeight={48} />);
        // The prop disappeared: lane 3 sends `undefined`, and the header follows rowHeight again.
        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ headerHeight: undefined });
        await settle();
        expect(header().style.height).toBe("48px");
        expect(grid.getState().headerHeight).toBe(48);
        expect(made).toHaveLength(1);
    });

    it("carries treeColumn on lane 3 and onTreeToggle as a presence-sensitive option", async () => {
        const made = spyOnCreate();
        type Node = Row & { depth: number; kids: number };
        const tree = {
            key: "name",
            depth: (r: Node) => r.depth,
            hasChildren: (r: Node) => r.kids > 0,
            expanded: () => true,
        };
        const nodes = rows.map((r, i) => ({ ...r, depth: i % 2, kids: i === 0 ? 1 : 0 })) as Node[];
        const cols = columns as unknown as Column<Node>[];
        const view = render(<AVGridReact<Node> rows={nodes} columns={cols} treeColumn={tree} />);
        const grid = made.at(-1)!;
        const chevron = () =>
            grid.element.querySelector('[data-column-key="name"] [data-part="tree-chevron"]')!;
        expect(chevron().hasAttribute("data-inert")).toBe(true);

        // The same object again: nothing is sent.
        const setOptions = vi.spyOn(grid, "setOptions");
        view.rerender(<AVGridReact<Node> rows={nodes} columns={cols} treeColumn={tree} />);
        expect(setOptions).not.toHaveBeenCalled();

        // A new object, and the gesture arriving: one diffed setOptions carrying both.
        const tree2 = { ...tree };
        const onTreeToggle = () => {};
        view.rerender(
            <AVGridReact<Node> rows={nodes} columns={cols} treeColumn={tree2} onTreeToggle={onTreeToggle} />,
        );
        expect(setOptions).toHaveBeenCalledTimes(1);
        expect(setOptions).toHaveBeenCalledWith({ treeColumn: tree2, onTreeToggle });
        await settle();
        expect(chevron().hasAttribute("data-inert")).toBe(false);
        expect(made).toHaveLength(1);
    });

    it("sends undefined for a prop that disappeared, and the option goes back to its default", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} rowHeight={40} />,
        );
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} />);

        expect(setOptions).toHaveBeenCalledTimes(1);
        const payload = setOptions.mock.calls[0]![0] as Record<string, unknown>;
        expect("rowHeight" in payload).toBe(true);
        expect(payload.rowHeight).toBeUndefined();
        expect(grid.getState().rowHeight).toBe(24);
    });

    it("does not call setOptions when nothing changed", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} editable rowNoun="person" />,
        );
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(
            <AVGridReact<Row> rows={rows} columns={columns} editable rowNoun="person" />,
        );

        expect(setOptions).not.toHaveBeenCalled();
    });
});

// ===========================================================================================
// Lane 2 — the callbacks
// ===========================================================================================

describe("the callback lane", () => {
    it("routes onScrollChange through the callback proxy", () => {
        const made = spyOnCreate();
        const onScrollChange = vi.fn();
        render(<AVGridReact<Row> rows={rows} columns={columns} onScrollChange={onScrollChange} />);
        const grid = made.at(-1)!;
        grid.model.renderModel?.onScroll();
        expect(onScrollChange).toHaveBeenCalledTimes(1);
        expect(onScrollChange).toHaveBeenCalledWith({ scrollTop: 0, scrollLeft: 0 });
    });

    it("never re-sends an inline callback, and fires the latest closure", () => {
        const made = spyOnCreate();
        const first = vi.fn();
        const second = vi.fn();

        const view = render(
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                editable
                onEdit={(e) => first(e.value)}
            />,
        );
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                editable
                onEdit={(e) => second(e.value)}
            />,
        );

        expect(setOptions).not.toHaveBeenCalled();

        grid.setCellValue(0, 0, "Ada Lovelace");
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith("Ada Lovelace");
    });

    it("carries a cancelling `false` back through the proxy", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} editable onEdit={() => true} />,
        );
        const grid = made.at(-1)!;

        view.rerender(
            <AVGridReact<Row> rows={rows} columns={columns} editable onEdit={() => false} />,
        );

        const before = grid.getRows()[0]!.name;
        grid.setCellValue(0, 0, "rejected");
        expect(grid.getRows()[0]!.name).toBe(before);
    });

    it("installs a proxy for every non-paint-path callback, supplied or not", () => {
        const made = spyOnCreate();
        render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const options = (made.at(-1) as unknown as { model: { options: unknown } }).model
            .options as Record<string, unknown>;

        for (const key of CALLBACK_OPTION_KEYS) {
            const paintPath = (PAINT_PATH_CALLBACK_KEYS as readonly string[]).includes(key);
            expect([key, typeof options[key]]).toEqual([
                key,
                paintPath ? "undefined" : "function",
            ]);
        }
    });

    it("proxies a paint-path hook only when the host supplies one", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} rowClass={() => "a"} />,
        );
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");

        view.rerender(
            <AVGridReact<Row> rows={rows} columns={columns} rowClass={() => "b"} />,
        );
        expect(setOptions).not.toHaveBeenCalled();

        const options = (grid as unknown as { model: { options: AVGridOptions<Row> } }).model
            .options;
        expect(options.rowClass?.({ row: rows[0]!, rowIndex: 0, rowKey: "1" })).toBe("b");
    });
});

describe("the options a host reads the grid by", () => {
    it("passes onDataChange, the source of a column change and the end of a resize", () => {
        const made = spyOnCreate();
        const log: string[] = [];
        const view = (tag: string) => (
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                editable
                onDataChange={(e) => log.push(`${tag} ${e.reason} ${e.source} ${e.edits.length}`)}
                onColumnsChange={(_columns, source) => log.push(`${tag} columns ${source}`)}
                onColumnResizeEnd={(key, width) => log.push(`${tag} end ${key} ${width}`)}
            />
        );
        const { rerender } = render(view("first"));
        const grid = made.at(-1)!;
        const setOptions = vi.spyOn(grid, "setOptions");
        rerender(view("second"));
        expect(setOptions).not.toHaveBeenCalled();

        grid.setCellValue(0, 0, "A");
        grid.model.events.onColumnResize.send({ columnKey: "name", width: 90 });
        grid.model.events.onColumnResizeEnd.send({ columnKey: "name" });
        grid.applyColumnState([{ key: "score", hidden: true }]);
        expect(log).toEqual([
            "second edit api 1",
            "second columns user",
            "second end name 90",
            "second columns api",
        ]);
    });

    it("records nothing for a host without onDataChange, and takes one that comes later", () => {
        const made = spyOnCreate();
        const onDataChange = vi.fn();
        const { rerender } = render(<AVGridReact<Row> rows={rows} columns={columns} editable />);
        const grid = made.at(-1)!;
        const recorded = vi.spyOn(grid.model.models.changes, "cellEdited");
        grid.setCellValue(0, 0, "A");
        expect(recorded).not.toHaveBeenCalled();

        rerender(<AVGridReact<Row> rows={rows} columns={columns} editable onDataChange={onDataChange} />);
        grid.setCellValue(0, 0, "B");
        expect(onDataChange).toHaveBeenCalledTimes(1);
    });

    it("sends menuIcons on when they change", () => {
        const made = spyOnCreate();
        const { rerender } = render(<AVGridReact<Row> rows={rows} columns={columns} menuIcons={{ "avg-copy": "a" }} />);
        const grid = made.at(-1)!;
        expect(grid.model.options.menuIcons).toEqual({ "avg-copy": "a" });
        rerender(<AVGridReact<Row> rows={rows} columns={columns} />);
        expect(grid.model.options.menuIcons).toBeUndefined();
    });

    it("gives back the filter of a column that went away in the same commit", () => {
        const made = spyOnCreate();
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const { rerender } = render(
            <AVGridReact<Row> rows={rows} columns={columns} filters={[{ columnKey: "score", value: [3] }]} />,
        );
        const grid = made.at(-1)!;
        rerender(<AVGridReact<Row> rows={rows} columns={columns.slice(0, 1)} filters={grid.getFilters()} />);
        rerender(<AVGridReact<Row> rows={rows} columns={columns.slice(0, 1)} filters={grid.getFilters()} />);
        expect(error).not.toHaveBeenCalled();
        expect(grid.isFiltered("score")).toBe(true);
    });
});

// ===========================================================================================
// The ref
// ===========================================================================================

describe("the instance ref", () => {
    it("is the instance after mount and null after unmount", () => {
        let seen: AVGrid<Row> | null = null;
        const ref = { current: null as AVGrid<Row> | null };

        const view = render(<AVGridReact<Row> ref={ref} rows={rows} columns={columns} />);
        seen = ref.current;
        expect(seen).toBeInstanceOf(AVGrid);
        expect(seen!.getRows()).toEqual(rows);

        view.unmount();
        expect(ref.current).toBeNull();
    });

    it("does not revert an imperative change on the next render", async () => {
        // The wrapper diffs its own previous props, not the grid's live state. That is the
        // "thin adapter, not controlled component" rule, made mechanical.
        const ref = { current: null as AVGrid<Row> | null };
        const view = render(<AVGridReact<Row> ref={ref} rows={rows} columns={columns} />);

        ref.current!.setFilters([{ columnKey: "name", value: ["Ada"] }]);
        await settle();
        expect(ref.current!.getFilters()).toHaveLength(1);
        expect(ref.current!.getVisibleRows()).toHaveLength(1);

        view.rerender(
            <AVGridReact<Row> ref={ref} rows={rows} columns={columns} rowNoun="person" />,
        );
        await settle();

        expect(ref.current!.getFilters()).toHaveLength(1);
        expect(ref.current!.getVisibleRows()).toHaveLength(1);
    });
});

// ===========================================================================================
// The filter bar
// ===========================================================================================

describe("AVGridFilterBar", () => {
    function Host({ show = true, pinned }: { show?: boolean; pinned?: readonly string[] }) {
        const [grid, setGrid] = useState<AVGrid<Row> | null>(null);
        return (
            <>
                <AVGridFilterBar grid={grid} className="bar-host" pinned={pinned} />
                {show ? (
                    <AVGridReact<Row> ref={setGrid} rows={rows} columns={columns} />
                ) : null}
            </>
        );
    }

    it("mounts the bar once, on the render after the grid instance arrives", () => {
        const view = render(<Host />);
        const barHost = view.container.querySelector(".bar-host")!;
        expect(barHost.querySelectorAll(".avg-filter-bar")).toHaveLength(1);
    });

    it("updates pinned chips without remounting the bar", () => {
        const view = render(<Host pinned={["name"]} />);
        const bar = view.container.querySelector(".avg-filter-bar")!;
        expect(bar.querySelector(".avg-filter-chip")?.getAttribute("data-column-key")).toBe("name");
        view.rerender(<Host pinned={["score", "name"]} />);
        expect(view.container.querySelector(".avg-filter-bar")).toBe(bar);
        expect(Array.from(bar.querySelectorAll<HTMLElement>(".avg-filter-chip")).map((c) => c.dataset.columnKey)).toEqual(["score", "name"]);
    });

    it("removes the bar when it unmounts, leaving the grid alone", () => {
        const made = spyOnCreate();
        const view = render(<Host />);
        const grid = made.at(-1)!;
        expect(view.container.querySelector(".avg-filter-bar")).not.toBeNull();

        view.rerender(<div />);
        expect(view.container.querySelector(".avg-filter-bar")).toBeNull();
        expect(grid.getState().destroyed).toBe(true);
    });

    it("survives the grid being destroyed before the bar", () => {
        const view = render(<Host />);
        // `show={false}` unmounts the grid; the bar is still mounted with a stale instance.
        expect(() => act(() => view.rerender(<Host show={false} />))).not.toThrow();
        expect(() => view.unmount()).not.toThrow();
    });
});

// ===========================================================================================
// The state-carrying props, driven as controlled values
// ===========================================================================================

/**
 * `sort`, `filters`, `selected` and `searchString` are ordinary options, so they are ordinary
 * props — and a host may hold them in state and echo the matching callback straight back down.
 * That works only because each setter compares by **value** and returns early on no change; if
 * one of them ever stopped, the echo would become an infinite render loop. These pin it.
 */
describe("state props, echoed back from React state", () => {
    it("sort settles in a single pass", () => {
        const made = spyOnCreate();
        const changes: (SortColumn | undefined)[] = [];
        let renders = 0;

        function Controlled() {
            const [sort, setSort] = useState<SortColumn | undefined>(undefined);
            renders++;
            return (
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    sort={sort}
                    onSortChange={(s) => {
                        // Without multiSort the reported arity is always a single object.
                        changes.push(s as SortColumn | undefined);
                        setSort(s as SortColumn | undefined);
                    }}
                />
            );
        }

        render(<Controlled />);
        const grid = made.at(-1)!;
        const before = renders;

        act(() => grid.setSort({ key: "name", direction: "asc" }));

        expect(changes).toHaveLength(1);
        expect(grid.getSort()).toMatchObject({ key: "name", direction: "asc" });
        expect(renders).toBe(before + 1);
    });

    it("a multiSort array settles in a single pass", () => {
        // The host rebuilds the array every render, so identity always differs — only the
        // element-by-element value guard in setSort makes this terminate.
        const made = spyOnCreate();
        const changes: (readonly SortColumn[])[] = [];
        let renders = 0;

        function Controlled() {
            const [sort, setSort] = useState<readonly SortColumn[]>([]);
            renders++;
            return (
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    multiSort
                    sort={sort.map((s) => ({ ...s }))}
                    onSortChange={(s) => {
                        changes.push(s as readonly SortColumn[]);
                        setSort(s as readonly SortColumn[]);
                    }}
                />
            );
        }

        render(<Controlled />);
        const grid = made.at(-1)!;
        const before = renders;

        act(() =>
            grid.setSort([
                { key: "name", direction: "asc" },
                { key: "score", direction: "desc" },
            ]),
        );

        expect(changes).toHaveLength(1);
        expect(grid.getSort()).toEqual([
            { key: "name", direction: "asc" },
            { key: "score", direction: "desc" },
        ]);
        expect(renders).toBe(before + 1);
    });

    it("filters settle in a single pass", async () => {
        const made = spyOnCreate();
        const changes: Filter[][] = [];
        let renders = 0;

        function Controlled() {
            const [filters, setFilters] = useState<Filter[] | undefined>(undefined);
            renders++;
            return (
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    filters={filters}
                    onFiltersChange={(f) => {
                        changes.push(f);
                        setFilters(f);
                    }}
                />
            );
        }

        render(<Controlled />);
        const grid = made.at(-1)!;
        const before = renders;

        act(() => grid.applyFilter({ columnKey: "name", value: ["Ada"] }));
        await settle();

        expect(changes).toHaveLength(1);
        expect(grid.getFilters()).toHaveLength(1);
        expect(grid.getVisibleRows()).toHaveLength(1);
        expect(renders).toBe(before + 1);
    });

    it("selected settles in a single pass", () => {
        const made = spyOnCreate();
        const changes: string[][] = [];
        let renders = 0;

        function Controlled() {
            const [selected, setSelected] = useState<string[] | undefined>(undefined);
            renders++;
            return (
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    selectColumn
                    selected={selected}
                    onSelectionChange={(keys) => {
                        changes.push(keys);
                        setSelected(keys);
                    }}
                />
            );
        }

        render(<Controlled />);
        const grid = made.at(-1)!;
        const before = renders;

        act(() => grid.toggleSelected("2"));

        expect(changes).toEqual([["2"]]);
        expect(grid.getSelected()).toEqual(["2"]);
        expect(renders).toBe(before + 1);
    });

    it("focus settles in a single pass", () => {
        const made = spyOnCreate();
        const changes: (CellFocus<Row> | undefined)[] = [];
        let renders = 0;

        function Controlled() {
            const [focus, setFocus] = useState<CellFocus<Row> | undefined>(undefined);
            renders++;
            return (
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    focus={focus}
                    onFocusChange={(f) => {
                        // A fresh object every time, exactly as a host storing it would produce
                        // after a serialize/restore — the case identity comparison cannot catch.
                        changes.push(f);
                        setFocus(f ? structuredClone(f) : undefined);
                    }}
                />
            );
        }

        render(<Controlled />);
        const grid = made.at(-1)!;
        const before = renders;

        act(() => grid.focusCell(1, 0));

        expect(changes).toHaveLength(1);
        expect(grid.getFocus()?.rowKey).toBe("2");
        expect(renders).toBe(before + 1);
    });

    it("restores a focus passed on the first render, without reporting it", () => {
        const made = spyOnCreate();
        const onFocusChange = vi.fn();

        render(
            <AVGridReact<Row>
                rows={rows}
                columns={columns}
                focus={{ rowKey: "3", columnKey: "name", isDragging: false }}
                onFocusChange={onFocusChange}
            />,
        );

        expect(made.at(-1)!.getFocus()?.rowKey).toBe("3");
        expect(onFocusChange).not.toHaveBeenCalled();
    });
});

// ===========================================================================================
// The short name
// ===========================================================================================

describe("the AVGrid alias", () => {
    it("is the same component as AVGridReact", () => {
        expect(AVGridAlias).toBe(AVGridReact);
    });

    it("renders a grid under the short name", () => {
        const view = render(<AVGridAlias<Row> rows={rows} columns={columns} />);
        expect(view.container.querySelector(".avg-grid")).not.toBeNull();
    });
});

// ===========================================================================================
// Compile-time
// ===========================================================================================

describe("the callback classification", () => {
    it("covers every key the wrapper proxies", () => {
        // `_EveryFunctionOptionIsClassified` in options.ts is the real gate — adding an
        // unclassified function option fails `npm run typecheck`. This only pins that the list
        // is non-empty and that its members really are options.
        const keys: readonly CallbackOptionKey[] = CALLBACK_OPTION_KEYS;
        expect(keys.length).toBeGreaterThan(15);
        expect(new Set(keys).size).toBe(keys.length);
    });
});

// ===========================================================================================
// Two props at once, and props that come back
// ===========================================================================================

describe("changes that used to unmount the page", () => {
    it("takes another data set: new columns and new rows in one commit", () => {
        const view = render(<AVGridReact<any> rows={rows} columns={columns as Column[]} />);
        view.rerender(
            <AVGridReact<any> rows={[{ city: "Paris" }]} columns={[{ key: "city" }]} />,
        );
        expect(view.container.querySelector(".avg-grid")).not.toBeNull();
    });

    it("stops at the echo of onColumnsChange, also for a column with nothing to measure", () => {
        const made = spyOnCreate();
        let renders = 0;
        function Host() {
            const [cols, setCols] = useState<Column<Row>[]>(columns);
            renders++;
            return <AVGridReact<Row> rows={[]} columns={cols} onColumnsChange={setCols} />;
        }
        render(<Host />);

        act(() => {
            made[0]!.model.events.onColumnResize.send({ columnKey: "score", width: 90 });
        });
        expect(made[0]!.getColumns().map((c) => c.width)).toEqual([undefined, 90]);
        expect(renders).toBeLessThan(5);
    });
});

// ===========================================================================================
// Refused props
// ===========================================================================================

describe("a prop the grid refuses on an update", () => {
    it("is logged and skipped, and the rest of the commit arrives", () => {
        const made = spyOnCreate();
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} rowHeight={24} />);
        const grid = made.at(-1)!;

        view.rerender(
            <AVGridReact<Row>
                rows={rows.slice(1)}
                columns={columns}
                rowHeight={-5}
                sort={{ key: "nmae", direction: "asc" }}
                searchString="a"
            />,
        );

        expect(view.container.querySelector(".avg-grid")).not.toBeNull();
        expect(grid.getState()).toMatchObject({
            destroyed: false,
            sourceRowCount: 2,
            rowHeight: 24,
            searchString: "a",
        });
        expect(grid.getSort()).toBeUndefined();
        const logged = error.mock.calls.map(([text]) => text as string);
        expect(logged).toHaveLength(2);
        expect(logged.join()).toMatch(/`sort`.*Unknown column "nmae".*`rowHeight`.*-5/);
    });

    it("is tried again with the next change, and logged once", () => {
        const made = spyOnCreate();
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const sort: SortColumn = { key: "score", direction: "desc" };
        const nameOnly = columns.slice(0, 1);
        const view = render(<AVGridReact<Row> rows={rows} columns={nameOnly} />);
        const grid = made.at(-1)!;

        // The sort arrives a render before its column does.
        view.rerender(<AVGridReact<Row> rows={rows} columns={nameOnly} sort={sort} />);
        view.rerender(<AVGridReact<Row> rows={[...rows]} columns={nameOnly} sort={sort} />);
        expect(grid.getSort()).toBeUndefined();

        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} sort={sort} />);
        expect(grid.getSort()).toEqual(sort);
        expect(grid.getVisibleRows().map((r) => r.score)).toEqual([8, 5, 3]);
        expect(error).toHaveBeenCalledTimes(1);
    });

    it("rows that are not there for a render: the grid keeps the ones it has", () => {
        const made = spyOnCreate();
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} />);
        const grid = made.at(-1)!;

        view.rerender(<AVGridReact<Row> rows={undefined as any} columns={columns} />);
        expect(grid.getRows()).toBe(rows);
        expect(error).toHaveBeenCalledTimes(1);

        const next = rows.slice(0, 1);
        view.rerender(<AVGridReact<Row> rows={next} columns={columns} />);
        expect(grid.getRows()).toBe(next);
        expect(error).toHaveBeenCalledTimes(1);
    });

    it("goes back to the default when it is removed", () => {
        const made = spyOnCreate();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const view = render(<AVGridReact<Row> rows={rows} columns={columns} rowHeight={30} />);
        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} rowHeight={0} />);
        expect(made.at(-1)!.getState().rowHeight).toBe(30);
        view.rerender(<AVGridReact<Row> rows={rows} columns={columns} />);
        expect(made.at(-1)!.getState().rowHeight).toBe(24);
    });

    it("an error of the host's own is not swallowed", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const onVisibleRowsChange = () => {
            throw new Error("the host's");
        };
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} onVisibleRowsChange={onVisibleRowsChange} />,
        );
        expect(() =>
            view.rerender(
                <AVGridReact<Row>
                    rows={rows}
                    columns={columns}
                    searchString="Ada"
                    onVisibleRowsChange={onVisibleRowsChange}
                />,
            ),
        ).toThrow("the host's");
    });
});

// ===========================================================================================
// Things that happen at once
// ===========================================================================================

describe("overlaps", () => {
    it("every piece of state held by React at once: a data set swap settles", () => {
        const made = spyOnCreate();
        let renders = 0;
        let swap: () => void = () => {};
        const cities = [
            { id: 1, city: "Rome" },
            { id: 2, city: "Oslo" },
        ];

        function Host() {
            renders++;
            const [data, setData] = useState<any[]>(rows);
            const [cols, setCols] = useState<Column<any>[]>(columns);
            const [sort, setSort] = useState<any>({ key: "name", direction: "asc" });
            const [filters, setFilters] = useState<Filter[]>([]);
            const [selected, setSelected] = useState<string[]>(["2"]);
            const [focus, setFocus] = useState<CellFocus<any> | undefined>({
                rowKey: "2",
                columnKey: "name",
                isDragging: false,
            });
            swap = () => {
                setData(cities);
                setCols([{ key: "city" }]);
                setSort({ key: "city", direction: "asc" });
                setFilters([]);
                setSelected(["1"]);
                setFocus({ rowKey: "1", columnKey: "city", isDragging: false });
            };
            return (
                <AVGridReact<any>
                    rows={data}
                    columns={cols}
                    sort={sort}
                    filters={filters}
                    selected={selected}
                    focus={focus}
                    onColumnsChange={setCols}
                    onSortChange={setSort}
                    onFiltersChange={setFilters}
                    onSelectionChange={setSelected}
                    onFocusChange={setFocus}
                />
            );
        }

        render(<Host />);
        const grid = made.at(-1)! as AVGrid<any>;
        act(() => swap());

        expect(grid.getVisibleRows().map((r) => r.city)).toEqual(["Oslo", "Rome"]);
        expect(grid.getSelected()).toEqual(["1"]);
        expect(grid.getSelection()!.rows).toEqual([{ id: 1, city: "Rome" }]);
        expect(grid.getSelection()!.focusRow).toBe(1);
        expect(renders).toBeLessThan(8);
    });

    it("a focus restored before the rows are loaded lands when they are", () => {
        const made = spyOnCreate();
        const focus: CellFocus<Row> = { rowKey: "3", columnKey: "score", isDragging: false };
        // With a key of its own: there is nothing to infer one from yet.
        const props = { columns, focus, getRowKey: (r: Row) => String(r.id) };
        const view = render(<AVGridReact<Row> rows={[]} {...props} />);
        view.rerender(<AVGridReact<Row> rows={rows} {...props} />);
        expect(made.at(-1)!.getSelection()!.rows).toEqual([rows[2]]);
    });

    it("new rows while an editor is open: it stays, and the value goes into its row", async () => {
        const made = spyOnCreate();
        const onEdit = vi.fn();
        const props = { columns, editable: true, onEdit };
        const view = render(<AVGridReact<Row> rows={rows} {...props} />);
        const grid = made.at(-1)!;
        grid.focusCell(1, 0);
        act(() => grid.startEdit(1, 0));
        await settle();

        const next = [{ id: 9, name: "New", score: 0 }, ...rows.map((r) => ({ ...r }))];
        view.rerender(<AVGridReact<Row> rows={next} {...props} />);
        expect(grid.isEditing()).toBe(true);
        const input = view.container.querySelector("input")!;
        input.value = "Alan T.";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        act(() => grid.commitEdit());

        expect(onEdit).toHaveBeenCalledTimes(1);
        expect(next.map((r) => r.name)).toEqual(["New", "Ada", "Alan T.", "Grace"]);
    });

    it("columns and growToHeight taken away again go back to what the grid does by itself", () => {
        const made = spyOnCreate();
        const view = render(
            <AVGridReact<Row> rows={rows} columns={columns} growToHeight="200px" name="one" />,
        );
        const grid = made.at(-1)!;
        view.rerender(<AVGridReact<Row> rows={rows} />);
        expect(grid.getColumns().map((c) => c.key)).toEqual(["id", "name", "score"]);
        expect(grid.element.style.maxHeight).toBe("unset");
        expect(grid.element.hasAttribute("data-name")).toBe(false);
    });
});
