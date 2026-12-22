// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "../AVGrid";
import type { AVGridOptions } from "../options";
import type { RerenderInfo } from "av-render-grid";
import { GRID_CLIPBOARD_TYPE } from "../clipboardTable";
import type { Column } from "../types";

/**
 * Clipboard copy, cut and paste.
 *
 * The claim this file has to make good on is a round trip: text the grid copies must come back
 * into the same cells when pasted, *including* a value containing a tab, a newline or a quote —
 * which is the whole reason the clipboard format is quoted CSV rather than raw joins.
 *
 * happy-dom has no real clipboard, so the two ends are tested where they are actually
 * reachable: `selectionText` produces the string, `pasteText` consumes one, and the native
 * `copy`/`cut`/`paste` events are dispatched with a hand-built `clipboardData`. Whether Excel
 * agrees is a question for a real browser and is checked on the board.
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
    note: string;
}

function rows(count: number): Row[] {
    return Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        name: `Row ${i + 1}`,
        score: (i + 1) * 10,
        note: `note ${i + 1}`,
    }));
}

const grids: AVGrid<any>[] = [];

/** Columns: 0 name, 1 score (number), 2 note, 3 id (readonly). */
function grid(count = 10, extra: Partial<AVGridOptions<Row>> = {}): AVGrid<Row> {
    const host = document.createElement("div");
    document.body.append(host);
    const g = withLayout(() =>
        AVGrid.create<Row>(host, {
            rows: rows(count),
            columns: [
                { key: "name", name: "Name", width: 120 },
                { key: "score", name: "Score", width: 80, dataType: "number" },
                { key: "note", name: "Note", width: 140 },
                { key: "id", name: "ID", width: 60, readonly: true },
            ],
            getRowKey: (r) => String(r.id),
            editable: true,
            ...extra,
        }),
    );
    grids.push(g);
    return g;
}

/**
 * A clipboard event with a working `clipboardData`. happy-dom supplies neither `ClipboardEvent`
 * nor `DataTransfer`, and the two methods the grid uses are the whole interface.
 */
function clipboardEvent(
    type: "copy" | "cut" | "paste",
    text?: string,
    values?: string,
): ClipboardEvent & { written: Map<string, string> } {
    const written = new Map<string, string>();
    if (text !== undefined) written.set("text/plain", text);
    if (values !== undefined) written.set(GRID_CLIPBOARD_TYPE, values);

    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(e, {
        clipboardData: {
            value: {
                setData: (format: string, value: string) => {
                    written.set(format, value);
                },
                getData: (format: string) => written.get(format) ?? "",
            },
        },
        written: { value: written },
    });
    return e as ClipboardEvent & { written: Map<string, string> };
}

function captureDirty(g: AVGrid<Row>, fn: () => void): RerenderInfo[] {
    const captured: RerenderInfo[] = [];
    const spy = vi
        .spyOn(g.render.model, "update")
        .mockImplementation((info?: RerenderInfo) => {
            captured.push(info ?? {});
        });
    try {
        fn();
    } finally {
        spy.mockRestore();
    }
    return captured;
}

afterEach(() => {
    while (grids.length) grids.pop()?.destroy();
    document.body.textContent = "";
});

describe("copying", () => {
    it("copies one cell as its bare text, with no quoting or newline", () => {
        const g = grid();
        g.focusCell(2, 0);
        expect(g.getSelectionText()).toBe("Row 3");
    });

    it("copies a range as tab-separated rows", () => {
        const g = grid();
        g.selectRange(0, 0, 1, 1);
        expect(g.getSelectionText()).toBe("Row 1\t10\nRow 2\t20\n");
    });

    it("adds the column names on request", () => {
        const g = grid();
        g.selectRange(0, 0, 1, 1);
        expect(g.getSelectionText("copyWithHeaders")).toBe(
            "Name\tScore\nRow 1\t10\nRow 2\t20\n",
        );
    });

    it("quotes a value containing a tab, a newline or a quote", () => {
        const g = grid();
        g.getRows()[0].note = 'a\tb\nc"d';
        g.selectRange(0, 2, 1, 2);
        expect(g.getSelectionText()).toBe('"a\tb\nc""d"\nnote 2\n');
    });

    it("copies the displayed value, not the raw one", () => {
        const g = grid(3, {
            columns: [
                {
                    key: "score",
                    name: "Score",
                    formatValue: (_c, r) => `${r.score}%`,
                },
            ],
        });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("10%\n20%\n");
    });

    it("copies what a computed column shows, not the property it does not have", () => {
        const g = grid(3, {
            columns: [
                { key: "name", name: "Name", width: 100 },
                {
                    key: "full",
                    name: "Full",
                    width: 160,
                    readonly: true,
                    // No row has a `full` property; the cell exists only in the renderer.
                    render: (c) => `${c.row.name} (${c.row.score})`,
                },
            ],
        });
        g.selectRange(0, 0, 1, 1);
        expect(g.getSelectionText()).toBe(
            "Row 1\tRow 1 (10)\nRow 2\tRow 2 (20)\n",
        );
    });

    it("copies a rendered cell as text, not as markup", () => {
        const g = grid(3, {
            columns: [
                {
                    key: "name",
                    name: "Name",
                    width: 100,
                    render: (c) => `<b>${c.value}</b>`,
                },
            ],
        });
        g.focusCell(0, 0);
        expect(g.getSelectionText()).toBe("Row 1");

        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("Row 1\nRow 2\n");
    });

    it("copies an element renderer's text content", () => {
        const g = grid(3, {
            columns: [
                {
                    key: "name",
                    name: "Name",
                    width: 100,
                    render: (c) => {
                        const el = document.createElement("span");
                        el.textContent = `[${c.value}]`;
                        return el;
                    },
                },
            ],
        });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("[Row 1]\n[Row 2]\n");
    });

    // The one place copy and the screen disagree: on screen `render` wins, in a copy
    // `formatValue` does. See *Which hook feeds what* in docs/api.md.
    it("lets formatValue win over render, unlike the cell", () => {
        const g = grid(3, {
            columns: [
                {
                    key: "score",
                    name: "Score",
                    width: 100,
                    formatValue: (_c, r) => `${r.score}%`,
                    render: (c) => `<i>${c.value}</i>`,
                },
            ],
        });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("10%\n20%\n");
    });

    it("keeps two columns that share a name as two columns", () => {
        const g = grid(3, {
            columns: [
                { key: "name", name: "Label", width: 100 },
                { key: "note", name: "Label", width: 100 },
            ],
        });
        g.selectRange(0, 0, 0, 1);
        expect(g.getSelectionText("copyWithHeaders")).toBe(
            "Label\tLabel\nRow 1\tnote 1\n",
        );
    });

    it("leaves the checkbox column out", () => {
        const g = grid(3, { selectColumn: true });
        // ctrl+A selects every column, the grid's own included.
        g.element.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, code: "KeyA", ctrlKey: true }),
        );
        expect(g.getSelectionText()).toBe(
            "Row 1\t10\tnote 1\t1\nRow 2\t20\tnote 2\t2\nRow 3\t30\tnote 3\t3\n",
        );
    });

    it("copies as JSON, keyed by column key", () => {
        const g = grid();
        g.selectRange(0, 0, 0, 1);
        expect(JSON.parse(g.getSelectionText("copyAsJson"))).toEqual([
            { name: "Row 1", score: 10 },
        ]);
    });

    it("copies as an HTML table, escaping the values", () => {
        const g = grid();
        g.getRows()[0].note = "<b>&</b>";
        g.selectRange(0, 2, 0, 2);
        const html = g.model.models.copyPaste.selectionHtml();
        expect(html).toContain("<table");
        expect(html).toContain("&lt;b&gt;&amp;&lt;/b&gt;");
    });

    it("returns nothing when nothing is selected", () => {
        const g = grid();
        expect(g.getSelectionText()).toBe("");
    });
});

/**
 * The precedence table in `docs/api.md`, walked top to bottom:
 * `copyValue` → `formatValue` → `displayFormat` → text of `render` → `row[key]`.
 *
 * Each test removes the winner and asserts the next rung down, so the ladder is covered as a
 * ladder rather than as five unrelated cases — the table and the code cannot drift apart without
 * one of these failing.
 */
describe("what a cell copies, in order", () => {
    /**
     * One column over `note`, whose value is replaced with a `Date` so `displayFormat` has
     * something to format and the raw property has something to fall back to. `note` rather than
     * a new key because a column whose key no row has is only legal when it is computed.
     */
    function dateGrid(extra: Record<string, any>): AVGrid<Row> {
        const g = grid(2, {
            columns: [{ key: "note", name: "When", width: 120, ...extra }],
        });
        g.getRows().forEach((r, i) => {
            (r as any).note = new Date(Date.UTC(2026, 0, i + 1));
        });
        return g;
    }

    it("1. copyValue wins over every other hook", () => {
        const g = dateGrid({
            copyValue: (c: any) => `copy:${c.row.id}`,
            formatValue: (_c: any, r: any) => `format:${r.id}`,
            displayFormat: "date",
            render: () => "<b>rendered</b>",
        });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("copy:1\ncopy:2\n");
    });

    it("2. formatValue wins once copyValue is gone", () => {
        const g = dateGrid({
            formatValue: (_c: any, r: any) => `format:${r.id}`,
            displayFormat: "date",
            render: () => "<b>rendered</b>",
        });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("format:1\nformat:2\n");
    });

    it("3. displayFormat wins over render", () => {
        const g = dateGrid({ displayFormat: "date", render: () => "<b>rendered</b>" });
        g.selectRange(0, 0, 1, 0);
        const expected = g
            .getRows()
            .map((r) => (r as any).note.toLocaleDateString())
            .join("\n");
        expect(g.getSelectionText()).toBe(`${expected}\n`);
    });

    it("4. render's text wins over the raw property", () => {
        const g = dateGrid({ render: (c: any) => `<b>${c.row.id}!</b>` });
        g.selectRange(0, 0, 1, 0);
        expect(g.getSelectionText()).toBe("1!\n2!\n");
    });

    it("5. the raw property, when nothing is set", () => {
        const g = dateGrid({});
        g.selectRange(0, 0, 1, 0);
        // As the cells read, which is also how a spreadsheet of the same user reads a date.
        const shown = g.getRows().map((r) => (r as any).note.toLocaleString());
        expect(g.getSelectionText()).toBe(`${shown.join("\n")}\n`);
    });

    it("hands copyValue the same CellContext a renderer gets", () => {
        const seen: any[] = [];
        const g = grid(3, {
            columns: [
                { key: "name", name: "Name", width: 100 },
                {
                    key: "score",
                    name: "Score",
                    width: 80,
                    copyValue: (c) => {
                        seen.push(c);
                        return c.value;
                    },
                },
            ],
        });
        g.selectRange(1, 1, 1, 1);
        expect(g.getSelectionText()).toBe("20");
        expect(seen).toHaveLength(1);
        expect(seen[0]).toMatchObject({
            value: 20,
            rowIndex: 1,
            colIndex: 1,
            rowKey: "2",
        });
        expect(seen[0].row).toBe(g.getRows()[1]);
        expect(seen[0].column.key).toBe("score");
    });

    it("keeps a copyValue's type through copyAsJson", () => {
        const g = grid(2, {
            columns: [
                {
                    key: "score",
                    name: "Score",
                    width: 80,
                    render: (c) => `<span class="bar" style="width:${c.value}px"></span>`,
                    copyValue: (c) => c.value,
                },
            ],
        });
        g.selectRange(0, 0, 1, 0);
        expect(JSON.parse(g.getSelectionText("copyAsJson"))).toEqual([
            { score: 10 },
            { score: 20 },
        ]);
    });

    it("is used by every copy path, not just ctrl+C", () => {
        const g = grid(2, {
            columns: [
                { key: "name", name: "Name", width: 100 },
                {
                    key: "score",
                    name: "Score",
                    width: 80,
                    render: () => `<span class="dot"></span>`,
                    copyValue: (c) => `#${c.value}`,
                },
            ],
        });
        g.selectRange(0, 0, 0, 1);

        expect(g.getSelectionText()).toBe("Row 1\t#10\n");
        expect(g.getSelectionText("copyWithHeaders")).toBe(
            "Name\tScore\nRow 1\t#10\n",
        );
        expect(g.model.models.copyPaste.selectionHtml()).toContain("#10");

        const e = clipboardEvent("copy");
        g.element.dispatchEvent(e);
        expect(e.written.get("text/plain")).toBe("Row 1\t#10\n");

        const cut = clipboardEvent("cut");
        g.element.dispatchEvent(cut);
        expect(cut.written.get("text/plain")).toBe("Row 1\t#10\n");
    });

    it("copies one cell as the bare copyValue", () => {
        const g = grid(2, {
            columns: [
                {
                    key: "score",
                    name: "Score",
                    width: 80,
                    copyValue: () => 'has\ta tab',
                },
            ],
        });
        g.focusCell(0, 0);
        // The single-cell rule is about the *shape* of the copy, so it applies to a
        // `copyValue` exactly as to a raw one: no quoting, no trailing newline.
        expect(g.getSelectionText()).toBe("has\ta tab");
    });
});

describe("the native clipboard events", () => {
    it("fills a copy event and takes it over", () => {
        const g = grid();
        g.selectRange(0, 0, 1, 1);

        const e = clipboardEvent("copy");
        g.element.dispatchEvent(e);

        expect(e.written.get("text/plain")).toBe("Row 1\t10\nRow 2\t20\n");
        expect(e.defaultPrevented).toBe(true);
    });

    it("leaves a copy event alone when nothing is selected", () => {
        const g = grid();
        const e = clipboardEvent("copy");
        g.element.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
    });

    it("ignores a copy raised inside the cell editor", async () => {
        const g = grid();
        g.focusCell(0, 0);
        g.startEdit(0, 0);
        g.render.model.updateRenderInfo();
        await new Promise((r) => requestAnimationFrame(r));

        const input = g.element.querySelector('input[data-type="cell-editor"]');
        expect(input).not.toBeNull();

        const e = clipboardEvent("copy");
        input!.dispatchEvent(e);
        // The text selected inside the input is the browser's to copy, not the grid's.
        expect(e.written.size).toBe(0);
        expect(e.defaultPrevented).toBe(false);
    });

    it("pastes from a paste event", () => {
        const g = grid();
        g.selectRange(0, 0, 1, 1);
        g.element.dispatchEvent(clipboardEvent("paste", "Ada\t36\nGrace\t45\n"));

        expect(g.getRows()[0].name).toBe("Ada");
        expect(g.getRows()[0].score).toBe(36);
        expect(g.getRows()[1].name).toBe("Grace");
        expect(g.getRows()[1].score).toBe(45);
    });

    it("cuts: copies, then clears the cells", () => {
        const g = grid();
        g.selectRange(0, 0, 0, 0);

        const e = clipboardEvent("cut");
        g.element.dispatchEvent(e);

        expect(e.written.get("text/plain")).toBe("Row 1");
        expect(g.getRows()[0].name).toBe(undefined);
    });

    it("does nothing at all when the clipboard is disabled", () => {
        const g = grid(10, { disableClipboard: true });
        g.selectRange(0, 0, 1, 1);

        const copy = clipboardEvent("copy");
        g.element.dispatchEvent(copy);
        expect(copy.defaultPrevented).toBe(false);

        g.element.dispatchEvent(clipboardEvent("paste", "Ada\t36\n"));
        expect(g.getRows()[0].name).toBe("Row 1");
    });
});

describe("pasting", () => {
    it("expands a single selected cell to fit, and selects what landed", () => {
        const g = grid();
        g.focusCell(1, 0);
        expect(g.pasteText("Ada\t36\nGrace\t45\n")).toBe(true);

        expect(g.getRows()[1].name).toBe("Ada");
        expect(g.getRows()[2].score).toBe(45);
        expect(g.getSelection()?.rowRange).toEqual([1, 2]);
        expect(g.getSelection()?.colRange).toEqual([0, 1]);
    });

    it("clamps an expansion to the rows that exist", () => {
        const g = grid(3);
        g.focusCell(2, 0);
        g.pasteText("a\nb\nc\n");

        expect(g.getRows()[2].name).toBe("a");
        expect(g.getVisibleRows()).toHaveLength(3);
    });

    it("repeats a small clipboard across a larger selection", () => {
        const g = grid();
        g.selectRange(0, 0, 2, 0);
        g.pasteText("same");

        expect(g.getRows().slice(0, 3).map((r) => r.name)).toEqual([
            "same",
            "same",
            "same",
        ]);
    });

    it("skips a readonly column and writes the rest", () => {
        const g = grid();
        // Columns 2 and 3 — note, then the readonly id.
        g.selectRange(0, 2, 0, 3);
        g.pasteText("hello\t999");

        expect(g.getRows()[0].note).toBe("hello");
        expect(g.getRows()[0].id).toBe(1);
    });

    it("drops the field aimed at a readonly computed column, and keeps the rest aligned", () => {
        const g = grid(5, {
            columns: [
                { key: "name", name: "Name", width: 100 },
                {
                    key: "full",
                    name: "Full",
                    width: 160,
                    readonly: true,
                    render: (c) => `${c.row.name} (${c.row.note})`,
                },
                { key: "note", name: "Note", width: 100 },
            ],
        });

        // Copy a row across all three columns, computed one included…
        g.selectRange(0, 0, 0, 2);
        const copied = g.getSelectionText();
        expect(copied).toBe("Row 1\tRow 1 (note 1)\tnote 1\n");

        // …and paste it onto the next row. The middle field has nowhere to go.
        g.focusCell(1, 0);
        g.pasteText(copied);

        expect(g.getRows()[1].name).toBe("Row 1");
        expect(g.getRows()[1].note).toBe("note 1");
        expect("full" in (g.getRows()[1] as any)).toBe(false);
        // The computed cell still recomputes from the two columns that did change.
        expect(g.getSelectionText()).toBe("Row 1\tRow 1 (note 1)\tnote 1\n");
    });

    it("runs each cell through validate and onEdit", () => {
        const edits: string[] = [];
        const g = grid(10, {
            onEdit: (e) => {
                edits.push(`${e.columnKey}:${e.value}`);
            },
        });
        g.selectRange(0, 0, 1, 1);
        g.pasteText("Ada\t36\nGrace\tnope\n");

        // "nope" is not a number, so the number column takes 0 rather than the string.
        expect(edits).toEqual([
            "name:Ada",
            "score:36",
            "name:Grace",
            "score:0",
        ]);
    });

    it("lets onEdit reject a cell without stopping the paste", () => {
        const g = grid(10, { onEdit: (e) => e.columnKey !== "score" });
        g.selectRange(0, 0, 0, 1);
        g.pasteText("Ada\t36");

        expect(g.getRows()[0].name).toBe("Ada");
        expect(g.getRows()[0].score).toBe(10);
    });

    it("marks the viewport once, not a cell per pasted row", () => {
        const g = grid(1000);
        g.selectRange(0, 0, 999, 1);

        const dirty = captureDirty(g, () => {
            g.pasteText("Ada\t36\n");
        });

        expect(dirty).toHaveLength(1);
        expect(dirty[0]).toEqual({ all: true });
    });

    it("keeps a blank cell in its row instead of moving the values below it up", () => {
        const g = grid(4);
        g.focusCell(0, 0);
        g.pasteText("a1\r\n\r\na3\r\n");

        expect(g.getRows().map((r) => r.name)).toEqual(["a1", "", "a3", "Row 4"]);
        expect(g.getSelection()?.rowRange).toEqual([0, 2]);
    });

    it("clears the cells when what was copied is blank", () => {
        const g = grid(3);
        g.focusCell(0, 0);
        g.pasteText("\t\n");

        expect(g.getRows().map((r) => [r.name, r.score])).toEqual([
            ["", 0],
            ["Row 2", 20],
            ["Row 3", 30],
        ]);
    });

    it("takes the width of the widest line, and blanks the rest of a short one", () => {
        const g = grid(3);
        g.focusCell(0, 0);
        // The first line is a blank row of a two-column copy that lost its tab on the way.
        g.pasteText("\nAda\t36\n");

        expect(g.getRows().map((r) => [r.name, r.score])).toEqual([
            ["", 0],
            ["Ada", 36],
            ["Row 3", 30],
        ]);
    });

    it("writes 0 for text that is not a number, and for a blank, in a number column", () => {
        const g = grid(3);
        g.selectRange(0, 1, 2, 1);
        g.pasteText("1,234\n\n7\n");
        expect(g.getRows().map((r) => r.score)).toEqual([0, 0, 7]);
    });

    it("lands beside the checkbox column, never on it", () => {
        const g = grid(3, { selectColumn: true });
        g.selectRange(0, 0, 0, 2);
        g.pasteText("Ada\t36\n");
        expect([g.getRows()[0].name, g.getRows()[0].score]).toEqual(["Ada", 36]);

        // The checkbox alone holds no value, so there is nothing to paste into.
        g.focusCell(1, 0);
        expect(g.pasteText("Grace")).toBe(false);
        expect(g.getRows()[1].name).toBe("Row 2");
    });

    it("does nothing without a selection", () => {
        const g = grid();
        expect(g.pasteText("Ada")).toBe(false);
    });

    it("does nothing on a grid that is not editable", () => {
        const g = grid(10, { editable: false });
        g.selectRange(0, 0, 0, 1);
        expect(g.pasteText("Ada\t36")).toBe(false);
        expect(g.getRows()[0].name).toBe("Row 1");
    });
});

describe("the round trip", () => {
    it("brings a value containing tabs, newlines and quotes back intact", () => {
        const g = grid();
        g.getRows()[0].note = 'has\ta tab\nand a newline and a "quote"';
        g.getRows()[1].note = "plain";
        g.refresh();

        g.selectRange(0, 2, 1, 2);
        const copied = g.getSelectionText();

        // Paste it four rows down, into the same column.
        g.focusCell(4, 2);
        expect(g.pasteText(copied)).toBe(true);

        expect(g.getRows()[4].note).toBe(g.getRows()[0].note);
        expect(g.getRows()[5].note).toBe("plain");
        expect(g.getSelection()?.rowRange).toEqual([4, 5]);
    });

    it("changes nothing when everything is copied and pasted onto itself", () => {
        const onEdit = vi.fn();
        const g = grid(3, { selectColumn: true, onEdit });
        g.element.dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, code: "KeyA", ctrlKey: true }),
        );
        // The checkbox column is not data, so the selection starts after it.
        expect(g.getSelection()?.colRange).toEqual([1, 4]);

        expect(g.pasteText(g.getSelectionText())).toBe(false);
        expect(onEdit).not.toHaveBeenCalled();
        expect(g.getRows()).toEqual(rows(3));
    });

    it("round-trips a whole multi-column block", () => {
        const g = grid();
        g.selectRange(0, 0, 2, 2);
        const copied = g.getSelectionText();

        g.focusCell(5, 0);
        g.pasteText(copied);

        expect(g.getRows().slice(5, 8).map((r) => [r.name, r.score, r.note])).toEqual([
            ["Row 1", 10, "note 1"],
            ["Row 2", 20, "note 2"],
            ["Row 3", 30, "note 3"],
        ]);
    });
});

describe("one form for a value, however many cells are copied", () => {
    const day = new Date(2026, 0, 2, 3, 4, 5);
    const odd = [{ v: day }, { v: { a: 1 } }, { v: [1, 2] }, { v: NaN }, { v: true }, { v: null }];
    const texts = [day.toLocaleString(), '{"a":1}', "[1,2]", "NaN", "true", ""];

    function oddGrid(): AVGrid<any> {
        return grid(0, { rows: odd as any, columns: [{ key: "v" } as any], getRowKey: undefined });
    }

    it("is the same for one cell, for a range and in the HTML table", () => {
        const g = oddGrid();
        texts.forEach((text, i) => {
            g.focusCell(i, 0);
            expect(g.getSelectionText()).toBe(text);
        });
        g.selectRange(0, 0, 2, 0);
        const quoted = texts.map((t) => (t.includes('"') ? `"${t.replace(/"/g, '""')}"` : t));
        expect(g.getSelectionText()).toBe(`${quoted.slice(0, 3).join("\n")}\n`);
        const cells = document.createElement("div");
        cells.innerHTML = g.model.models.copyPaste.selectionHtml();
        expect([...cells.querySelectorAll("tbody td")].map((td) => td.textContent)).toEqual(
            texts.slice(0, 3),
        );
    });

    it("does not let markup in a rendered cell load anything", () => {
        const g = grid(1, {
            columns: [{ key: "name", name: "Name", render: () => `<img src="x.png"><b>text</b>` }],
        });
        const created = vi.spyOn(document, "createElement");
        g.focusCell(0, 0);
        expect(g.getSelectionText()).toBe("text");
        // Parsed in an inert template, not in an element of this document.
        expect(created.mock.calls.map(([tag]) => tag)).toEqual(["template"]);
        created.mockRestore();
    });
});

/**
 * What the grid copied comes back as it was. The text loses it — a missing number is an empty text,
 * a date is a local spelling — so these go through the clipboard, not through `pasteText`.
 */
describe("copy and paste between grids", () => {
    const day = new Date(2026, 0, 2, 3, 4, 5);

    interface Mixed {
        id: string;
        amount: any;
        budget: any;
        due: any;
        until: any;
        note: any;
        info: any;
        name: any;
        done: any;
    }
    const first = (): Mixed => ({
        id: "first",
        amount: null,
        budget: 0.125,
        due: day,
        until: null,
        note: "a\nb",
        info: { tags: ["x"], at: day },
        name: "Ann",
        done: null,
    });
    const second = (): Mixed => ({
        id: "second",
        amount: 7,
        budget: 5,
        due: new Date(0),
        until: new Date(0),
        note: "old",
        info: "old",
        name: "Bob",
        done: true,
    });
    const third = (): Mixed => ({ ...second(), id: "third" });

    const COLUMNS: Column<Mixed>[] = [
        { key: "amount", dataType: "number" },
        { key: "budget", dataType: "number", formatValue: (_c, r) => `${r.budget * 100} %` },
        { key: "due", displayFormat: "date" },
        { key: "until", displayFormat: "date" },
        { key: "note" },
        { key: "info" },
        { key: "name", dataType: "string" },
        { key: "done", dataType: "boolean" },
        { key: "id", readonly: true },
    ];
    const col = (key: string) => COLUMNS.findIndex((c) => c.key === key);

    function mixed(columns = COLUMNS, extra: Record<string, any> = {}): AVGrid<Mixed> {
        return grid(0, {
            rows: [first(), second(), third()] as any,
            columns: columns as any,
            getRowKey: (r: any) => r.id,
            ...extra,
        }) as any;
    }

    /** ctrl+C on the selection, and ctrl+V on another cell, of this grid or of another one. */
    function copy(g: AVGrid<any>) {
        const e = clipboardEvent("copy");
        g.element.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(true);
        return e.written;
    }
    function paste(g: AVGrid<any>, from: Map<string, string>, text = from.get("text/plain")) {
        const e = clipboardEvent("paste", text, from.get(GRID_CLIPBOARD_TYPE));
        g.element.dispatchEvent(e);
        return e;
    }
    function copyCell(g: AVGrid<any>, row: number, from: string, to = from, toRow = 1): void {
        g.focusCell(row, col(from));
        const clipboard = copy(g);
        g.focusCell(toRow, col(to));
        paste(g, clipboard);
    }

    it("brings a whole row back exactly", () => {
        const onInvalidEdit = vi.fn();
        const g = mixed(COLUMNS, { onInvalidEdit });
        g.selectRange(0, 0, 0, COLUMNS.length - 1);
        const clipboard = copy(g);
        g.focusCell(1, 0);
        paste(g, clipboard);

        expect(g.getRows()[1]).toEqual({ ...first(), id: "second" });
        // The copied object, not a second reference to the one in the first row.
        expect(g.getRows()[1].info).not.toBe(g.getRows()[0].info);
        expect(g.getRows()[1].due).not.toBe(g.getRows()[0].due);
        expect(onInvalidEdit).not.toHaveBeenCalled();
    });

    it("keeps an empty number cell empty, where the same text from elsewhere writes 0", () => {
        const g = mixed();
        copyCell(g, 0, "amount");
        expect(g.getRows()[1].amount).toBeNull();

        g.focusCell(2, col("amount"));
        paste(g, new Map(), "\n");
        expect(g.getRows()[2].amount).toBe(0);
    });

    it("pastes one cell with a line break or a quote into one cell", () => {
        const g = mixed();
        copyCell(g, 0, "note");
        expect(g.getRows().map((r) => r.note)).toEqual(["a\nb", "a\nb", "old"]);

        g.getRows()[0].note = '"quoted"';
        copyCell(g, 0, "note", "name");
        expect(g.getRows()[1].name).toBe('"quoted"');
    });

    it("pastes the text of a value that cannot be carried", () => {
        class Money {
            constructor(readonly cents: number) {}
        }
        const g = mixed();
        g.getRows()[0].info = new Money(5);
        copyCell(g, 0, "info");
        expect(g.getRows()[1].info).toBe('{"cents":5}');
    });

    it("gives every pasted cell an object of its own", () => {
        const g = mixed();
        g.focusCell(0, col("info"));
        const clipboard = copy(g);
        g.selectRange(1, col("info"), 2, col("info"));
        paste(g, clipboard);
        const [source, a, b] = g.getRows();
        expect(a.info).toEqual(source.info);
        expect(a.info).not.toBe(b.info);
    });

    it("changes nothing, and reports nothing, when it is pasted onto itself", () => {
        const onEdit = vi.fn();
        const g = mixed(COLUMNS, { onEdit });
        g.selectRange(0, 0, 2, COLUMNS.length - 1);
        const e = paste(g, copy(g));
        expect(onEdit).not.toHaveBeenCalled();
        expect(g.getRows()).toEqual([first(), second(), third()]);
        // Still the grid's paste: the page must not take it for its own.
        expect(e.defaultPrevented).toBe(true);
    });

    describe("into another column", () => {
        it.each([
            ["a formatted number", "budget", "amount", 0.125],
            ["an empty number", "amount", "budget", null],
            ["a date", "due", "until", day],
            ["a date, as text", "due", "name", day.toLocaleDateString()],
            ["an empty cell", "amount", "note", null],
            ["an object, as text", "info", "name", JSON.stringify({ tags: ["x"], at: day })],
            ["a formatted number, as text", "budget", "note", "12.5 %"],
            ["text into a number", "name", "amount", 0],
            ["an empty checkbox", "done", "done", null],
            ["a date into a number, which its text is not", "due", "amount", 0],
        ])("brings %s", (_what, from, to, expected) => {
            const g = mixed();
            copyCell(g, 0, from, to);
            expect((g.getRows()[1] as any)[to]).toEqual(expected);
        });

        it("reads what a computed column shows, because its row holds nothing", () => {
            const columns = [
                { key: "total", formatValue: () => "120" },
                ...COLUMNS,
            ] as Column<Mixed>[];
            const g = mixed(columns);
            g.focusCell(0, 0);
            const clipboard = copy(g);
            g.focusCell(1, 1 + col("amount"));
            paste(g, clipboard);
            g.focusCell(1, 1 + col("note"));
            paste(g, clipboard);
            expect(g.getRows()[1]).toMatchObject({ amount: 120, note: "120" });
        });

        it("keeps a cell that holds a number a number", () => {
            const g = mixed([...COLUMNS]);
            g.getRows()[0].name = "12";
            g.getRows()[1].note = 5;
            copyCell(g, 0, "name", "note");
            expect(g.getRows()[1].note).toBe(12);
        });
    });

    it("never writes into a readonly column", () => {
        const g = mixed();
        copyCell(g, 0, "name", "id");
        expect(g.getRows()[1].id).toBe("second");
    });

    it("gives a validate the text, as every paste does", () => {
        const validate = vi.fn((_c: any, _r: any, value: any) => (value === "" ? null : Number(value)));
        const g = mixed(COLUMNS.map((c) => (c.key === "amount" ? { ...c, validate } : c)));
        copyCell(g, 0, "amount");
        copyCell(g, 1, "budget", "amount", 2);
        expect(validate.mock.calls.map((call) => call[2])).toEqual(["", "500 %"]);
        expect(g.getRows()[1].amount).toBeNull();
    });

    it("holds a value to the options of the column", () => {
        const onInvalidEdit = vi.fn();
        const columns = COLUMNS.map((c) => (c.key === "note" ? { ...c, options: [5, 6] } : c));
        const g = mixed(columns, { onInvalidEdit });
        g.getRows()[1].note = 6;
        g.getRows()[0].amount = 5;
        copyCell(g, 0, "amount", "note");
        expect(g.getRows()[1].note).toBe(5);

        copyCell(g, 1, "amount", "note");
        expect(g.getRows()[1].note).toBe(5);
        expect(onInvalidEdit).toHaveBeenCalledTimes(1);
        expect(onInvalidEdit.mock.calls[0][0]).toMatchObject({ value: "7", reason: "invalid" });
    });

    it("clears nothing from a cell that is empty, on a cut", () => {
        const onEdit = vi.fn();
        const g = mixed(COLUMNS, { onEdit });
        g.focusCell(0, col("until"));
        const e = clipboardEvent("cut");
        g.element.dispatchEvent(e);
        expect(e.written.get("text/plain")).toBe("\n");
        expect(onEdit).not.toHaveBeenCalled();
    });

    describe("only while the clipboard still holds that copy", () => {
        it("reads the text when it is another one", () => {
            const g = mixed();
            g.focusCell(0, col("amount"));
            const clipboard = copy(g);
            g.focusCell(1, col("amount"));
            // A `copy` listener of the page put its own text beside the grid's values.
            paste(g, clipboard, "33");
            expect(g.getRows()[1].amount).toBe(33);
        });

        it.each(["not json", "{}", '{"version":2}', "null", '{"version":1,"text":"1:84696446"}'])(
            "reads the text when the values are %j",
            (values) => {
                const g = mixed();
                g.focusCell(1, col("amount"));
                g.element.dispatchEvent(clipboardEvent("paste", "8", values));
                expect(g.getRows()[1].amount).toBe(8);
            },
        );

        it("does not mind the line endings of the system", () => {
            const g = mixed();
            g.selectRange(0, col("note"), 1, col("note"));
            const clipboard = copy(g);
            const text = clipboard.get("text/plain")!.replace(/\n/g, "\r\n");
            g.focusCell(1, col("note"));
            paste(g, clipboard, text);
            expect(g.getRows().map((r) => r.note)).toEqual(["a\nb", "a\nb", "old"]);
        });

        it("has no values for a copy with headers", () => {
            const g = mixed();
            g.selectRange(0, 0, 1, 1);
            const e = clipboardEvent("copy");
            g.model.models.copyPaste.writeToEvent(e, "copyWithHeaders");
            expect([...e.written.keys()]).toEqual(["text/plain"]);
        });
    });

    describe("through the async clipboard, which takes only text", () => {
        let system = "";
        const stub = () => {
            system = "";
            vi.stubGlobal("navigator", {
                clipboard: {
                    writeText: async (text: string) => void (system = text),
                    readText: async () => system,
                },
            });
        };
        afterEach(() => vi.unstubAllGlobals());

        it("remembers the values, for paste() and for ctrl+V", async () => {
            stub();
            const g = mixed();
            g.selectRange(0, col("amount"), 0, col("note"));
            expect(await g.copySelection()).toBe(true);

            g.focusCell(1, col("amount"));
            expect(await g.paste()).toBe(true);
            expect(g.getRows()[1]).toEqual({
                ...second(),
                amount: null,
                budget: 0.125,
                due: day,
                until: null,
                note: "a\nb",
            });

            g.focusCell(2, col("amount"));
            g.element.dispatchEvent(clipboardEvent("paste", system));
            expect(g.getRows()[2].amount).toBeNull();
        });

        it("forgets them when something else has been copied since", async () => {
            stub();
            const g = mixed();
            g.focusCell(0, col("budget"));
            await g.copySelection();
            system = "44";
            g.focusCell(1, col("budget"));
            await g.paste();
            expect(g.getRows()[1].budget).toBe(44);
        });

        it("remembers nothing when the copy did not succeed", async () => {
            stub();
            const g = mixed();
            g.focusCell(1, col("budget"));
            (navigator.clipboard as any).writeText = async () => {
                throw new Error("denied");
            };
            document.execCommand = () => false;
            expect(await g.copySelection()).toBe(false);
            system = "500 %";
            g.focusCell(0, col("budget"));
            await g.paste();
            expect(g.getRows()[0].budget).toBe(0);
        });

        it("forgets them when a later copy carries its own, or has none", async () => {
            stub();
            const g = mixed();
            for (const later of [
                async () => void copy(g),
                async () => void (await g.copySelection("copyAsJson")),
            ]) {
                g.focusCell(1, col("budget"));
                await g.copySelection();
                await later();
                g.focusCell(0, col("budget"));
                g.element.dispatchEvent(clipboardEvent("paste", "500 %"));
                expect(g.getRows()[0].budget).toBe(0);
            }
        });

        it("replaces what was on the clipboard when the copied cell is blank", async () => {
            stub();
            system = "a password";
            const g = mixed();
            g.focusCell(0, col("until"));
            expect(await g.copySelection()).toBe(true);
            g.focusCell(1, col("until"));
            await g.paste();
            expect(g.getRows()[1].until).toBeNull();
        });
    });
});
