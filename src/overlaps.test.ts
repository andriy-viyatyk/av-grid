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
