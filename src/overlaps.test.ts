// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "./AVGrid";
import type { AVGridOptions } from "./options";
import type { Column } from "./types";

/**
 * Two things at once.
 *
 * Every other test file takes one subject and one step at a time, and the bugs that wrote wrong
 * data into a host's rows were all between two steps: the rows change while an editor is open, a
 * callback throws while the edit is closing, the clipboard answers after the selection has moved.
 *
 * The scenarios are a grid of their own — *what is open* × *what happens meanwhile* — and each
 * one ends by asking which row and which column hold what. A fixed bug adds its line here.
 */
function withLayout<T>(fn: () => T): T {
    const originalCreate = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
        const el = originalCreate(tag) as HTMLElement;
        Object.defineProperties(el, {
            offsetWidth: { value: 600, configurable: true },
            offsetHeight: { value: 300, configurable: true },
            clientWidth: { value: 600, configurable: true },
            clientHeight: { value: 300, configurable: true },
        });
        return el;
    }) as typeof document.createElement;

    try {
        return fn();
    } finally {
        document.createElement = originalCreate;
    }
}

interface Row {
    id: number;
    name: string;
    score: number;
}

const NAME = 0;
const SCORE = 1;

function rows(count = 4): Row[] {
    return Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        name: `Row ${i + 1}`,
        score: (i + 1) * 10,
    }));
}

const grids: AVGrid<any>[] = [];

function grid(extra: Partial<AVGridOptions<Row>> = {}): AVGrid<Row> {
    const host = document.createElement("div");
    document.body.append(host);
    const g = withLayout(() =>
        AVGrid.create<Row>(host, {
            rows: rows(),
            columns: [
                { key: "name", name: "Name", width: 120 },
                { key: "score", name: "Score", width: 80, dataType: "number" },
            ],
            editable: true,
            ...extra,
        }),
    );
    grids.push(g);
    return g;
}

/** Type a character over a cell and leave the editor open, the way a keystroke does. */
function typeInto(g: AVGrid<Row>, row: number, col: number, text: string): void {
    g.focusCell(row, col);
    g.model.models.editing.openEdit(row, col, text);
    // Built by the paint normally; asked for here so that a custom editor exists to be destroyed.
    g.model.models.editing.editorElement();
}

const names = (g: AVGrid<Row>) => g.getRows().map((r) => r.name);
const shown = (g: AVGrid<Row>) => g.getVisibleRows().map((r) => r.score);

afterEach(() => {
    while (grids.length) grids.pop()?.destroy();
    document.body.textContent = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

// ===========================================================================================
// While an editor is open
// ===========================================================================================

describe("an open editor × host code that throws once", () => {
    const boom = () => {
        throw new Error("host");
    };

    /** Each option set throws while the first edit closes, and never again. */
    const cases: Array<{
        what: string;
        written: string;
        options: (throwOnce: () => void) => Partial<AVGridOptions<Row>>;
    }> = [
        {
            what: "onEdit",
            written: "Row 1",
            options: (throwOnce) => ({ onEdit: () => throwOnce() }),
        },
        {
            what: "validate",
            written: "Row 1",
            options: (throwOnce) => ({
                columns: [
                    {
                        key: "name",
                        width: 120,
                        validate: (_c, _r, value) => {
                            throwOnce();
                            return value;
                        },
                    },
                    { key: "score", width: 80 },
                ],
            }),
        },
        {
            what: "onInvalidEdit",
            written: "Row 1",
            options: (throwOnce) => {
                let rejected = false;
                return {
                    onInvalidEdit: () => throwOnce(),
                    columns: [
                        {
                            key: "name",
                            width: 120,
                            validate: (_c, _r, value) => {
                                if (rejected) return value;
                                rejected = true;
                                return undefined;
                            },
                        },
                        { key: "score", width: 80 },
                    ],
                };
            },
        },
        {
            // Nothing was wrong with the value, so the value is not what is lost.
            what: "a custom editor's destroy",
            written: "a",
            options: (throwOnce) => ({
                columns: [
                    {
                        key: "name",
                        width: 120,
                        editor: () => ({
                            element: document.createElement("input"),
                            destroy: () => throwOnce(),
                        }),
                    },
                    { key: "score", width: 80 },
                ],
            }),
        },
    ];

    it.each(cases)("$what: the edit closes, and the next one commits", ({ options, written }) => {
        let thrown = false;
        const g = grid(
            options(() => {
                if (thrown) return;
                thrown = true;
                boom();
            }),
        );

        typeInto(g, 0, NAME, "a");
        expect(() => g.commitEdit()).toThrow("host");
        expect(g.model.models.editing.isEditing).toBe(false);
        expect(g.element.querySelector(".avg-cell-editor")).toBeNull();
        expect(names(g)).toEqual([written, "Row 2", "Row 3", "Row 4"]);

        typeInto(g, 1, NAME, "b");
        g.commitEdit();
        expect(names(g)).toEqual([written, "b", "Row 3", "Row 4"]);

        // And the other way out: a stuck edit ignored Escape as well.
        typeInto(g, 2, NAME, "c");
        g.cancelEdit();
        expect(g.model.models.editing.isEditing).toBe(false);
        expect(names(g)[2]).toBe("Row 3");
    });
});

describe("an order held steady by an edit × a new sort direction", () => {
    it("turns the rows around with the arrow", () => {
        const g = grid({ sort: { key: "score", direction: "asc" } });

        typeInto(g, 0, SCORE, "50");
        g.commitEdit();
        // The edited row stays where it is, although 50 sorts last.
        expect(shown(g)).toEqual([50, 20, 30, 40]);

        g.setSort({ key: "score", direction: "desc" });
        expect(shown(g)).toEqual([50, 40, 30, 20]);
    });
});

/** The grids a change is tried in: the bug depended on whether something ordered the rows. */
const ARRANGED: Array<[string, Partial<AVGridOptions<Row>>]> = [
    ["a plain grid", {}],
    ["a sorted grid", { sort: { key: "score", direction: "desc" } }],
    ["a filtered grid", { filters: [{ columnKey: "keep", value: [true] }] }],
    ["a searched grid", { searchString: "row" }],
];

/** Rows with one more column, so that a filter has something to filter by. */
const keepRows = (count = 4) => rows(count).map((r) => ({ ...r, keep: true }));
type KeepRow = ReturnType<typeof keepRows>[number];

const keepColumns = (): Column<Row>[] => [
    { key: "name", width: 120 },
    { key: "score", width: 80, dataType: "number" },
    { key: "keep", width: 60, dataType: "boolean" },
];

const indexOfId = (g: AVGrid<any>, id: number) =>
    g.getVisibleRows().findIndex((r: any) => r.id === id);

/** `id:name` of every row the host has, in the host's order. */
const written = (g: AVGrid<any>) =>
    g
        .getRows()
        .filter((r: any) => !/^Row \d+$/.test(r.name))
        .map((r: any) => `${r.id}:${r.name}`);

describe("an open editor × the rows and columns change", () => {
    interface Meanwhile {
        what: string;
        change: (g: AVGrid<any>) => void;
        /**
         * Is the editor closed by it? `hidden` — its cell is not displayed now, so the value is
         * committed. `focus` — the call also moves the focus, which may commit it.
         */
        closes?: "hidden" | "focus";
    }

    const changes: Meanwhile[] = [
        {
            what: "a new row on top, every row rebuilt",
            change: (g) =>
                g.setRows([{ id: 9, name: "Row 9", score: 5, keep: true }, ...keepRows()]),
        },
        {
            what: "a row above it gone",
            change: (g) => g.setRows(g.getRows().filter((r: Row) => r.id !== 1)),
        },
        {
            what: "the rows in another order",
            change: (g) => g.setRows([...g.getRows()].reverse()),
        },
        {
            what: "the host's own array changed in place",
            change: (g) => {
                const own = g.getRows() as KeepRow[];
                own.unshift({ id: 9, name: "Row 9", score: 5, keep: true });
                g.setRows(own);
            },
        },
        {
            what: "rows added through the grid",
            change: (g) => g.addRows([{ id: 9, name: "Row 9", score: 5, keep: true }], 0),
            closes: "focus",
        },
        {
            what: "another row deleted through the grid",
            change: (g) => g.deleteRows(["1"]),
            closes: "focus",
        },
        {
            what: "a new sort",
            change: (g) => g.setSort({ key: "score", direction: "asc" }),
        },
        {
            what: "the columns in another order",
            change: (g) => g.setColumns([...g.getColumns()].reverse()),
        },
        {
            what: "a column inserted before it",
            change: (g) => g.addColumns([{ key: "note", width: 60 }], 0),
        },
        {
            what: "a filter that hides its row",
            change: (g) => g.setFilters([{ columnKey: "score", value: [10] }]),
            closes: "hidden",
        },
        {
            what: "its column hidden",
            change: (g) =>
                g.setColumns(
                    g.getColumns().map((c) => (c.key === "name" ? { ...c, hidden: true } : c)),
                ),
            closes: "hidden",
        },
    ];

    describe.each(ARRANGED)("%s", (_grid, arranged) => {
        it.each(changes)("$what: the value goes where the edit began", ({ change, closes }) => {
            const onEdit = vi.fn();
            const onInvalidEdit = vi.fn();
            const g = grid({
                rows: keepRows(),
                columns: keepColumns(),
                onEdit,
                onInvalidEdit,
                ...arranged,
            });
            typeInto(g, indexOfId(g, 3), NAME, "typed");

            change(g);
            if (closes !== "focus") expect(g.isEditing()).toBe(!closes);
            g.commitEdit();

            expect(written(g)).toEqual(["3:typed"]);
            expect(onEdit).toHaveBeenCalledTimes(1);
            expect(onEdit.mock.calls[0][0]).toMatchObject({ rowKey: "3", columnKey: "name" });
            expect(onInvalidEdit).not.toHaveBeenCalled();
        });

        it.each<[string, (g: AVGrid<any>) => void, string]>([
            [
                "setRows() without its row",
                (g) => g.setRows(g.getRows().filter((r: Row) => r.id !== 3)),
                "rowRemoved",
            ],
            ["its row deleted through the grid", (g) => g.deleteRows(["3"]), "rowRemoved"],
            [
                "another data set",
                (g) => g.setRows([{ id: 70, name: "Row 70", score: 1, keep: true }]),
                "rowRemoved",
            ],
            [
                "setColumns() without its column",
                (g) => g.setColumns(g.getColumns().filter((c) => c.key !== "name")),
                "columnRemoved",
            ],
            ["its column deleted through the grid", (g) => g.deleteColumns(["name"]), "columnRemoved"],
        ])("%s: nothing is written, and the text is reported", (_what, change, reason) => {
            const onEdit = vi.fn();
            const onInvalidEdit = vi.fn();
            const g = grid({
                rows: keepRows(),
                columns: keepColumns(),
                onEdit,
                onInvalidEdit,
                ...arranged,
            });
            typeInto(g, indexOfId(g, 3), NAME, "typed");

            change(g);

            expect(g.isEditing()).toBe(false);
            expect(g.element.querySelector(".avg-cell-editor")).toBeNull();
            expect(onEdit).not.toHaveBeenCalled();
            expect(written(g)).toEqual([]);
            expect(onInvalidEdit).toHaveBeenCalledTimes(1);
            const event = onInvalidEdit.mock.calls[0][0];
            expect(event).toMatchObject({ value: "typed", reason });
            expect(event.row.id).toBe(3);
            expect(event.column.key).toBe("name");
            expect(reason === "rowRemoved" ? event.rowIndex : event.colIndex).toBe(-1);
        });
    });

    it("an editor nobody typed in has nothing to report", () => {
        const onInvalidEdit = vi.fn();
        const g = grid({ onInvalidEdit });
        g.startEdit(2, NAME);
        g.setRows(rows(2));

        expect(g.isEditing()).toBe(false);
        expect(onInvalidEdit).not.toHaveBeenCalled();
    });

    it("a column that becomes read-only does not take the value", () => {
        const onEdit = vi.fn();
        const g = grid({ onEdit });
        typeInto(g, 2, NAME, "typed");
        g.setColumns(g.getColumns().map((c) => ({ ...c, readonly: true })));

        expect(g.isEditing()).toBe(false);
        expect(onEdit).not.toHaveBeenCalled();
    });

    it("rows without an id that were all rebuilt: the row cannot be known, so nothing is written", () => {
        const onInvalidEdit = vi.fn();
        const plain = () => ["a", "b", "c"].map((name) => ({ name }));
        const g = grid({
            rows: plain() as any,
            columns: [{ key: "name", width: 100 }],
            onInvalidEdit,
        });
        typeInto(g, 1, 0, "typed");
        g.setRows(plain() as any);

        expect(names(g)).toEqual(["a", "b", "c"]);
        expect(onInvalidEdit.mock.calls[0][0]).toMatchObject({
            value: "typed",
            reason: "rowRemoved",
        });
    });

    it("another edit opened: committing the one before it may move the cell asked for", () => {
        let answered = false;
        const g = grid({
            onEdit: () => {
                if (answered) return;
                answered = true;
                g.setRows([{ id: 9, name: "Row 9", score: 5 }, ...g.getRows()]);
            },
        });
        typeInto(g, 0, NAME, "typed");
        g.model.models.editing.openEdit(2, SCORE, "7");
        g.commitEdit();

        expect(written(g)).toEqual(["1:typed"]);
        expect(g.getRows().map((r) => r.score)).toEqual([5, 10, 20, 7, 40]);
    });

    it("the editor moves with its row, and the user can go on typing", async () => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        const g = grid();
        g.focusCell(1, NAME);
        g.startEdit(1, NAME);
        await frame();
        await frame();
        const input = g.element.querySelector<HTMLInputElement>("input.avg-cell-editor")!;
        input.value = "typed";
        input.dispatchEvent(new Event("input"));
        input.setSelectionRange(2, 3);
        const blurred = vi.fn();
        input.addEventListener("blur", blurred);

        for (const change of [
            // Down one row: the old cell is painted before the new one.
            () => g.setRows([{ id: 9, name: "Row 9", score: 5 }, ...rows()]),
            // Up two: the new cell is painted first.
            () => g.setRows(rows().slice(1)),
            () => g.setColumns([...g.getColumns()].reverse()),
        ]) {
            change();
            await frame();
            await frame();
            const cell = input.closest<HTMLElement>("[data-row]");
            expect(cell?.dataset).toMatchObject({
                row: String(g.getVisibleRows().findIndex((r) => r.id === 2)),
                columnKey: "name",
            });
            expect(document.activeElement).toBe(input);
            expect([input.selectionStart, input.selectionEnd]).toEqual([2, 3]);
        }
        expect(blurred).not.toHaveBeenCalled();
        expect(g.element.querySelectorAll(".avg-cell-editor")).toHaveLength(1);

        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        expect(written(g)).toEqual(["2:typed"]);
    });

    it("the grid destroyed: nothing is written or reported", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const told = vi.fn();
        const g = grid({ onEdit: told, onInvalidEdit: told });
        typeInto(g, 2, NAME, "typed");
        g.destroy();
        g.commitEdit();

        expect(written(g)).toEqual([]);
        expect(told).not.toHaveBeenCalled();
    });

    it("the grid destroyed by onEdit: the accepted value is still the row's", () => {
        const g = grid({ onEdit: () => g.destroy() });
        typeInto(g, 2, NAME, "typed");
        g.commitEdit();
        expect(written(g)).toEqual(["3:typed"]);
    });
});

describe("an editor on its way to a new cell × the rows change again before the paint", () => {
    it("is not taken to the row that has the cell by then", async () => {
        const onEdit = vi.fn();
        const base = rows(300);
        const g = grid({ rows: base, onEdit });
        const above = (count: number, id: number): Row[] =>
            rows(count).map((r) => ({ ...r, id: r.id + id, name: `New ${r.id}` }));
        typeInto(g, 3, NAME, "typed");
        g.render.container.scrollTop = 48;
        g.render.container.dispatchEvent(new Event("scroll"));

        // Ten rows further down the row has no cell yet, and is drawn into a new one.
        g.setRows([...above(10, 1000), ...base]);
        g.render.model.updateRenderInfo();
        g.setRows([...above(500, 2000), ...base]);
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);

        expect(document.querySelector(".avg-cell-editor")).toBeNull();
        expect(onEdit).toHaveBeenCalledTimes(1);
        expect(onEdit.mock.calls[0][0]).toMatchObject({ rowKey: "4", value: "typed" });
    });
});

describe("a custom editor that answers late × the next edit", () => {
    it("changes nothing", () => {
        const contexts: any[] = [];
        const g = grid({
            columns: [
                {
                    key: "name",
                    width: 120,
                    editor: (ctx) => {
                        contexts.push(ctx);
                        return document.createElement("input");
                    },
                },
                { key: "score", width: 80 },
            ],
        });
        typeInto(g, 0, NAME, "a");
        g.commitEdit();
        typeInto(g, 1, NAME, "b");

        contexts[0].setValue("late");
        contexts[0].commit();
        contexts[0].cancel();
        contexts[0].commitAndPass(new KeyboardEvent("keydown", { key: "Tab" }));
        expect(g.getEdit()).toMatchObject({ rowKey: "2", value: "b" });

        contexts[1].setValue("b2");
        contexts[1].commit();
        expect(names(g)).toEqual(["a", "b2", "Row 3", "Row 4"]);
    });
});

describe("an order held steady by an edit × new rows", () => {
    const sorted = { sort: { key: "score", direction: "asc" } } as const;
    const at = (id: number, score: number): Row => ({ id, name: `Row ${id}`, score });

    it("an edit that changed nothing holds nothing", () => {
        const g = grid(sorted);
        g.startEdit(0, NAME);
        g.cancelEdit();
        g.setRows([at(8, 3), at(9, 1)]);
        expect(shown(g)).toEqual([1, 3]);
    });

    it("rows that arrived while the editor was open are sorted once it is cancelled", () => {
        const g = grid(sorted);
        g.startEdit(1, NAME);
        g.setRows([...g.getRows(), at(5, 15)]);
        // Held while it is open: the new row does not push the edited one away.
        expect(shown(g)).toEqual([10, 20, 30, 40, 15]);

        g.cancelEdit();
        expect(shown(g)).toEqual([10, 15, 20, 30, 40]);
    });

    it("after a commit: known rows keep their place, gone ones go, new ones come last", () => {
        const visible = vi.fn();
        const g = grid({ ...sorted, onVisibleRowsChange: visible });
        g.setCellValue(0, SCORE, 50);

        g.setRows([at(6, 7), at(1, 50), at(3, 31), at(4, 40), at(5, 6)]);
        // Row 1 stays first although 50 sorts last. The new ones are sorted among themselves.
        expect(shown(g)).toEqual([50, 31, 40, 6, 7]);
        expect(visible).toHaveBeenLastCalledWith(g.getVisibleRows());
    });

    it("another data set is sorted like any other", () => {
        const g = grid(sorted);
        g.setCellValue(0, SCORE, 50);
        g.setRows([at(8, 3), at(9, 1), at(10, 2)]);
        expect(shown(g)).toEqual([1, 2, 3]);
    });

    it("under a filter new rows are filtered, and appear where the host has them", () => {
        const g = grid({
            rows: keepRows(),
            columns: keepColumns(),
            filters: [{ columnKey: "keep", value: [true] }],
        });
        g.setCellValue(1, 2, false);
        const next = (g.getRows() as KeepRow[]).map((r) => ({ ...r }));
        next.splice(1, 0, { ...at(5, 1), keep: true }, { ...at(6, 1), keep: false });
        g.setRows(next);

        expect(g.getVisibleRows().map((r) => r.id)).toEqual([1, 5, 2, 3, 4]);
    });

    it("a host that answers with a rebuilt row and has no ids: the row stays", () => {
        interface Plain {
            name: string;
            score: number;
        }
        let state: Plain[] = [
            { name: "a", score: 3 },
            { name: "b", score: 1 },
            { name: "c", score: 2 },
        ];
        const g = grid({ rows: state as any, ...sorted });
        g.setCellValue(0, SCORE, 9);
        // Later, as a host with its own state does.
        state = state.map((r) => (r.name === "b" ? { ...r, score: 9 } : r));
        g.setRows(state as any);

        expect(g.getVisibleRows().map((r) => r.name)).toEqual(["b", "c", "a"]);
        expect(shown(g)).toEqual([9, 2, 3]);
    });

    it("rebuilt rows that repeat an id show their new data in their old place", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const make = (suffix: string) => [
            { id: 7, name: `a${suffix}`, score: 3 },
            { id: 7, name: `b${suffix}`, score: 1 },
            { id: 8, name: `c${suffix}`, score: 2 },
        ];
        const g = grid({ rows: make(""), ...sorted });
        g.setCellValue(0, SCORE, 9);
        g.setRows(make("2"));

        expect(g.getVisibleRows().map((r) => r.name)).toEqual(["b2", "c2", "a2"]);
    });

    it("keys that are names of object members are keys like any other", () => {
        const data = () => [
            { id: "b", name: "b", score: 1 },
            { id: "a", name: "a", score: 2 },
        ];
        const g = grid({ rows: data() as any, ...sorted });
        g.setCellValue(0, SCORE, 5);
        g.setRows([...data(), { id: "constructor", name: "new", score: 3 }] as any);
        expect(g.getVisibleRows().map((r) => r.name)).toEqual(["b", "a", "new"]);
    });
});

// ===========================================================================================
// While a batch of cells is being written
// ===========================================================================================

describe("a write over several cells × a host that answers inside onEdit", () => {
    interface Plain {
        id?: number;
        name?: any;
        status?: any;
    }
    const data = (ids: boolean): Plain[] =>
        [1, 2, 3, 4, 5].map((n) => ({
            ...(ids ? { id: n } : {}),
            name: `Row ${n}`,
            status: "open",
        }));

    /** How a host may answer an edit. All of them end with the grid holding the new values. */
    const hosts: Array<[string, (g: AVGrid<any>, e: any) => boolean | void]> = [
        ["lets the grid write", () => {}],
        [
            "writes into the row itself",
            (_g, e) => {
                e.row[e.columnKey] = e.value;
                return false;
            },
        ],
        [
            "replaces the edited row",
            (g, e) => {
                g.setRows(
                    g
                        .getRows()
                        .map((r: any) => (r === e.row ? { ...r, [e.columnKey]: e.value } : r)),
                );
                return false;
            },
        ],
        [
            "replaces the edited row and does not say so",
            (g, e) => {
                g.setRows(
                    g
                        .getRows()
                        .map((r: any) => (r === e.row ? { ...r, [e.columnKey]: e.value } : r)),
                );
            },
        ],
    ];
    const rebuildsAll: (typeof hosts)[number] = [
        "rebuilds every row",
        (g, e) => {
            g.setRows(
                g
                    .getRows()
                    .map((r: any) => (r === e.row ? { ...r, [e.columnKey]: e.value } : { ...r })),
            );
            return false;
        },
    ];

    const arranged: Array<[string, Partial<AVGridOptions<any>>]> = [
        ["plain", {}],
        ["filtered by the written column", { filters: [{ columnKey: "status", value: ["open"] }] }],
        ["sorted by the written column", { sort: { key: "status", direction: "asc" } }],
    ];

    const cases = arranged.flatMap(([how, options]) => [
        ...hosts.map(([host, onEdit]) => ({ how, options, host, onEdit, ids: true })),
        ...hosts.map(([host, onEdit]) => ({ how, options, host, onEdit, ids: false })),
        { how, options, host: rebuildsAll[0], onEdit: rebuildsAll[1], ids: true },
    ]);

    function open(c: (typeof cases)[number]): AVGrid<any> {
        const g: AVGrid<any> = grid({
            rows: data(c.ids) as any,
            columns: [
                { key: "status", width: 80 },
                { key: "name", width: 120 },
            ],
            onEdit: (e: any) => c.onEdit(g, e),
            ...c.options,
        } as any);
        return g;
    }
    const cells = (g: AVGrid<any>) => g.getRows().map((r: any) => [r.status, r.name]);

    it.each(cases)("Delete — $how, ids: $ids, the host $host", (c) => {
        const g = open(c);
        g.selectRange(0, 0, 1, 1);
        g.model.models.editing.deleteRange();
        expect(cells(g)).toEqual([
            [undefined, undefined],
            [undefined, undefined],
            ["open", "Row 3"],
            ["open", "Row 4"],
            ["open", "Row 5"],
        ]);
    });

    it.each(cases)("paste — $how, ids: $ids, the host $host", (c) => {
        const g = open(c);
        g.focusCell(1, 0);
        g.pasteText("x\t1\na\t2\n");
        expect(cells(g)).toEqual([
            ["open", "Row 1"],
            ["x", "1"],
            ["a", "2"],
            ["open", "Row 4"],
            ["open", "Row 5"],
        ]);
    });

    it("an id pasted over: the rest of the row still follows it", () => {
        const g: AVGrid<any> = grid({
            columns: [{ key: "id" }, { key: "name" }] as any,
            onEdit: (e) => {
                g.setRows(
                    g
                        .getRows()
                        .map((r: any) => (r === e.row ? { ...r, [e.columnKey]: e.value } : r)),
                );
                return false;
            },
        });
        g.focusCell(1, 0);
        g.pasteText("20\tnew\n");
        expect(g.getRows()[1]).toMatchObject({ id: 20, name: "new" });
    });

    it("Space flips the selected booleans, each one once", () => {
        const g: AVGrid<any> = grid({
            rows: keepRows(),
            columns: keepColumns(),
            filters: [{ columnKey: "keep", value: [true] }],
            onEdit: (e: any) => {
                g.setRows(
                    g.getRows().map((r: any) => (r === e.row ? { ...r, keep: e.value } : r)),
                );
                return false;
            },
        });
        g.selectRange(0, 2, 1, 2);
        g.model.models.editing.toggleBooleans(false);
        expect(g.getRows().map((r: any) => r.keep)).toEqual([false, false, true, true]);
    });

    it("a row the host removes in there is skipped, not replaced by its neighbour", () => {
        const g = grid({
            onEdit: (e) => {
                if (e.rowKey === "1") g.setRows(g.getRows().filter((r) => r.id !== 2));
            },
        });
        g.focusCell(0, NAME);
        g.pasteText("a\nb\nc\n");
        expect(written(g)).toEqual(["1:a", "3:c"]);
    });

    it("the host's own version of the value stands", () => {
        const g: AVGrid<any> = grid({
            onEdit: (e) => {
                g.setRows(
                    g
                        .getRows()
                        .map((r: any) => (r === e.row ? { ...r, name: e.value.trim() } : r)),
                );
            },
        });
        g.setCellValue(1, NAME, " b ");
        expect(names(g)[1]).toBe("b");
    });

    it("a grid destroyed in there gets no further values", () => {
        const onEdit = vi.fn(() => g.destroy());
        const g: AVGrid<Row> = grid({ onEdit });
        g.selectRange(0, NAME, 3, NAME);
        g.pasteText("x");
        expect(onEdit).toHaveBeenCalledTimes(1);
    });
});

describe("a write over several cells × a callback that throws", () => {
    it.each<[string, (g: AVGrid<Row>) => void]>([
        ["a paste", (g) => g.pasteText("x")],
        ["Delete", (g) => g.model.models.editing.deleteRange()],
    ])("%s: what was written before it is painted", (_what, write) => {
        const g = grid({
            onEdit: (e) => {
                if (e.rowKey === "3") throw new Error("host");
            },
        });
        g.selectRange(0, NAME, 3, NAME);
        const update = vi.spyOn(g.render.model, "update");

        expect(() => write(g)).toThrow("host");
        expect(names(g).slice(2)).toEqual(["Row 3", "Row 4"]);
        expect(names(g)[1]).not.toBe("Row 2");
        expect(update).toHaveBeenCalledWith({ all: true });
    });

    it("the order is not held for a write that never happened", () => {
        const g = grid({
            sort: { key: "score", direction: "asc" },
            columns: [
                {
                    key: "name",
                    width: 100,
                    validate: () => {
                        throw new Error("host");
                    },
                },
                { key: "score", width: 80 },
            ],
        });
        g.selectRange(0, NAME, 1, NAME);
        expect(() => g.pasteText("x")).toThrow("host");
        g.setRows([
            { id: 1, name: "a", score: 9 },
            { id: 2, name: "b", score: 1 },
        ]);
        expect(shown(g)).toEqual([1, 9]);
    });
});

describe("a write the host makes itself × the untouched blank row", () => {
    const down = () => new KeyboardEvent("keydown", { code: "ArrowDown", key: "ArrowDown" });

    it.each<[string, (g: AVGrid<any>, e: any) => void]>([
        [
            "at once",
            (_g, e) => {
                e.row[e.columnKey] = e.value;
            },
        ],
        [
            "when its state comes back",
            (g, e) => {
                queueMicrotask(() =>
                    g.setRows(
                        g
                            .getRows()
                            .map((r: any) =>
                                r.id === e.row.id ? { ...r, [e.columnKey]: e.value } : r,
                            ),
                    ),
                );
            },
        ],
    ])("%s: a row with a value in it is not taken back", async (_when, answer) => {
        const g: AVGrid<any> = grid({
            canAddRows: true,
            onEdit: (e) => {
                answer(g, e);
                return false;
            },
        });
        g.focusCell(3, NAME);
        g.element.dispatchEvent(down());
        expect(g.getRows()).toHaveLength(5);

        g.setCellValue(4, NAME, "typed");
        await Promise.resolve();
        g.focusCell(0, NAME);
        expect(names(g)[4]).toBe("typed");
    });

    it("a value the host refused does not keep the row", () => {
        const g = grid({ canAddRows: true, onEdit: () => false });
        g.focusCell(3, NAME);
        g.element.dispatchEvent(down());
        g.setCellValue(4, NAME, "typed");
        g.focusCell(0, NAME);
        expect(g.getRows()).toHaveLength(4);
    });
});

// ===========================================================================================
// While a cut is waiting for the clipboard
// ===========================================================================================

describe("a menu cut × a clipboard that does not take the text", () => {
    /** Nothing here may reach the system clipboard, so both ways out are stubs. */
    function clipboard(writeText: unknown, execCommand: () => boolean) {
        vi.stubGlobal("navigator", { ...navigator, clipboard: writeText && { writeText } });
        const exec = vi.fn(execCommand);
        Object.assign(document, { execCommand: exec });
        return exec;
    }

    it.each([
        ["the API is missing", undefined],
        ["the API refuses", () => Promise.reject(new Error("denied"))],
    ])("%s, and so does the fallback: the cells keep their values", async (_what, writeText) => {
        const exec = clipboard(writeText, () => false);
        const g = grid();
        g.selectRange(0, NAME, 1, NAME);

        expect(await g.model.models.copyPaste.cut()).toBe(false);
        expect(exec).toHaveBeenCalledWith("copy");
        expect(names(g)).toEqual(["Row 1", "Row 2", "Row 3", "Row 4"]);
    });

    it("the API is missing and the fallback works: the text is copied, then the cells cleared", async () => {
        let copied: string | undefined;
        clipboard(undefined, () => {
            copied = document.querySelector("textarea")?.value;
            return true;
        });
        const g = grid();
        g.selectRange(0, NAME, 1, NAME);

        expect(await g.model.models.copyPaste.cut()).toBe(true);
        expect(copied).toBe("Row 1\nRow 2\n");
        expect(names(g)).toEqual([undefined, undefined, "Row 3", "Row 4"]);
    });
});

describe("the clipboard has not answered yet × something changes", () => {
    /** A clipboard whose permission prompt is answered by calling the result. */
    function prompt(text = ""): () => Promise<void> {
        let answer!: () => void;
        const asked = new Promise<void>((resolve) => (answer = resolve));
        vi.stubGlobal("navigator", {
            ...navigator,
            clipboard: { writeText: () => asked, readText: () => asked.then(() => text) },
        });
        return async () => {
            answer();
            await new Promise((resolve) => setTimeout(resolve));
        };
    }

    const changes: Array<[string, (g: AVGrid<Row>) => void]> = [
        ["another selection", (g) => g.focusCell(3, SCORE)],
        ["new rows on top", (g) => g.setRows([{ id: 9, name: "Row 9", score: 5 }, ...rows()])],
        ["another order", (g) => g.setSort({ key: "score", direction: "desc" })],
        ["other columns first", (g) => g.setColumns([...g.getColumns()].reverse())],
    ];

    it.each(changes)("a cut × %s: the cells that were copied are cleared", async (_what, change) => {
        const answer = prompt();
        const g = grid();
        g.selectRange(1, NAME, 2, NAME);
        const cut = g.cut();
        change(g);
        await answer();

        expect(await cut).toBe(true);
        expect(written(g)).toEqual(["2:undefined", "3:undefined"]);
        expect(g.getRows().every((r) => r.score > 0)).toBe(true);
    });

    it.each(changes)("a paste × %s: the text goes where it was asked for", async (_what, change) => {
        const answer = prompt("x");
        const g = grid();
        g.selectRange(1, NAME, 2, NAME);
        const paste = g.paste();
        change(g);
        await answer();

        expect(await paste).toBe(true);
        expect(written(g)).toEqual(["2:x", "3:x"]);
        expect(g.getRows().every((r) => r.score > 0)).toBe(true);
    });

    it.each<[string, (g: AVGrid<Row>) => Promise<boolean>]>([
        ["a cut", (g) => g.cut()],
        ["a paste", (g) => g.paste()],
    ])("%s × fewer rows: the row that is gone is skipped", async (_what, start) => {
        const answer = prompt("x");
        const g = grid();
        g.selectRange(1, NAME, 2, NAME);
        const done = start(g);
        g.setRows(rows().filter((r) => r.id !== 2));
        await answer();
        await done;

        expect(written(g)).toHaveLength(1);
        expect(written(g)[0]).toMatch(/^3:/);
    });

    it.each<[string, (g: AVGrid<Row>) => Promise<boolean>]>([
        ["a cut", (g) => g.cut()],
        ["a paste", (g) => g.paste()],
    ])("%s × destroy: the host's rows are left alone", async (_what, start) => {
        const answer = prompt("x\ny\nz");
        const told = vi.fn();
        const g = grid({ onEdit: told, onAddRows: told, canAddRows: true });
        g.focusCell(3, NAME);
        const done = start(g);
        g.destroy();
        await answer();
        await done;

        expect(told).not.toHaveBeenCalled();
        expect(g.getRows()).toEqual(rows());
    });
});

// ===========================================================================================
// While a filter popover is open
// ===========================================================================================

describe("an open filter popover × something changes", () => {
    function openFilter(g: AVGrid<Row>): HTMLInputElement {
        void g.showFilterPopover("name", { anchor: { x: 10, y: 10 } });
        return document.querySelector<HTMLInputElement>(".avg-text-filter-input")!;
    }
    const columns = (): Column<Row>[] => [
        { key: "name", width: 120, filterType: "text" },
        { key: "score", width: 80, dataType: "number" },
    ];

    it.each<[string, (g: AVGrid<Row>) => void]>([
        ["new rows", (g) => g.setRows([...rows(), { id: 9, name: "Row 9", score: 5 }])],
        ["fewer rows", (g) => g.setRows(rows(3))],
        ["another order", (g) => g.setSort({ key: "score", direction: "desc" })],
        ["other columns first", (g) => g.setColumns([...g.getColumns()].reverse())],
    ])("%s: the filter goes to its own column", (_what, change) => {
        const g = grid({ columns: columns() });
        const input = openFilter(g);
        change(g);
        input.value = "Row 2";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }),
        );

        expect(g.getFilters()).toMatchObject([{ columnKey: "name" }]);
        expect(g.getVisibleRows().map((r) => r.id)).toEqual([2]);
    });

    it("destroy: it closes with the grid", () => {
        const g = grid({ columns: columns() });
        openFilter(g);
        g.destroy();
        expect(document.querySelector(".avg-popover")).toBeNull();
    });
});

// ===========================================================================================
// While a column change is being reported
// ===========================================================================================

describe("onColumnsChange × a host that sends the columns straight back", () => {
    it.each<[string, (columns: Column<Row>[]) => Column<Row>[]]>([
        ["as they are", (columns) => columns],
        ["as copies", (columns) => columns.map((c) => ({ ...c }))],
    ])("%s: one change is one report", (_what, echo) => {
        const reported: Column<Row>[][] = [];
        const g = grid({
            // No rows and no widths: a width that could never be measured was a change every time.
            rows: [],
            columns: [{ key: "name" }, { key: "score", dataType: "number" }],
            onColumnsChange: (columns) => {
                reported.push(columns);
                if (reported.length > 5) return;
                g.setColumns(echo(columns));
            },
        });

        g.model.events.onColumnResize.send({ columnKey: "score", width: 90 });

        expect(reported).toHaveLength(1);
        expect(g.getColumns().map((c) => c.width)).toEqual([undefined, 90]);
    });
});

// ===========================================================================================
// While rows share an id
// ===========================================================================================

describe("a focused row × new rows that repeat its id", () => {
    it("deletes the one row, not every row with that id", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const g = grid({ canDeleteRows: true });
        g.setRows([
            { id: 7, name: "a", score: 1 },
            { id: 7, name: "b", score: 2 },
            { id: 8, name: "c", score: 3 },
        ]);
        g.focusCell(1, NAME);

        g.element.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, code: "Delete", ctrlKey: true }),
        );

        expect(names(g)).toEqual(["a", "c"]);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("follows an id that repeats only since it was typed in", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const g = grid({ canDeleteRows: true, columns: [{ key: "id" }, { key: "name" }] });
        g.model.models.editing.editCellAt(2, 0, 1);
        g.focusCell(0, 1);

        expect(g.deleteSelectedRows()).toBe(true);
        expect(names(g)).toEqual(["Row 2", "Row 3", "Row 4"]);
    });
});

describe("rows changed in place × rows the grid adds or deletes", () => {
    const press = (g: AVGrid<any>, code: string, init: KeyboardEventInit = {}) =>
        g.element.dispatchEvent(
            new KeyboardEvent("keydown", {
                bubbles: true,
                cancelable: true,
                code,
                key: code,
                ...init,
            }),
        );
    const ids = (g: AVGrid<any>) => g.getVisibleRows().map((r) => r.id);
    const focused = (g: AVGrid<any>) => g.getFocus()?.rowKey;

    /** Rows 1 and 3 are displayed. By now 2 and 4 would pass the filter too, and nobody has asked. */
    function filtered(extra: Partial<AVGridOptions<Row>> = {}) {
        const data = rows().map((r) => ({ ...r, name: r.id % 2 ? "open" : "closed" }));
        let next = 100;
        const added: number[] = [];
        const g = grid({
            rows: data,
            filters: [{ columnKey: "name", value: ["open"] }],
            canAddRows: true,
            canDeleteRows: true,
            newRow: () => ({ id: next++ }) as Row,
            onDataChange: (e) => added.push(...e.addedRows.map((r) => r.id)),
            ...extra,
        });
        data[1].name = data[3].name = "open";
        g.refresh();
        return { g, data, added };
    }

    it("Ctrl+Insert puts the focus and the next keystroke on the new row", () => {
        const { g, data, added } = filtered();
        g.focusCell(1, SCORE);
        press(g, "Insert", { ctrlKey: true });
        expect(ids(g)).toEqual([1, 100, 3]);
        expect(focused(g)).toBe("100");

        press(g, "Digit7", { key: "7" });
        g.commitEdit();
        expect(data.map((r) => r.score)).toEqual([10, 20, 30, 40]);
        expect(g.getVisibleRows()[1]).toMatchObject({ id: 100, score: 7 });
        expect(added).toEqual([100]);
    });

    it("a paste past the end goes into the new rows", () => {
        const { g, data, added } = filtered();
        g.focusCell(1, SCORE);
        g.pasteText("7\n8\n9");
        expect(data.map((r) => r.score)).toEqual([10, 20, 7, 40]);
        expect(ids(g)).toEqual([1, 3, 100, 101]);
        expect(g.getVisibleRows().map((r) => r.score)).toEqual([10, 7, 8, 9]);
        expect(added).toEqual([100, 101]);
        expect(g.getSelection()?.rowRange).toEqual([1, 3]);
    });

    it.each([
        ["ArrowDown", {}],
        ["Tab", {}],
    ])("%s goes onto the blank row, and takes only that one back", (code, init) => {
        const { g, data } = filtered();
        g.focusCell(1, SCORE);
        press(g, code, init);
        expect(ids(g)).toEqual([1, 3, 100]);
        expect(focused(g)).toBe("100");

        data[1].name = data[3].name = "open";
        press(g, "ArrowUp");
        expect(ids(g)).toEqual([1, 3]);
        expect(focused(g)).toBe("3");
    });

    it("addRows() reports and focuses its own rows", () => {
        const { g, added } = filtered();
        g.setCellValueByKey("2", "score", 5);
        g.addRows([{ id: 9, name: "x", score: 0 }], 1);
        expect(ids(g)).toEqual([1, 9, 3]);
        expect(focused(g)).toBe("9");
        expect(added).toEqual([9]);
    });

    it("Ctrl+Delete takes the selected rows, and the focus goes to the one behind them", () => {
        const { g } = filtered({
            rows: rows(6).map((r) => ({ ...r, name: r.id === 1 ? "closed" : "open" })),
        });
        g.getRows()[0].name = "open";
        g.selectRange(0, SCORE, 1, SCORE);
        press(g, "Delete", { ctrlKey: true });
        expect(ids(g)).toEqual([4, 5, 6]);
        expect(focused(g)).toBe("4");
    });

    it("deleting all displayed rows does not bring others", () => {
        const { g } = filtered();
        g.selectRange(0, SCORE, 1, SCORE);
        press(g, "Delete", { ctrlKey: true });
        expect(ids(g)).toEqual([]);
        expect(g.getRows().map((r) => r.id)).toEqual([2, 4]);
        // Asked for again, they are there.
        g.setRows(g.getRows());
        expect(ids(g)).toEqual([2, 4]);
    });

    it("a sorted grid keeps its order, and rows that would be filtered away stay", () => {
        const data = rows();
        const g = grid({ rows: data, canDeleteRows: true, filters: [{ columnKey: "name", value: data.map((r) => r.name) }] });
        g.setSort({ key: "score", direction: "desc" });
        data[0].score = 99;
        data[1].name = "gone";
        g.focusCell(0, SCORE);
        g.deleteRows(["4"]);
        expect(ids(g)).toEqual([3, 2, 1]);
        g.setSearchString("");
        g.setSort({ key: "score", direction: "asc" });
        expect(ids(g)).toEqual([3, 1]);
    });

    it("a row the host replaced in its array is shown as it is there", () => {
        const { g, data } = filtered();
        data[2] = { ...data[2], score: 33 };
        g.addRows([{ id: 9, name: "x", score: 0 }]);
        expect(ids(g)).toEqual([1, 3, 9]);
        g.setCellValue(1, SCORE, 34);
        expect(g.getRows()[2].score).toBe(34);
    });

    it("deleteRows() of a row above leaves the focus on its row", () => {
        const g = grid();
        g.focusCell(2, SCORE);
        g.deleteRows(["1"]);
        expect(focused(g)).toBe("3");
    });
});

describe("rows and columns the grid adds or deletes × a host that changes them in the callback", () => {
    const names = (g: AVGrid<any>) => g.getRows().map((r) => `${r.id}:${r.name}`);

    it("a paste whose target goes while the grid grows writes nothing", () => {
        const data = rows(3);
        const g: AVGrid<Row> = grid({
            rows: data,
            canAddRows: true,
            newRow: () => ({ id: 9 + g.getRows().length, name: "" }) as Row,
            onAddRows: () => g.setRows(data.slice(0, 2)),
        });
        g.focusCell(2, NAME);
        expect(g.pasteText("A\nB")).toBe(false);
        expect(names(g).slice(0, 2)).toEqual(["1:Row 1", "2:Row 2"]);
        expect(names(g).join()).not.toMatch(/A|B/);
    });

    it("the same for a column that is hidden", () => {
        const g: AVGrid<Row> = grid({
            canAddColumns: true,
            newColumn: (i) => ({ key: `x${i}` }),
            onColumnsChange: (columns) => {
                if (columns[1].hidden) return;
                g.setColumns(columns.map((c, i) => (i === 1 ? { ...c, hidden: true } : c)));
            },
        });
        const before = JSON.stringify(g.getRows());
        g.focusCell(0, SCORE);
        expect(g.pasteText("7\t8\t9")).toBe(false);
        expect(JSON.stringify(g.getRows())).toBe(before);
    });

    it("the new row goes in front of the row it was asked for", () => {
        const g: AVGrid<Row> = grid({
            canAddRows: true,
            onAddRows: () => g.setRows([{ id: 0, name: "Row 0", score: 0 }, ...g.getRows()]),
        });
        g.addRows([{ id: 9, name: "new", score: 0 }], 1);
        expect(g.getRows().map((r) => r.id)).toEqual([0, 1, 9, 2, 3, 4]);
        expect(g.getFocus()?.rowKey).toBe("9");
    });

    it("the rows onDeleteRows handed over stay, and the newest of a deleted one is reported", () => {
        const deleted: Row[] = [];
        const g: AVGrid<Row> = grid({
            canDeleteRows: true,
            onDeleteRows: () => g.setRows(g.getRows().map((r) => ({ ...r, name: r.name + "!" }))),
            onDataChange: (e) => deleted.push(...e.deletedRows),
        });
        g.focusCell(1, NAME);
        g.deleteRows(["2"]);
        expect(names(g)).toEqual(["1:Row 1!", "3:Row 3!", "4:Row 4!"]);
        expect(deleted.map((r) => r.name)).toEqual(["Row 2!"]);
        expect(g.getFocus()?.rowKey).toBe("3");
    });

    it("the focus goes behind the deleted block when the callback has removed it already", () => {
        const g: AVGrid<Row> = grid({
            rows: rows(6),
            onDeleteRows: (e) => g.setRows(g.getRows().filter((r) => !e.rows.includes(r))),
        });
        g.selectRange(1, NAME, 3, NAME);
        g.deleteSelectedRows();
        expect(g.getRows().map((r) => r.id)).toEqual([1, 5, 6]);
        expect(g.getFocus()?.rowKey).toBe("5");
    });

    it("the columns onAddColumns and onDeleteColumns set stay", () => {
        const widen = () => g.setColumns(g.getColumns().map((c) => ({ ...c, width: 200 })));
        const g: AVGrid<Row> = grid({ onAddColumns: widen, onDeleteColumns: widen });
        g.addColumns([{ key: "x", width: 50 }], 1);
        expect(g.getColumns().map((c) => [c.key, c.width])).toEqual([
            ["name", 200],
            ["x", 50],
            ["score", 200],
        ]);
        g.setColumns(g.getColumns().map((c) => ({ ...c, width: 50 })));
        g.deleteColumns(["name"]);
        expect(g.getColumns().map((c) => [c.key, c.width])).toEqual([
            ["x", 200],
            ["score", 200],
        ]);
    });
});

describe("a paste over the id × the other cells of the row", () => {
    const idColumns: Column<Row>[] = [
        { key: "id", width: 60 },
        { key: "name", width: 60 },
    ];

    it("rowKey is the key the row has when the callback runs", () => {
        const calls: string[] = [];
        const events: string[] = [];
        const g = grid({
            columns: idColumns,
            onEdit: (e) => void calls.push(`${e.rowKey}.${e.columnKey}`),
            onDataChange: (e) =>
                events.push(...e.edits.map((edit) => `${edit.rowKey}.${edit.columnKey}`)),
        });
        g.focusCell(0, 0);
        g.pasteText("9\tX\n8\tY");
        expect(calls).toEqual(["1.id", "9.name", "2.id", "8.name"]);
        expect(events).toEqual(calls);
    });

    it("an id that is another row's by now does not check or delete both", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const g = grid({ columns: idColumns, selectColumn: true });
        g.setCellValue(0, 1, 3);
        const { getRowKey } = g.model.options;
        g.toggleSelected(getRowKey(g.getRows()[0]));
        expect(g.getSelectedRows().map((r) => r.name)).toEqual(["Row 1"]);
        g.deleteRows(g.getSelected());
        expect(g.getRows().map((r) => r.name)).toEqual(["Row 2", "Row 3", "Row 4"]);
        expect(warn).toHaveBeenCalledTimes(1);
    });
});
