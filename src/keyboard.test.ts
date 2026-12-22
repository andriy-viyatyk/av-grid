// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { AVGrid } from "./AVGrid";
import type { AVGridOptions } from "./options";
import type { AddRowsEvent, DeleteRowsEvent } from "./types";

/**
 * What the grid does with keys that are not its own, or not at the moment: Tab where there is no
 * next cell, a key that belongs to an input method, Cmd on a Mac. And what a screen reader is told.
 *
 * happy-dom moves no focus on Tab and composes no text, so the tests look at what decides it:
 * whether the key was prevented, and where the focus is. What a browser does with that has been
 * checked in one.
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
    id: string;
    a: string;
    b: string;
}

const rows = (count: number): Row[] =>
    Array.from({ length: count }, (_, i) => ({ id: `r${i}`, a: `a${i}`, b: `b${i}` }));

const grids: AVGrid<any>[] = [];

function grid(count = 3, extra: Partial<AVGridOptions<Row>> = {}): AVGrid<Row> {
    const host = document.createElement("div");
    document.body.append(host);
    const g = withLayout(() =>
        AVGrid.create<Row>(host, {
            rows: rows(count),
            columns: [
                { key: "a", width: 100 },
                { key: "b", width: 100 },
            ],
            editable: true,
            ...extra,
        }),
    );
    grids.push(g);
    g.focus();
    return g;
}

afterEach(() => {
    grids.splice(0).forEach((g) => g.destroy());
    document.body.innerHTML = "";
});

const settle = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Press a key where the focus is, and give the event back. */
function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const e = new KeyboardEvent("keydown", {
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        bubbles: true,
        cancelable: true,
        ...init,
    });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
}

const cell = (g: AVGrid<Row>): [number, number] | undefined => {
    const at = g.getFocus()?.selection;
    return at && [at.rowEnd, at.colEnd];
};

const editor = (g: AVGrid<any>): HTMLInputElement =>
    g.element.querySelector<HTMLInputElement>('input[data-type="cell-editor"], .avg-cell-select-input')!;

const type = (input: HTMLInputElement, text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("Tab at the ends of the grid", () => {
    it("is left to the browser in the last cell, and not before", () => {
        const g = grid(2);
        g.focusCell(1, 0);
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([1, 1]);

        const outer = vi.fn();
        document.body.addEventListener("keydown", outer, { once: true });
        expect(press("Tab").defaultPrevented).toBe(false);
        expect(cell(g)).toEqual([1, 1]);
        // A dialog around the grid keeps the focus inside itself, so it has to hear the key.
        expect(outer).toHaveBeenCalledOnce();
    });

    it("is left to the browser with Shift in the first cell, and not before", () => {
        const g = grid(2);
        g.focusCell(0, 1);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
        expect(cell(g)).toEqual([0, 0]);
    });

    it("counts the first data column as first, not the checkbox", () => {
        const g = grid(2, { selectColumn: true });
        g.focusCell(0, 1);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
    });

    it("enters a grid with nothing focused, and Shift+Tab passes it", () => {
        const g = grid(2);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
        expect(cell(g)).toBeUndefined();
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([0, 0]);
    });

    it("commits an editor in the last cell on the way out", async () => {
        const g = grid(2);
        g.focusCell(1, 1);
        press("x");
        await settle();
        expect(press("Tab").defaultPrevented).toBe(false);
        expect(g.getRows()[1].b).toBe("x");
        // The browser goes on from here.
        expect(document.activeElement).toBe(g.element);
    });

    it("does the same for the options editor and for one the column brings", async () => {
        const g = grid(1, {
            columns: [
                { key: "a", editor: () => document.createElement("input") },
                { key: "b", options: ["b0", "z"] },
            ],
        });
        g.focusCell(0, 1);
        press("z");
        await settle();
        expect(press("Tab").defaultPrevented).toBe(false);
        expect(g.getRows()[0].b).toBe("z");

        g.focusCell(0, 0);
        press("Enter");
        await settle();
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
        expect(editor(g)).toBeNull();
    });

    it("goes round with tabWraps", () => {
        const g = grid(2, { tabWraps: true });
        g.focusCell(1, 1);
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([1, 0]);
        g.focusCell(0, 0);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([0, 1]);

        g.setOptions({ tabWraps: undefined });
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(true);
        expect(press("Tab", { shiftKey: true }).defaultPrevented).toBe(false);
    });

    it("leaves Ctrl+Tab alone, in the editor too", async () => {
        const g = grid(2);
        g.focusCell(0, 0);
        const outer = vi.fn();
        document.body.addEventListener("keydown", outer);
        expect(press("Tab", { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(cell(g)).toEqual([0, 0]);

        press("Enter");
        await settle();
        expect(press("Tab", { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(editor(g)).not.toBeNull();
        expect(outer.mock.calls.filter(([e]) => e.key === "Tab")).toHaveLength(2);
        document.body.removeEventListener("keydown", outer);
    });
});

describe("Tab on a grid that can grow", () => {
    const recorded = (count = 1, extra: Partial<AVGridOptions<Row>> = {}) => {
        const seen: string[] = [];
        const g = grid(count, {
            canAddRows: true,
            onAddRows: (e: AddRowsEvent) => void seen.push(`add ${e.provisional}`),
            onDeleteRows: (e: DeleteRowsEvent) => void seen.push(`delete ${e.provisional}`),
            ...extra,
        });
        return { g, seen };
    };

    it("adds a row, and leaves from the end of a row nothing was typed into", () => {
        const { g, seen } = recorded();
        g.focusCell(0, 1);
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([1, 0]);
        press("Tab");
        expect(press("Tab").defaultPrevented).toBe(false);
        // The blank row does not stay behind.
        expect(g.getRows()).toHaveLength(1);
        expect(seen).toEqual(["add true", "delete true"]);
    });

    it("goes on adding while every row is filled in", async () => {
        const { g, seen } = recorded();
        g.focusCell(0, 1);
        for (let row = 1; row <= 3; row++) {
            press("Tab");
            expect(cell(g)).toEqual([row, 0]);
            press("x");
            await settle();
            press("Tab");
        }
        expect(g.getRows().map((r) => r.a)).toEqual(["a0", "x", "x", "x"]);
        expect(seen).toEqual(["add true", "add true", "add true"]);
    });

    it("goes on adding for a host that writes the values itself", async () => {
        const { g } = recorded(1, {
            onEdit: (e) => {
                (e.row as any)[e.columnKey] = e.value;
                return false;
            },
        });
        g.focusCell(0, 1);
        press("Tab");
        press("x");
        await settle();
        press("Tab");
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(cell(g)).toEqual([2, 0]);
        expect(g.getRows()).toHaveLength(3);
    });

    it("leaves when the host refuses the row", () => {
        const g = grid(1, { canAddRows: true, onAddRows: () => false });
        g.focusCell(0, 1);
        expect(press("Tab").defaultPrevented).toBe(false);
    });

    it("does not call a row provisional that the user asked for", () => {
        const { g, seen } = recorded(1, { canDeleteRows: true });
        g.focusCell(0, 0);
        press("Insert", { ctrlKey: true });
        press("Delete", { ctrlKey: true });
        expect(seen).toEqual(["add undefined", "delete undefined"]);
    });
});

describe("a key that belongs to an input method", () => {
    /** What Chromium and Safari on a Mac send while a candidate is chosen. */
    const composing: KeyboardEventInit = { isComposing: true, keyCode: 229 } as KeyboardEventInit;
    /** Safari sends the accepting Enter after the composition has ended. */
    const late: KeyboardEventInit = { keyCode: 229 } as KeyboardEventInit;

    it.each([
        ["Enter", composing],
        ["Enter", late],
        ["Tab", composing],
        ["Escape", composing],
        ["ArrowDown", composing],
    ])("%s does not end the edit", async (key, init) => {
        const g = grid();
        g.focusCell(0, 0);
        press("Enter");
        await settle();
        type(editor(g), "に");
        expect(press(key, init).defaultPrevented).toBe(false);
        expect(editor(g)?.value).toBe("に");
        expect(g.getRows()[0].a).toBe("a0");
        expect(cell(g)).toEqual([0, 0]);
    });

    it.each(["Tab", "Escape"])("%s does not end the edit in a column's own editor", async (key) => {
        const input = document.createElement("input");
        const g = grid(3, { columns: [{ key: "a", editor: () => input }, { key: "b" }] });
        g.focusCell(0, 0);
        press("Enter");
        await settle();
        press(key, composing);
        expect(input.isConnected).toBe(true);
    });

    it("opens an empty editor on the focused cell, before the text comes", async () => {
        const g = grid();
        g.focusCell(0, 0);
        const e = press("Process", { ...late, code: "KeyN" });
        // The key is on its way to the input method.
        expect(e.defaultPrevented).toBe(false);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(document.activeElement).toBe(editor(g));
        expect(editor(g).value).toBe("");
    });

    it("writes nothing when no text comes", async () => {
        const g = grid();
        const onEdit = vi.fn();
        g.setOptions({ onEdit });
        g.focusCell(0, 0);
        press("Process", { ...late, code: "KeyN" });
        await settle();
        g.focusCell(1, 1);
        expect(onEdit).not.toHaveBeenCalled();
        expect(g.getRows()[0].a).toBe("a0");
    });

    it("opens nothing for a key that types nothing, or on a boolean", async () => {
        const g = grid(1, { columns: [{ key: "a", dataType: "boolean" }, { key: "b" }] });
        g.focusCell(0, 0);
        press("Process", { ...late, code: "KeyN" });
        g.focusCell(0, 1);
        press("Process", { ...late, code: "KanaMode" });
        press("Process", { ...late, code: "KeyN", ctrlKey: true });
        await settle();
        expect(editor(g)).toBeNull();
    });
});

describe("an editor whose row moves", () => {
    it("keeps the focus when its row goes to a cell that is new on screen", async () => {
        const g = grid(2);
        g.focusCell(1, 0);
        press("x");
        await settle();
        const input = editor(g);
        expect(document.activeElement).toBe(input);

        g.setRows([{ id: "new", a: "n", b: "n" }, ...g.getRows()]);
        await settle();
        expect(input.closest("[data-row]")?.getAttribute("data-row")).toBe("2");
        expect(document.activeElement).toBe(input);
        press("Enter");
        expect(g.getRows()[2].a).toBe("x");
    });

    it("is moved without being taken out of the document, where the browser can", async () => {
        const moveBefore = vi.fn(function (this: Element, el: Element) {
            expect(this.isConnected && el.isConnected).toBe(true);
            this.appendChild(el);
        });
        (Element.prototype as any).moveBefore = moveBefore;
        try {
            // Down, up, and to a cell that is not there yet.
            for (const change of [
                (r: readonly Row[]) => [{ id: "new", a: "n", b: "n" }, ...r],
                (r: readonly Row[]) => r.slice(1),
            ]) {
                const g = grid(3);
                g.focusCell(2, 0);
                press("Enter");
                await settle();
                const input = editor(g);
                const appended = vi.spyOn(HTMLElement.prototype, "appendChild");
                g.setRows(change(g.getRows()));
                await settle();
                const direct = appended.mock.calls.filter(([el]) => el === input).length;
                appended.mockRestore();
                // Every appendChild of the editor came from inside `moveBefore`.
                expect(direct).toBe(moveBefore.mock.calls.filter(([el]) => el === input).length);
                expect(direct).toBeGreaterThan(0);
                expect(document.activeElement).toBe(input);
            }
        } finally {
            delete (Element.prototype as any).moveBefore;
        }
    });
});

describe("Cmd on a Mac", () => {
    const cmd = { metaKey: true };

    it("selects everything", () => {
        const g = grid(3);
        g.focusCell(0, 0);
        expect(press("a", cmd).defaultPrevented).toBe(true);
        expect(g.getSelection()?.rowRange).toEqual([0, 2]);
        expect(g.getSelection()?.colRange).toEqual([0, 1]);
    });

    it("inserts and deletes rows, and does not clear cells instead", () => {
        const g = grid(3, { canAddRows: true, canDeleteRows: true });
        g.focusCell(1, 0);
        press("Insert", cmd);
        expect(g.getRows()).toHaveLength(4);
        press("Delete", cmd);
        expect(g.getRows()).toHaveLength(3);
        expect(g.getRows().map((r) => r.a)).toEqual(["a0", "a1", "a2"]);
    });

    it("goes to the ends", () => {
        const g = grid(3);
        g.focusCell(0, 0);
        press("End", cmd);
        expect(cell(g)).toEqual([2, 1]);
        press("ArrowLeft", cmd);
        expect(cell(g)).toEqual([2, 0]);
    });

    it("copies with headers", () => {
        const g = grid(1);
        g.focusCell(0, 0);
        expect(press("c", { ...cmd, shiftKey: true }).defaultPrevented).toBe(true);
    });
});

describe("the focused cell, for a screen reader", () => {
    const active = (g: AVGrid<Row>): HTMLElement | null => {
        const id = g.element.getAttribute("aria-activedescendant");
        return id === null ? null : document.getElementById(id);
    };
    const withId = (g: AVGrid<Row>): number =>
        g.element.querySelectorAll('[data-type$="-cell"][id]').length;

    it("is named by the root, and only it has an id", async () => {
        const g = grid();
        await settle();
        expect(g.element.hasAttribute("aria-activedescendant")).toBe(false);
        g.focusCell(1, 0);
        await settle();
        expect(active(g)?.textContent).toBe("a1");
        press("ArrowRight");
        await settle();
        expect(active(g)?.textContent).toBe("b1");
        expect(withId(g)).toBe(1);
    });

    it("has another id in every cell, so that a move is heard", async () => {
        const g = grid();
        g.focusCell(0, 0);
        await settle();
        const before = g.element.getAttribute("aria-activedescendant");
        g.focusCell(1, 0);
        await settle();
        expect(g.element.getAttribute("aria-activedescendant")).not.toBe(before);
    });

    it("is not named while it is scrolled out of view, and is again when it is back", async () => {
        const g = grid(1000);
        g.focusCell(1, 0);
        await settle();
        g.render.container.scrollTop = 12000;
        g.render.model.onScroll();
        await settle();
        expect(g.element.hasAttribute("aria-activedescendant")).toBe(false);
        expect(withId(g)).toBe(0);
        g.render.container.scrollTop = 0;
        g.render.model.onScroll();
        await settle();
        expect(active(g)?.textContent).toBe("a1");
    });

    it("leaves nothing behind when the rows or the focus go", async () => {
        const g = grid(3, { footerRows: [{ id: "f", a: "total", b: "" }] });
        g.focusCell(2, 0);
        await settle();
        g.setRows(g.getRows().slice(0, 2));
        await settle();
        expect(active(g)?.textContent).toBe("a1");
        expect(withId(g)).toBe(1);
        g.clearFocus();
        await settle();
        expect(g.element.hasAttribute("aria-activedescendant")).toBe(false);
        expect(withId(g)).toBe(0);
    });

    it("tells two grids on a page apart", async () => {
        const [one, two] = [grid(), grid()];
        one.focusCell(0, 0);
        two.focusCell(0, 0);
        await settle();
        expect(one.element.getAttribute("aria-activedescendant")).not.toBe(
            two.element.getAttribute("aria-activedescendant"),
        );
    });

    it("keeps the browser's focus on the root after a press on a header", () => {
        const g = grid();
        g.render.container.focus();
        expect(document.activeElement).toBe(g.element);
    });
});
