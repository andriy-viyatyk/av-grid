// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "./AVGrid";
import { columnDisplayText } from "./cellValue";
import type { AVGridOptions } from "./options";
import type { Column, ColumnState, MenuItem } from "./types";
import { gridContextMenuEvent, gridContextMenuItems } from "./view/ContextMenu";

/** The members a host uses to store a layout, to address a cell by key, and to find one. */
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

const grids: AVGrid<any>[] = [];

function create<R>(options: AVGridOptions<R>): AVGrid<R> {
    const host = document.createElement("div");
    document.body.append(host);
    const g = withLayout(() => AVGrid.create<R>(host, options));
    grids.push(g);
    return g;
}

const cell = (g: AVGrid<any>, row: number, columnKey: string): HTMLElement =>
    g.element.querySelector<HTMLElement>(
        `[data-type="data-cell"][data-row="${row}"][data-column-key="${columnKey}"]`,
    )!;

const settle = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

afterEach(() => {
    while (grids.length) grids.pop()?.destroy();
    document.body.textContent = "";
    vi.restoreAllMocks();
});

// ===========================================================================================

describe("getColumnState / applyColumnState", () => {
    const rows = [{ a: 1, b: 2, c: 3, d: 4 }];
    const columns = (): Column[] => [
        { key: "a", width: 10 },
        { key: "b", width: "50%", hidden: true },
        { key: "c", width: 30, render: () => "c" },
        { key: "d", width: 40 },
    ];
    const layout = (g: AVGrid<any>) =>
        g.getColumns().map((c) => `${String(c.key)} ${c.width}${c.hidden ? " hidden" : ""}`);
    const grid = (extra: Partial<AVGridOptions> = {}) => {
        const onColumnsChange = vi.fn();
        return { g: create({ rows, columns: columns(), onColumnsChange, ...extra }), onColumnsChange };
    };

    it("gives every column in its order, as plain JSON", () => {
        const { g } = grid({ selectColumn: true });
        const state = g.getColumnState();
        expect(state).toEqual([
            { key: "a", width: 10, hidden: false },
            { key: "b", width: "50%", hidden: true },
            { key: "c", width: 30, hidden: false },
            { key: "d", width: 40, hidden: false },
        ]);
        expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    });

    it("leaves out a width that no column has", () => {
        const g = create({ rows: [], columns: [{ key: "a" }] });
        expect(g.getColumnState()).toEqual([{ key: "a", hidden: false }]);
    });

    it("goes round: the state of one grid gives another one the same layout", () => {
        const { g } = grid();
        g.setColumns([columns()[3], { ...columns()[0], width: 99 }, columns()[2], { ...columns()[1], hidden: false }]);
        const { g: other, onColumnsChange } = grid();
        other.applyColumnState(JSON.parse(JSON.stringify(g.getColumnState())));
        expect(layout(other)).toEqual(["d 40", "a 99", "c 30", "b 50%"]);
        expect(other.getColumns()[2].render).toBeTypeOf("function");
        expect(onColumnsChange).toHaveBeenCalledTimes(1);
        expect(onColumnsChange).toHaveBeenCalledWith(other.getColumns(), "api");
    });

    it("reports nothing for the state the grid has", () => {
        const { g, onColumnsChange } = grid();
        g.applyColumnState(g.getColumnState());
        g.applyColumnState([]);
        expect(onColumnsChange).not.toHaveBeenCalled();
        expect(layout(g)).toEqual(["a 10", "b 50% hidden", "c 30", "d 40"]);
    });

    it.each<[string, ColumnState[], string[]]>([
        ["skips a key no column has", [{ key: "gone", width: 5 }, { key: "d" }, { key: "a" }, { key: "b" }, { key: "c" }], ["d 40", "a 10", "b 50% hidden", "c 30"]],
        ["keeps an unknown column behind the one it follows", [{ key: "d" }, { key: "c" }, { key: "a" }], ["d 40", "c 30", "a 10", "b 50% hidden"]],
        ["keeps the first column first when it is unknown", [{ key: "d" }, { key: "b" }, { key: "c" }], ["a 10", "d 40", "b 50% hidden", "c 30"]],
        ["changes one width and nothing else", [{ key: "c", width: 77 }], ["a 10", "b 50% hidden", "c 77", "d 40"]],
        ["changes one visibility and nothing else", [{ key: "b", hidden: false }], ["a 10", "b 50%", "c 30", "d 40"]],
        ["takes the last of two states for one key", [{ key: "c", width: 1 }, { key: "c", width: 2 }], ["a 10", "b 50% hidden", "c 2", "d 40"]],
    ])("%s", (_name, state, expected) => {
        const { g } = grid();
        g.applyColumnState(state);
        expect(layout(g)).toEqual(expected);
    });

    it("keeps pinned columns at their edge, and their width in pixels", () => {
        const g = create({
            rows,
            columns: [
                { key: "a", width: 10, pinned: "left" },
                { key: "b", width: 20 },
                { key: "c", width: 30 },
                { key: "d", width: 40, pinned: "right" },
            ],
        });
        g.applyColumnState([
            { key: "d", width: "10%" },
            { key: "c" },
            { key: "b" },
            { key: "a", width: "20%", hidden: true },
        ]);
        expect(layout(g)).toEqual(["a 10 hidden", "c 30", "b 20", "d 40"]);
        // Still a column set the grid accepts.
        expect(() => g.setColumns(g.getColumns())).not.toThrow();
    });

    it("keeps the columns of a group together", () => {
        const g = create({
            rows,
            columns: [
                { key: "a", width: 10, group: "G" },
                { key: "b", width: 20, group: "G" },
                { key: "c", width: 30 },
            ],
        });
        g.applyColumnState([{ key: "a" }, { key: "c" }, { key: "b" }]);
        expect(layout(g)).toEqual(["a 10", "b 20", "c 30"]);
    });

    it("leaves the filters, the sort and the focus alone", () => {
        const { g } = grid({ sort: { key: "a", direction: "asc" }, filters: [{ columnKey: "d", value: [4] }] });
        g.focusCell(0, 1);
        g.applyColumnState([{ key: "d", hidden: true }, { key: "c" }, { key: "a", hidden: true }]);
        expect(g.getSort()).toEqual({ key: "a", direction: "asc" });
        expect(g.isFiltered("d")).toBe(true);
        expect(g.getFocus()).toMatchObject({ columnKey: "c", selection: { colStart: 0 } });
    });

    it("takes back a width of 0", () => {
        const { g } = grid();
        g.setColumns(g.getColumns().map((c) => ({ ...c, width: 0 })));
        const state = g.getColumnState();
        g.applyColumnState(JSON.parse(JSON.stringify(state)));
        expect(g.getColumnState()).toEqual(state);
    });

    it.each([
        [undefined, "must be an array"],
        [{ a: 1 }, "must be an array"],
        [[null], "state[0]"],
        [[{ width: 10 }], "`key`"],
        [[{ key: "a", width: "wide" }], '"wide"'],
        [[{ key: "a", width: -1 }], "number of pixels"],
        [[{ key: "a", width: null }], "null"],
        [[{ key: "a", hidden: "no" }], "boolean"],
    ])("refuses %j and changes nothing", (state, message) => {
        const { g, onColumnsChange } = grid();
        expect(() => g.applyColumnState(state as any)).toThrow(message);
        expect(onColumnsChange).not.toHaveBeenCalled();
    });
});

// ===========================================================================================

describe("onColumnResizeEnd", () => {
    /** happy-dom has no pointer capture and no layout: the header is 100 px wide, at 0. */
    function grip(g: AVGrid<any>, columnKey: string) {
        const header = g.element.querySelector<HTMLElement>(
            `[data-type="header-cell"][data-column-key="${columnKey}"]`,
        )!;
        header.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100 }) as DOMRect;
        g.element.setPointerCapture = () => {};
        const send = (target: HTMLElement, type: string, clientX: number) => {
            const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, buttons: 1 });
            Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
            target.dispatchEvent(e);
        };
        return {
            press: () => send(header, "pointerdown", 98),
            move: (x: number) => send(g.element, "pointermove", x),
            release: (type = "pointerup") => send(g.element, type, 0),
        };
    }

    const setup = (extra: Partial<AVGridOptions> = {}) => {
        const log: string[] = [];
        const g = create({
            rows: [{ a: 1, b: 2 }],
            columns: [{ key: "a", width: 100, resizable: true }, { key: "b", width: 50 }],
            onColumnResize: (k, w) => log.push(`${k} ${w}`),
            onColumnResizeEnd: (k, w) => log.push(`end ${k} ${w}`),
            ...extra,
        });
        return { g, log, ...grip(g, "a") };
    };

    it("fires once, when the pointer is let go, with the last width", () => {
        const { log, press, move, release } = setup();
        press();
        move(118);
        move(148);
        move(5); // under the minimum, so it does nothing
        expect(log).toEqual(["a 120", "a 150"]);
        release();
        release("lostpointercapture");
        expect(log).toEqual(["a 120", "a 150", "end a 150"]);
    });

    it("fires when the pointer is taken away, too", () => {
        const { log, press, move, release } = setup();
        press();
        move(118);
        release("lostpointercapture");
        expect(log).toEqual(["a 120", "end a 120"]);
    });

    it("does not for a press that moved nothing", () => {
        const { log, press, release } = setup();
        press();
        release();
        expect(log).toEqual([]);
    });

    it("reports what the host made of the width", () => {
        const s = setup({
            onColumnResize: () =>
                s.g.applyColumnState([{ key: "a", width: 125 }]),
        });
        s.press();
        s.move(118);
        s.release();
        expect(s.log).toEqual(["end a 125"]);
    });

    it("does not for a column that is gone, or a grid that is", () => {
        const s = setup();
        s.press();
        s.move(118);
        s.g.deleteColumns(["a"]);
        s.release();
        expect(s.log).toEqual(["a 120"]);

        const t = setup();
        t.press();
        t.move(118);
        t.g.destroy();
        expect(t.log).toEqual(["a 120"]);
    });
});

// ===========================================================================================

describe("setCellValueByKey / focusCellByKey", () => {
    interface Row {
        id: string;
        name: string;
        score: number;
    }
    const make = (extra: Partial<AVGridOptions<Row>> = {}) =>
        create<Row>({
            rows: [
                { id: "x", name: "Ada", score: 3 },
                { id: "y", name: "Bo", score: 1 },
                { id: "z", name: "Cy", score: 2 },
            ],
            columns: [
                { key: "name", width: 100 },
                { key: "score", width: 80, dataType: "number" },
                { key: "id", width: 50, readonly: true },
            ],
            editable: true,
            sort: { key: "score", direction: "asc" },
            ...extra,
        });

    it("writes the cell, wherever it is displayed, as an edit of the user", () => {
        const onEdit = vi.fn();
        const g = make({ onEdit });
        expect(g.setCellValueByKey("x", "score", "7")).toBe(true);
        expect(g.getRows()[0].score).toBe(7);
        expect(onEdit).toHaveBeenCalledWith(
            expect.objectContaining({ rowKey: "x", columnKey: "score", value: 7, rowIndex: 2, colIndex: 1 }),
        );
    });

    it("reaches a row that is filtered out and a column that is hidden", () => {
        const onEdit = vi.fn();
        const g = make({ onEdit, searchString: "ada" });
        g.applyColumnState([{ key: "score", hidden: true }]);
        expect(g.setCellValueByKey("y", "score", 9)).toBe(true);
        expect(g.getRows()[1].score).toBe(9);
        expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ rowIndex: -1, colIndex: -1 }));
    });

    it("keeps to the rules of an edit", () => {
        const g = make();
        expect(g.setCellValueByKey("x", "id", "w")).toBe(false);
        expect(g.setCellValueByKey("x", "score", 3)).toBe(false);
        expect(g.setCellValueByKey("nobody", "score", 3)).toBe(false);
        g.setOptions({ editable: false });
        expect(g.setCellValueByKey("x", "score", 4)).toBe(false);
        expect(g.getRows()[0]).toEqual({ id: "x", name: "Ada", score: 3 });
    });

    it("throws for a column key that no column has, and names the ones there are", () => {
        const g = make();
        expect(() => g.setCellValueByKey("x", "nmae", 1)).toThrow(
            'Unknown column "nmae" in grid.setCellValueByKey(). Available columns: name, score, id.',
        );
        expect(() => g.focusCellByKey("x", "nmae")).toThrow("nmae");
    });

    it("focuses the cell, and says when there is none to focus", () => {
        const g = make();
        expect(g.focusCellByKey("x", "score")).toBe(true);
        expect(g.getFocus()).toMatchObject({ rowKey: "x", columnKey: "score" });
        expect(g.getSelection()?.rowRange).toEqual([2, 2]);

        g.setSearchString("ada");
        expect(g.focusCellByKey("y", "score")).toBe(false);
        expect(g.focusCellByKey("nobody", "score")).toBe(false);
        g.setSearchString(undefined);
        g.applyColumnState([{ key: "name", hidden: true }]);
        expect(g.focusCellByKey("x", "name")).toBe(false);
        expect(g.getFocus()).toMatchObject({ rowKey: "x", columnKey: "score" });
    });

    it("scrolls only when asked to", () => {
        const g = make();
        const scrollTo = vi.spyOn(g.render.model, "scrollTo");
        g.focusCellByKey("x", "name");
        expect(scrollTo).not.toHaveBeenCalled();
        g.focusCellByKey("x", "name", true);
        expect(scrollTo).toHaveBeenCalledWith(3, 0);
    });

    it("does nothing after destroy()", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const g = make();
        g.destroy();
        expect(g.setCellValueByKey("x", "nmae", 1)).toBe(false);
        expect(g.focusCellByKey("x", "name")).toBe(false);
        g.applyColumnState([]);
        expect(g.getColumnState()).toHaveLength(3);
        expect(warn).toHaveBeenCalledTimes(1);
    });
});

// ===========================================================================================

describe("getCellAt", () => {
    const row = { id: 1, plain: "text", zero: 0, date: new Date(2025, 0, 2), html: 5, both: 6, on: true };
    const columns: Column<typeof row>[] = [
        { key: "plain", width: 100 },
        { key: "zero", width: 100, dataType: "number", hideZero: true },
        { key: "date", width: 100, displayFormat: "date" },
        { key: "html", width: 100, render: (c) => `<b>#${c.value}</b><i>!</i>` },
        { key: "both", width: 100, render: () => "<svg></svg>", formatValue: () => "six" },
        { key: "on", width: 40, dataType: "boolean" },
    ];
    const make = () =>
        create({ rows: [{ ...row, id: 0, plain: "other" }, row], columns, selectColumn: true, footerRows: [row] });

    it("answers for an element inside a cell with the cell, its row and what it reads as", () => {
        const g = make();
        const el = cell(g, 1, "plain");
        expect(g.getCellAt(el.firstElementChild)).toMatchObject({
            element: el,
            text: "text",
            truncated: false,
            value: "text",
            rowIndex: 1,
            colIndex: 1,
            rowKey: "1",
            column: { key: "plain" },
        });
        expect(g.getCellAt(el)?.row).toBe(row);

        const text = (key: string) => g.getCellAt(cell(g, 1, key))?.text;
        expect(text("zero")).toBe("");
        expect(text("date")).toBe(row.date.toLocaleDateString());
        expect(text("html")).toBe("#5!");
        expect(text("both")).toBe("six");
        expect(text("on")).toBe("true");
    });

    it("answers for the row that is displayed there now", async () => {
        const g = make();
        g.setSearchString("text");
        await settle();
        expect(g.getCellAt(cell(g, 0, "plain"))).toMatchObject({ rowKey: "1", rowIndex: 0, text: "text" });
    });

    it("says when the text is cut off", () => {
        const g = make();
        const inner = cell(g, 1, "plain").querySelector(".avg-cell-text")!;
        Object.defineProperties(inner, { scrollWidth: { value: 101 }, clientWidth: { value: 100 } });
        expect(g.getCellAt(inner)?.truncated).toBe(true);
    });

    it("has no answer for anything that is not a data cell of this grid", () => {
        const g = make();
        const other = make();
        const at = (selector: string) => g.getCellAt(g.element.querySelector(selector));
        expect(at('[data-type="header-cell"]')).toBeUndefined();
        expect(at('[data-type="footer-cell"]')).toBeUndefined();
        expect(g.getCellAt(g.element.querySelector('[data-type="data-cell"][data-col="0"]'))).toBeUndefined();
        expect(g.getCellAt(g.element)).toBeUndefined();
        expect(g.getCellAt(cell(other, 0, "plain"))).toBeUndefined();
        expect(g.getCellAt(document)).toBeUndefined();
        expect(g.getCellAt(null)).toBeUndefined();
    });

    it("columnDisplayText is the text of a cell, without the cell", () => {
        expect(columns.map((c) => columnDisplayText(c, row))).toEqual([
            "text",
            "",
            row.date.toLocaleDateString(),
            "5",
            "six",
            "true",
        ]);
    });
});

// ===========================================================================================

describe("menuIcons", () => {
    const items = (extra: Partial<AVGridOptions>): MenuItem[] => {
        const g = create({
            rows: [{ a: 1 }],
            editable: true,
            canAddRows: true,
            canAddColumns: true,
            getContextMenuItems: () => [
                { label: "Mine", icon: "mine" },
                { id: "avg-copy", label: "A host's own", icon: "own" },
            ],
            ...extra,
        });
        g.focusCell(0, 0);
        const at = { target: "cell", rowIndex: 0, colIndex: 0 } as const;
        const header = { target: "header", colIndex: 0 } as const;
        const e = new MouseEvent("contextmenu");
        return [at, header].flatMap((hit) =>
            gridContextMenuItems(g.model, gridContextMenuEvent(g.model, e, hit)),
        );
    };
    const icon = (list: MenuItem[], id: string) => list.filter((i) => i.id === id).pop()?.icon;

    it("replaces the icon of a built-in item, also in a submenu and on a header", () => {
        const node = document.createElement("i");
        const list = items({
            menuIcons: { "avg-copy": "copy", "avg-copy-as-json": node, "avg-insert-column": "in", "avg-paste": undefined, typo: "x" },
        });
        expect(list.find((i) => i.label === "Copy")?.icon).toBe("copy");
        expect(list.find((i) => i.id === "avg-copy-as")?.items?.map((i) => i.icon)).toEqual([undefined, node, undefined]);
        expect(icon(list, "avg-insert-column")).toBe("in");
        expect(icon(list, "avg-paste")).toBeUndefined();
        expect(icon(list, "avg-add-rows")).toContain("<svg");
        expect(list.find((i) => i.label === "Mine")?.icon).toBe("mine");
        expect(list.find((i) => i.label === "A host's own")?.icon).toBe("own");
    });

    it("reaches the menu, a host's own menu, and a grid that is live", () => {
        const onGridContextMenu = vi.fn();
        const g = create({ rows: [{ a: 1 }], menuIcons: { "avg-copy": '<svg data-mine=""></svg>' } });
        const open = () =>
            cell(g, 0, "a").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        g.focusCell(0, 0);
        open();
        expect(document.querySelectorAll(".avg-menu [data-mine]")).toHaveLength(1);

        g.setOptions({ menuIcons: { "avg-copy": "other" }, onGridContextMenu });
        open();
        expect(icon(onGridContextMenu.mock.calls[0][1], "avg-copy")).toBe("other");
    });
});
