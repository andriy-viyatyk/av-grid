// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "./AVGrid";
import type { AVGridOptions } from "./options";
import type { ChangeSource, Column, DataChangeEvent } from "./types";

/** `onDataChange`, and the source that `onColumnsChange` names: what changed, and who changed it. */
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
    id: string;
    name?: string | null;
    score?: number | null;
    done?: boolean;
}

const rows = (count = 3): Row[] =>
    Array.from({ length: count }, (_, i) => ({
        id: `${i + 1}`,
        name: `Row ${i + 1}`,
        score: (i + 1) * 10,
        done: false,
    }));

const columns = (): Column<Row>[] => [
    { key: "name", width: 120 },
    { key: "score", width: 80, dataType: "number" },
    { key: "done", width: 60, dataType: "boolean" },
];

const grids: AVGrid<any>[] = [];

/** A grid whose user may do everything, and the events it has sent. */
function grid(extra: Partial<AVGridOptions<Row>> = {}) {
    const events: DataChangeEvent<Row>[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    let id = 0;
    const g = withLayout(() =>
        AVGrid.create<Row>(host, {
            rows: rows(),
            columns: columns(),
            editable: true,
            canAddRows: true,
            canDeleteRows: true,
            canAddColumns: true,
            canDeleteColumns: true,
            newRow: () => ({ id: `new${++id}` }),
            newColumn: (index) => ({ key: `extra${index}`, width: 60 }),
            onDataChange: (e) => events.push(e),
            ...extra,
        }),
    );
    grids.push(g);
    return { g, events };
}

/** An event as text: `paste user | 1.name=A | +new1 | -2 | +extra3`. */
function told(events: DataChangeEvent<Row>[]): string[] {
    return events.map((e) =>
        [
            `${e.reason} ${e.source}`,
            e.edits.map((edit) => `${edit.rowKey}.${edit.columnKey}=${edit.value}`).join(" "),
            [
                ...e.addedRows.map((r) => `+${r.id}`),
                ...e.deletedRows.map((r) => `-${r.id}`),
                ...e.addedColumns.map((c) => `+${String(c.key)}`),
                ...e.deletedColumns.map((c) => `-${String(c.key)}`),
            ].join(" "),
        ]
            .filter(Boolean)
            .join(" | "),
    );
}

const key = (g: AVGrid<any>, code: string, init: KeyboardEventInit = {}): void => {
    g.element.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, code, key: code, ...init }),
    );
};

function clipboard(g: AVGrid<any>, type: "copy" | "cut" | "paste", text = ""): void {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const data = { getData: (t: string) => (t === "text/plain" ? text : ""), setData: () => {} };
    Object.defineProperty(e, "clipboardData", { value: data });
    g.element.dispatchEvent(e);
}

function type(g: AVGrid<any>, row: number, col: number, text: string): void {
    g.focusCell(row, col);
    g.model.models.editing.openEdit(row, col, text);
}

const settle = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

afterEach(() => {
    while (grids.length) grids.pop()?.destroy();
    document.body.textContent = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("one event per action", () => {
    it.each<[string, (g: AVGrid<Row>) => void, string]>([
        ["an edit", (g) => (type(g, 0, 0, "A"), key(g, "Tab"), g.commitEdit()), "edit user | 1.name=A"],
        ["Delete over a range", (g) => (g.selectRange(0, 0, 1, 1), key(g, "Delete")), "clear user | 1.name=undefined 2.name=undefined 1.score=null 2.score=null"],
        ["Space over booleans", (g) => (g.selectRange(0, 2, 2, 2), key(g, "Space")), "edit user | 1.done=true 2.done=true 3.done=true"],
        ["ctrl+V", (g) => (g.focusCell(0, 0), clipboard(g, "paste", "A\t1\nB\t2")), "paste user | 1.name=A 1.score=1 2.name=B 2.score=2"],
        ["ctrl+X", (g) => (g.focusCell(0, 0), clipboard(g, "cut")), "cut user | 1.name=undefined"],
        ["ctrl+Insert", (g) => (g.focusCell(1, 0), key(g, "Insert", { ctrlKey: true })), "addRows user | +new1"],
        ["ctrl+Delete", (g) => (g.selectRange(0, 0, 1, 0), key(g, "Delete", { ctrlKey: true })), "deleteRows user | -1 -2"],
        ["ctrl+shift+Insert", (g) => (g.focusCell(0, 0), key(g, "Insert", { ctrlKey: true, shiftKey: true })), "addColumns user | +extra3"],
        ["ctrl+shift+Delete", (g) => (g.focusCell(0, 0), key(g, "Delete", { ctrlKey: true, shiftKey: true })), "deleteColumns user | -name"],
        ["setCellValue()", (g) => g.setCellValue(0, 0, "A"), "edit api | 1.name=A"],
        ["setCellValueByKey()", (g) => g.setCellValueByKey("2", "score", "7"), "edit api | 2.score=7"],
        ["pasteText()", (g) => (g.focusCell(2, 0), g.pasteText("A")), "paste api | 3.name=A"],
        ["addRows()", (g) => g.addRows([{ id: "a" }, { id: "b" }], 1), "addRows api | +a +b"],
        ["addRow()", (g) => g.addRow(), "addRows api | +new1"],
        ["deleteRows()", (g) => g.deleteRows(["1", "3", "none"]), "deleteRows api | -1 -3"],
        ["deleteSelectedRows()", (g) => (g.focusCell(1, 0), g.deleteSelectedRows()), "deleteRows api | -2"],
        ["addColumn()", (g) => g.addColumn(), "addColumns api | +extra3"],
        ["addColumns()", (g) => g.addColumns([{ key: "x" }]), "addColumns api | +x"],
        ["deleteColumns()", (g) => g.deleteColumns(["done"]), "deleteColumns api | -done"],
    ])("%s", (_name, act, expected) => {
        const { g, events } = grid();
        act(g);
        expect(told(events)).toEqual([expected]);
    });

    it("reports a paste together with the rows and columns it needed, and after all of it", () => {
        const { g, events } = grid({
            sort: { key: "score", direction: "asc" },
            onDataChange: (e) => {
                events.push(e);
                expect(g.getRows()).toHaveLength(4);
                expect(g.getColumns()).toHaveLength(4);
                expect(g.getSelection()?.rowRange).toEqual([2, 3]);
            },
        });
        g.focusCell(2, 2);
        clipboard(g, "paste", "true\tx\ntrue\ty");
        expect(told(events)).toEqual([
            "paste user | 3.done=true 3.extra3=x new1.done=true new1.extra3=y | +new1 +extra3",
        ]);
    });

    it("keeps the source of a paste and a cut that wait for the clipboard", async () => {
        vi.stubGlobal("navigator", {
            clipboard: { readText: async () => "A", writeText: async () => {} },
        });
        const { g, events } = grid();
        g.focusCell(0, 0);
        await g.paste();
        await g.cut();
        await g.model.models.copyPaste.paste(); // what the menu item calls
        expect(told(events)).toEqual([
            "paste api | 1.name=A",
            "cut api | 1.name=undefined",
            "paste user | 1.name=A",
        ]);
    });

    it("takes what was typed for the user's, whoever closes the editor", () => {
        const { g, events } = grid();
        type(g, 0, 0, "A");
        g.commitEdit();
        type(g, 1, 0, "B");
        g.setSearchString("Row 3"); // hides the row, and that commits
        type(g, 0, 1, "5");
        g.addRows([{ id: "a" }]); // moves the focus, and that commits
        expect(told(events)).toEqual([
            "edit user | 1.name=A",
            "edit user | 2.name=B",
            "edit user | 3.score=5",
            "addRows api | +a",
        ]);
    });
});

describe("what counts as a change", () => {
    it("says nothing for a refusal, a value that is the same, or an invalid one", () => {
        const { g, events } = grid({
            onEdit: () => false,
            onAddRows: () => false,
            onDeleteRows: () => false,
            onAddColumns: () => false,
            onDeleteColumns: () => false,
        });
        g.setCellValue(0, 0, "A");
        g.addRow();
        g.deleteRows(["1"]);
        g.addColumn();
        g.deleteColumns(["name"]);
        g.setOptions({ onEdit: undefined });
        g.setCellValue(0, 0, "Row 1");
        g.setCellValueByKey("nobody", "name", "A");
        g.setColumns([{ key: "name", options: ["a", "b"] }]);
        g.setCellValue(0, 0, "c");
        expect(events).toEqual([]);
    });

    it("reports the cells of a paste that were taken, when some were refused", () => {
        const { g, events } = grid({ onEdit: (e) => e.value !== "B" });
        g.focusCell(0, 0);
        g.pasteText("A\nB\nC");
        expect(told(events)).toEqual(["paste api | 1.name=A 3.name=C"]);
    });

    it("reports a host that writes the value itself, with what it wrote", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                e.row.name = String(e.value).toUpperCase();
                return false;
            },
        });
        g.setCellValue(0, 0, "a");
        expect(told(events)).toEqual(["edit api | 1.name=A"]);
        expect(events[0].edits[0]).toMatchObject({ previousValue: "Row 1", rowIndex: 0, colIndex: 0 });
    });

    it("gives the row objects the grid has now, when a host replaces them in onEdit", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                g.setRows(g.getRows().map((r) => (r === e.row ? { ...r, [e.columnKey]: e.value } : r)));
                return false;
            },
        });
        g.focusCell(2, 0);
        g.pasteText("A\t1\nB\t2");
        expect(told(events)).toEqual([
            "paste api | 3.name=A 3.score=1 new1.name=B new1.score=2 | +new1",
        ]);
        const [third, added] = g.getRows().slice(2);
        expect(events[0].edits.map((e) => e.row)).toEqual([third, third, added, added]);
        expect(events[0].edits[0].row).toBe(third);
        expect(events[0].addedRows[0]).toBe(added);
        expect(added).toEqual({ id: "new1", name: "B", score: 2 });
    });

    it("leaves out rows that the host has removed again", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                if (e.value === "B") g.setRows(g.getRows().filter((r) => r.id !== "2"));
            },
        });
        g.focusCell(0, 0);
        g.pasteText("A\nB\nC");
        expect(told(events)).toEqual(["paste api | 1.name=A 3.name=C"]);
    });

    it("gives the key from before, when the key is what was edited", () => {
        const { g, events } = grid({ columns: [{ key: "id" }, { key: "name" }] });
        g.setCellValue(0, 0, "9");
        expect(events[0].edits[0]).toMatchObject({ rowKey: "1", value: "9", previousValue: "1" });
        expect(events[0].edits[0].row).toBe(g.getRows()[0]);
    });

    it("is silent about what the host hands over, and about everything that only repaints", async () => {
        const { g, events } = grid();
        g.setRows(rows(5));
        g.setColumns(columns().slice(0, 2));
        g.setOptions({ rows: rows(4), columns: columns(), rowHeight: 30 });
        g.applyColumnState([{ key: "score", width: 200 }]);
        g.setSort({ key: "name", direction: "desc" });
        g.setFilters([{ columnKey: "name", value: ["Row 1"] }]);
        g.setSearchString("row");
        g.focusCell(0, 0);
        g.refresh();
        await settle();
        g.element.dispatchEvent(new Event("pointermove", { bubbles: true }));
        await settle();
        expect(events).toEqual([]);
    });
});

describe("the blank row that ↓ adds", () => {
    const down = (g: AVGrid<Row>) => {
        g.focusCell(g.getVisibleRows().length - 1, 0);
        key(g, "ArrowDown");
    };

    it("is not reported while it is blank, neither coming nor going", () => {
        const { g, events } = grid();
        down(g);
        expect(g.getRows()).toHaveLength(4);
        g.focusCell(0, 0);
        expect(g.getRows()).toHaveLength(3);
        down(g);
        g.deleteRows(["new2"]);
        expect(g.getRows()).toHaveLength(3);
        expect(events).toEqual([]);
    });

    it("is reported as added with the first value in it", () => {
        const { g, events } = grid();
        down(g);
        type(g, 3, 0, "A");
        g.commitEdit();
        g.setCellValue(3, 1, 5);
        expect(told(events)).toEqual(["edit user | new1.name=A | +new1", "edit api | new1.score=5"]);
    });

    it("the same when the host writes the value itself, at once or later", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                if (e.columnKey === "name") e.row.name = e.value;
                return false;
            },
        });
        down(g);
        g.setCellValue(3, 0, "A");
        down(g);
        g.setCellValue(4, 1, 5);
        g.getRows()[4].score = 5; // later
        g.focusCell(0, 0);
        expect(g.getRows()).toHaveLength(5);
        expect(told(events)).toEqual(["edit api | new1.name=A | +new1", "addRows user | +new2"]);
    });

    it("is reported when a search hides it, because it stays", () => {
        const { g, events } = grid();
        down(g);
        g.setSearchString("Row");
        g.focusCell(0, 0);
        expect(g.getRows()).toHaveLength(4);
        expect(told(events)).toEqual(["addRows user | +new1"]);
    });
});

describe("host code in between", () => {
    it("gives a call from inside a callback an event of its own", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                if (e.value === "A") g.addRows([{ id: "a" }]);
            },
        });
        g.focusCell(0, 0);
        clipboard(g, "paste", "A\nB");
        expect(told(events)).toEqual(["addRows api | +a", "paste user | 1.name=A 2.name=B"]);
    });

    it("lets the listener change the data again", () => {
        const { g, events } = grid({
            onDataChange: (e) => {
                events.push(e);
                if (e.source === "user") g.setCellValueByKey(e.edits[0].rowKey, "score", 1);
            },
        });
        type(g, 0, 0, "A");
        g.commitEdit();
        expect(told(events)).toEqual(["edit user | 1.name=A", "edit api | 1.score=1"]);
    });

    it("still reports what was written before a callback threw", () => {
        const { g, events } = grid({
            onEdit: (e) => {
                if (e.value === "B") throw new Error("host");
            },
        });
        g.focusCell(0, 0);
        expect(() => g.pasteText("A\nB\nC")).toThrow("host");
        expect(told(events)).toEqual(["paste api | 1.name=A"]);
        g.setCellValue(2, 0, "C");
        expect(told(events)[1]).toBe("edit api | 3.name=C");
    });

    it("says nothing after destroy()", () => {
        const { g, events } = grid({ onEdit: (e) => void (e.value === "B" && g.destroy()) });
        g.focusCell(0, 0);
        g.pasteText("A\nB\nC");
        expect(events).toEqual([]);
    });

    it("can be given and taken away later", () => {
        const { g, events } = grid({ onDataChange: undefined });
        g.setCellValue(0, 0, "A");
        g.setOptions({ onDataChange: (e) => events.push(e) });
        g.setCellValue(0, 0, "B");
        g.setOptions({ onDataChange: undefined });
        g.setCellValue(0, 0, "C");
        expect(told(events)).toEqual(["edit api | 1.name=B"]);
    });
});

describe("the event says what the data holds when it is sent", () => {
    it("the value onEdit has written into a cell of the same paste since", () => {
        const { g, events } = grid({
            columns: [
                { key: "score", dataType: "number" },
                { key: "name" },
            ],
            onEdit: (e) => {
                if (e.columnKey === "name") g.setCellValueByKey(e.rowKey, "score", 50);
            },
        });
        g.focusCell(0, 0);
        g.pasteText("7\tA");
        expect(told(events)).toEqual(["edit api | 1.score=50", "paste api | 1.score=50 1.name=A"]);
        expect(events[1].edits[0].previousValue).toBe(10);
    });

    it("nothing about a cell that has its first value again", () => {
        const { g, events } = grid({
            columns: [
                { key: "score", dataType: "number" },
                { key: "name" },
            ],
            onEdit: (e) => {
                if (e.columnKey === "name") e.row.score = 10;
            },
        });
        g.focusCell(0, 0);
        g.pasteText("7\tA");
        expect(told(events)).toEqual(["paste api | 1.name=A"]);
    });

    it("row objects that were replaced after the last cell was written", () => {
        const { g, events } = grid({
            onFocusChange: () => {
                if (g?.getRows()[0].name === "A") {
                    g.setRows(g.getRows().map((r) => ({ ...r, name: "B" })));
                }
            },
        });
        g.focusCell(0, 0);
        g.pasteText("A\t1");
        expect(told(events)).toEqual(["paste api | 1.name=B 1.score=1"]);
        expect(events[0].edits[0].row).toBe(g.getRows()[0]);
    });

    it("the added rows in the order of the grid", () => {
        const { g, events } = grid({ rows: rows(1) });
        g.focusCell(0, 0);
        key(g, "ArrowDown");
        g.pasteText("x\ny\nz");
        expect(events[0].addedRows.map((r) => r.id)).toEqual(["new1", "new2", "new3"]);
    });

    it("the columns as onColumnsChange has left them", () => {
        const { g, events } = grid({
            onColumnsChange: (now) => {
                const next = now.filter((c) => c.key !== "b").map((c) => ({ ...c, width: 77 }));
                g.setColumns(next);
            },
        });
        g.addColumns([{ key: "a" }, { key: "b" }]);
        expect(events[0].addedColumns).toEqual([{ key: "a", width: 77 }]);
    });

    it("not a row or a column that was put back", () => {
        const all = rows();
        const { g, events } = grid({
            rows: all,
            onVisibleRowsChange: () => {
                if (g.getRows().length < 3) g.setRows(all.map((r) => ({ ...r })));
            },
            onColumnsChange: (now) => {
                if (now.length < 3) g.setColumns(columns());
            },
        });
        g.deleteRows(["2"]);
        g.deleteColumns(["score"]);
        expect(g.getRows()).toHaveLength(3);
        expect(events).toEqual([]);
    });
});

describe("onColumnsChange says who", () => {
    it("the user for a drag and a key, the host for its own calls", () => {
        const seen: Array<[ChangeSource, string]> = [];
        const { g } = grid({
            onColumnsChange: (c, source) =>
                seen.push([source, c.map((x) => String(x.key)).join()]),
        });
        g.model.events.onColumnResize.send({ columnKey: "name", width: 90 });
        g.model.events.onColumnsReorder.send({ sourceKey: "name", targetKey: "score" });
        g.focusCell(0, 0);
        clipboard(g, "paste", "1\t2\t3\t4");
        g.setColumns(columns());
        g.setOptions({ columns: columns().slice(0, 2) });
        g.applyColumnState([{ key: "score" }, { key: "name" }]);
        g.addColumn();
        g.deleteColumns(["score"]);
        expect(seen).toEqual([
            ["user", "name,score,done"],
            ["user", "score,name,done"],
            ["user", "score,name,done,extra3"],
            ["api", "name,score,done"],
            ["api", "name,score"],
            ["api", "score,name"],
            ["api", "score,name,extra2"],
            ["api", "name,extra2"],
        ]);
    });

    it("the host for a call from inside the user's change, and the user again after it", () => {
        const seen: ChangeSource[] = [];
        const { g } = grid({
            onColumnsChange: (c, source) => {
                seen.push(source);
                if (source === "user") g.setColumns(c.map((x) => ({ ...x, width: 100 })));
            },
        });
        g.model.events.onColumnResize.send({ columnKey: "name", width: 90 });
        g.model.events.onColumnResize.send({ columnKey: "name", width: 95 });
        expect(seen).toEqual(["user", "api", "user", "api"]);
    });
});
