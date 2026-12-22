// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { AVGrid } from "../AVGrid";
import type { AVGridOptions } from "../options";
import { optionsFilterValues } from "./FilterBar";

/** See `FilterPopover.test.ts` — happy-dom does no layout, so elements are given a size. */
function withLayout<T>(fn: () => T): T {
    const originalCreate = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
        const el = originalCreate(tag) as HTMLElement;
        Object.defineProperties(el, {
            offsetWidth: { value: 300, configurable: true },
            offsetHeight: { value: 240, configurable: true },
            clientWidth: { value: 300, configurable: true },
            clientHeight: { value: 240, configurable: true },
        });
        return el;
    }) as typeof document.createElement;
    try {
        return fn();
    } finally {
        document.createElement = originalCreate;
    }
}

const rows = [
    { id: 1, name: "Ada", status: "open", team: "platform" },
    { id: 2, name: "Alan", status: "done", team: "platform" },
    { id: 3, name: "Grace", status: "open", team: "data" },
    { id: 4, name: "Edsger", status: "", team: "data" },
];

const grids: AVGrid<any>[] = [];

function create<R>(options: AVGridOptions<R>): AVGrid<R> {
    const host = document.createElement("div");
    document.body.append(host);
    const grid = withLayout(() => AVGrid.create<R>(host, options));
    grids.push(grid);
    return grid;
}

const settle = (): Promise<void> =>
    new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};

const bars = (): HTMLElement[] =>
    Array.from(document.body.querySelectorAll<HTMLElement>('[data-type="filter-bar"]'));

const bar = (): HTMLElement => {
    const el = bars()[0];
    if (!el) throw new Error("no filter bar in the document");
    return el;
};

/** Every chip's text, as `Name: values`. Column names are inferred capitalized. */
const chipTexts = (root: HTMLElement = bar()): string[] =>
    Array.from(root.querySelectorAll<HTMLElement>(".avg-filter-chip")).map((c) =>
        [
            c.querySelector(".avg-filter-chip-name")?.textContent ?? "",
            c.querySelector(".avg-filter-chip-values")?.textContent ?? "",
        ].join(" "),
    );

const chip = (columnKey: string, root: HTMLElement = bar()): HTMLElement => {
    const el = root.querySelector<HTMLElement>(
        `.avg-filter-chip[data-column-key="${columnKey}"]`,
    );
    if (!el) throw new Error(`no chip for "${columnKey}" in ${chipTexts(root).join(" | ")}`);
    return el;
};

const chipBody = (columnKey: string, root: HTMLElement = bar()): HTMLElement =>
    chip(columnKey, root).querySelector<HTMLElement>(".avg-filter-chip-body")!;

const popover = (): HTMLElement | null =>
    document.body.querySelector(".avg-filter-popover");

afterEach(() => {
    grids.splice(0).forEach((g) => g.destroy());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

describe("the value label", () => {
    const filter = (values: any[], displayFormat?: any) => ({
        columnKey: "c",
        displayFormat,
        value: values.map((v) => ({ value: v, label: String(v) })),
    });

    it("joins the values with commas", () => {
        expect(optionsFilterValues(filter(["open", "done"]), 25)).toBe("open,done");
    });

    it("counts the overflow it could not fit", () => {
        const values = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"];
        // Four values plus their commas is exactly the budget, so the last two become a count.
        expect(optionsFilterValues(filter(values), 25)).toBe(
            "alpha,bravo,charlie,delta (+2)",
        );
    });

    it("cuts a single long value at the budget", () => {
        expect(optionsFilterValues(filter(["a".repeat(40)]), 25)).toBe("a".repeat(25));
    });

    it("names a blank value rather than showing a gap", () => {
        expect(optionsFilterValues(filter([""]), 25)).toBe("(empty)");
    });

    it("formats a Date from its value, not from its label", () => {
        const date = new Date(2024, 0, 2);
        const value = [{ value: date, label: "(null)" }];
        expect(optionsFilterValues({ columnKey: "c", displayFormat: "date", value }, 25)).toBe(
            date.toLocaleDateString(),
        );
    });

    it("is empty for a filter with no value", () => {
        expect(optionsFilterValues({ columnKey: "c" }, 25)).toBe("");
    });
});

describe("mounting", () => {
    it("adds no bar unless asked", () => {
        create({ rows, filters: [{ columnKey: "status", value: ["open"] }] });
        expect(bars()).toHaveLength(0);
    });

    it("mounts above the grid with filterBar: true", () => {
        const grid = create({ rows, filterBar: true });
        const wrap = grid.element.parentElement!;
        expect(wrap.className).toBe("avg-grid-wrap");
        expect(wrap.firstElementChild).toBe(grid.getFilterBar()!.element);
        expect(wrap.children[1]).toBe(grid.element);
    });

    it("takes no space until something is filtered", () => {
        const grid = create({ rows, filterBar: true });
        const el = grid.getFilterBar()!.element;
        expect(el.classList.contains("avg-filter-bar-empty")).toBe(true);

        grid.applyFilter({ columnKey: "status", value: ["open"] });
        expect(el.classList.contains("avg-filter-bar-empty")).toBe(false);

        grid.clearFilters();
        expect(el.classList.contains("avg-filter-bar-empty")).toBe(true);
    });

    it("shows the filters a grid was created with", () => {
        const grid = create({
            rows,
            filterBar: true,
            filters: [{ columnKey: "status", value: ["open"] }],
        });
        expect(chipTexts(grid.getFilterBar()!.element)).toEqual(["Status: open"]);
    });

    it("mounts anywhere through createFilterBar", () => {
        const grid = create({ rows });
        const host = document.createElement("div");
        document.body.append(host);

        const standalone = AVGrid.createFilterBar(host, { grid, name: "toolbar" });
        grid.applyFilter({ columnKey: "team", value: ["data"] });

        expect(host.firstElementChild).toBe(standalone.element);
        expect(standalone.element.getAttribute("data-name")).toBe("toolbar");
        expect(chipTexts(standalone.element)).toEqual(["Team: data"]);
        standalone.destroy();
    });

    it("refuses a bar with no grid", () => {
        const host = document.createElement("div");
        expect(() => AVGrid.createFilterBar(host, {} as any)).toThrow(/grid/);
    });

    it("keeps two grids' bars apart", () => {
        const a = create({ rows, filterBar: true });
        const b = create({ rows, filterBar: true });

        a.applyFilter({ columnKey: "status", value: ["open"] });
        b.applyFilter({ columnKey: "team", value: ["data"] });

        expect(chipTexts(a.getFilterBar()!.element)).toEqual(["Status: open"]);
        expect(chipTexts(b.getFilterBar()!.element)).toEqual(["Team: data"]);
    });

    it("lets one grid have two bars, both live", () => {
        const grid = create({ rows, filterBar: true });
        const host = document.createElement("div");
        document.body.append(host);
        const second = AVGrid.createFilterBar(host, { grid });

        grid.applyFilter({ columnKey: "status", value: ["open"] });
        expect(chipTexts(grid.getFilterBar()!.element)).toEqual(["Status: open"]);
        expect(chipTexts(second.element)).toEqual(["Status: open"]);

        // And either of them can edit: removing from the second updates the first.
        click(second.element.querySelector('[data-action="remove"]')!);
        expect(chipTexts(grid.getFilterBar()!.element)).toEqual([]);
        second.destroy();
    });

    it("goes away with the grid", () => {
        const grid = create({ rows, filterBar: true });
        const el = grid.getFilterBar()!.element;
        grids.splice(grids.indexOf(grid), 1);
        grid.destroy();
        expect(el.isConnected).toBe(false);
        expect(document.body.querySelector(".avg-grid-wrap")).toBeNull();
    });

    it("can be turned off later, and back on", () => {
        const grid = create({ rows, filterBar: true });
        grid.setOptions({ filterBar: false });
        expect(bars()).toHaveLength(0);

        grid.setOptions({ filterBar: true });
        expect(bars()).toHaveLength(1);
    });

    it("says where to get a bar for a grid created without one", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const grid = create({ rows });
        grid.setOptions({ filterBar: true });

        expect(bars()).toHaveLength(0);
        expect(warn.mock.calls[0][0]).toMatch(/createFilterBar/);
    });
});

describe("a bar of your own", () => {
    it("clearButton: false renders the chips and no remove-all", () => {
        const grid = create({ rows });
        const host = document.createElement("div");
        document.body.append(host);
        const detached = AVGrid.createFilterBar(host, { grid, clearButton: false });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        expect(chipTexts(detached.element)).toEqual(["Status: open"]);
        expect(detached.element.querySelector(".avg-filter-bar-clear")).toBeNull();
        // The built-in bar still has one by default.
        const withButton = AVGrid.createFilterBar(host, { grid });
        expect(withButton.element.querySelector(".avg-filter-bar-clear")).not.toBeNull();
        detached.destroy();
        withButton.destroy();
    });

    it("describeFilter hands out the strings the built-in chip shows", () => {
        const grid = create({ rows, filterBar: true });
        grid.setFilters([{ columnKey: "status", value: ["open", "done"] }]);
        const [filter] = grid.getFilters();

        const text = grid.describeFilter(filter!);
        expect(text.name).toBe("Status");
        expect(text.values).toBe("open,done");
        expect(text.title).toBe("Status: open, done"); // the tooltip breathes: comma-space
        // The exact strings on the chip, so a custom bar and the built-in one cannot disagree.
        expect(chipTexts()).toEqual([`${text.name}: ${text.values}`]);
    });

    it("describeFilter uses a custom filter's own label", () => {
        const grid = create({
            rows,
            columns: [
                {
                    key: "id",
                    filter: {
                        name: "min-id",
                        create: () => ({
                            element: document.createElement("div"),
                            getValue: () => 2,
                        }),
                        label: (v) => `≥ ${v}`,
                        match: (v, row: any) => row.id >= v,
                    },
                },
            ],
        });
        grid.applyFilter({ columnKey: "id", type: "min-id", value: 2 });
        expect(grid.describeFilter(grid.getFilters()[0]!).values).toBe("≥ 2");
    });

    it("removeFilter takes one filter off and reports through onFiltersChange", () => {
        const onFiltersChange = vi.fn();
        const grid = create({ rows, onFiltersChange });
        grid.setFilters([
            { columnKey: "status", value: ["open"] },
            { columnKey: "team", value: ["data"] },
        ]);
        onFiltersChange.mockClear();

        grid.removeFilter("status");
        expect(grid.getFilters().map((f) => f.columnKey)).toEqual(["team"]);
        expect(onFiltersChange).toHaveBeenCalledTimes(1);

        grid.removeFilter("status"); // already gone — a no-op, not an error
        expect(onFiltersChange).toHaveBeenCalledTimes(1);
    });
});

describe("chips", () => {
    it("shows one chip per filter, named by the column", () => {
        const grid = create({ rows, filterBar: true });
        grid.setFilters([
            { columnKey: "status", value: ["open", "done"] },
            { columnKey: "team", value: ["data"] },
        ]);
        expect(chipTexts()).toEqual(["Status: open,done", "Team: data"]);
    });

    it("uses the name the column was given", () => {
        const grid = create({
            rows,
            filterBar: true,
            columns: [{ key: "status", name: "State" }],
        });
        grid.applyFilter({ columnKey: "status", value: ["open"] });
        expect(chipTexts()).toEqual(["State: open"]);
    });

    it("puts every value in the title, however many the label showed", () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({
            columnKey: "name",
            value: ["Ada", "Alan", "Grace", "Edsger", "Barbara"],
        });
        expect(chipBody("name").title).toBe("Name: Ada, Alan, Grace, Edsger, Barbara");
    });

    it("removes one filter from its own remove button", () => {
        const grid = create({ rows, filterBar: true });
        grid.setFilters([
            { columnKey: "status", value: ["open"] },
            { columnKey: "team", value: ["data"] },
        ]);
        click(chip("status").querySelector('[data-action="remove"]')!);

        expect(chipTexts()).toEqual(["Team: data"]);
        expect(grid.getFilters().map((f) => f.columnKey)).toEqual(["team"]);
    });

    it("removes them all from the bar's remove-all button", () => {
        const grid = create({ rows, filterBar: true });
        grid.setFilters([
            { columnKey: "status", value: ["open"] },
            { columnKey: "team", value: ["data"] },
        ]);
        click(bar().querySelector('[data-action="clear-all"]')!);

        expect(grid.getFilters()).toEqual([]);
        expect(chipTexts()).toEqual([]);
    });

    it("keeps a chip element that has not changed", () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });
        const before = chip("status");

        grid.applyFilter({ columnKey: "team", value: ["data"] });
        // A second filter redraws the bar, and the first chip is the same element — which is
        // what keeps an open popover's anchor in the document.
        expect(chip("status")).toBe(before);
        expect(chip("team")).not.toBe(before);
    });

    it("rebuilds a chip whose value changed", () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });
        const before = chip("status");

        grid.applyFilter({ columnKey: "status", value: ["done"] });
        expect(chip("status")).not.toBe(before);
        expect(chipTexts()).toEqual(["Status: done"]);
    });

    it("tracks a filter applied from anywhere at all", () => {
        const grid = create({ rows, filterBar: true });
        // Not through the bar and not through the popover — the model is the single source.
        grid.model.models.filters.applyFilter({ columnKey: "team", value: ["data"] });
        expect(chipTexts()).toEqual(["Team: data"]);
    });

    it("leaves the host's own onFiltersChange alone", () => {
        const onFiltersChange = vi.fn();
        const grid = create({ rows, filterBar: true, onFiltersChange });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        expect(onFiltersChange).toHaveBeenCalledTimes(1);
        expect(chipTexts()).toEqual(["Status: open"]);
    });
});

describe("editing from a chip", () => {
    it("opens the popover anchored to the chip", async () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        withLayout(() => click(chipBody("status")));
        await settle();

        expect(popover()).not.toBeNull();
        expect(grid.model.flags.filterPopover?.columnKey).toBe("status");
        // The chip stays lit, and its caret turns over, while its popover is open.
        expect(chip("status").classList.contains("avg-filter-chip-open")).toBe(true);
    });

    it("puts the chip out again when the popover closes", async () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        withLayout(() => click(chipBody("status")));
        await settle();
        grid.model.flags.filterPopover!.close();
        await settle();

        expect(popover()).toBeNull();
        expect(chip("status").classList.contains("avg-filter-chip-open")).toBe(false);
    });

    it("closes on a second click instead of reopening", async () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        withLayout(() => click(chipBody("status")));
        await settle();
        withLayout(() => click(chipBody("status")));
        await settle();

        expect(popover()).toBeNull();
    });

    it("applies a changed selection back to the grid", async () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });
        expect(grid.getVisibleRows()).toHaveLength(2);

        withLayout(() => click(chipBody("status")));
        await settle();

        const row = Array.from(
            document.body.querySelectorAll<HTMLElement>(
                ".avg-filter-popover .avg-list-item[data-index]",
            ),
        ).find((r) => r.textContent === "done");
        click(row!);
        click(document.body.querySelector('[data-action="apply"]')!);
        await settle();

        expect(grid.getFilters()[0].value.map((o: any) => o.value)).toEqual([
            "open",
            "done",
        ]);
        expect(chipTexts()).toEqual(["Status: open,done"]);
        expect(popover()).toBeNull();
    });

    it("removes the filter when the chip's remove button is clicked over an open popover", async () => {
        const grid = create({ rows, filterBar: true });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        withLayout(() => click(chipBody("status")));
        await settle();
        // The remove button is outside the popover's anchor, so it dismisses as well as removes.
        click(chip("status").querySelector('[data-action="remove"]')!);
        await settle();

        expect(grid.getFilters()).toEqual([]);
        expect(chipTexts()).toEqual([]);
    });

    it("closes its popover when the bar is destroyed under it", async () => {
        const grid = create({ rows });
        const host = document.createElement("div");
        document.body.append(host);
        const standalone = AVGrid.createFilterBar(host, { grid });
        grid.applyFilter({ columnKey: "status", value: ["open"] });

        withLayout(() => click(chipBody("status", standalone.element)));
        await settle();
        standalone.destroy();
        await settle();

        expect(popover()).toBeNull();
        expect(grid.model.flags.filterPopover).toBeUndefined();
    });
});

describe("pinned chips", () => {
    it("keeps configured chips first while inactive and hides remove-all with no filters", () => {
        const grid = create({ rows, columns: [{ key: "status", name: "Status" }, { key: "team", name: "Team" }] });
        const bar = AVGrid.createFilterBar(document.createElement("div"), { grid, pinned: ["team", "status"] });
        const chips = Array.from(bar.element.querySelectorAll<HTMLElement>(".avg-filter-chip"));
        expect(chips.map((chip) => chip.dataset.columnKey)).toEqual(["team", "status"]);
        expect(chips[0].classList.contains("avg-filter-chip--inactive")).toBe(true);
        expect(chips[0].querySelector(".avg-filter-chip-remove")).toBeNull();
        expect(bar.element.querySelector(".avg-filter-bar-clear")?.classList.contains("avg-filter-bar-clear-hidden")).toBe(true);
        grid.setFilters([{ columnKey: "status", value: ["open"] }]);
        expect(bar.element.querySelector(".avg-filter-chip[data-column-key='status']")?.classList.contains("avg-filter-chip--inactive")).toBe(false);
        grid.clearFilters();
        expect(bar.element.querySelectorAll(".avg-filter-chip")).toHaveLength(2);
        expect(bar.element.querySelector(".avg-filter-chip[data-column-key='status']")?.classList.contains("avg-filter-chip--inactive")).toBe(true);
        bar.destroy();
    });
});

describe("the bar from the keyboard", () => {
    const chip = (key: string, action = "edit"): HTMLElement =>
        bar().querySelector<HTMLElement>(
            `.avg-filter-chip[data-column-key="${key}"] [data-action="${action}"]`,
        )!;
    const press = (key: string): void => {
        document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
        );
    };
    const filtered = (): AVGrid<any> =>
        create({
            rows,
            filterBar: true,
            filters: [
                { columnKey: "status", type: "options", value: [{ value: "open" }] },
                { columnKey: "team", type: "options", value: [{ value: "data" }] },
            ],
        });
    const popover = (): Element | null => document.querySelector(".avg-filter-popover");

    it.each(["Enter", " "])("opens a chip with %j", async (key) => {
        filtered();
        expect(chip("status").tabIndex).toBe(0);
        expect(chip("status").getAttribute("role")).toBe("button");
        expect(chip("status").getAttribute("aria-expanded")).toBe("false");
        chip("status").focus();
        press(key);
        await settle();
        expect(popover()).not.toBeNull();
        expect(chip("status").getAttribute("aria-expanded")).toBe("true");
    });

    it("has the focus on the chip again after its filter was changed", async () => {
        const grid = filtered();
        chip("status").focus();
        press("Enter");
        await settle();
        grid.applyFilter({ columnKey: "status", value: [{ value: "done" }] });
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await settle();
        expect(document.activeElement).toBe(chip("status"));
    });

    it("goes to the next chip when one is removed, and to the grid after the last", () => {
        const grid = filtered();
        chip("status", "remove").focus();
        click(chip("status", "remove"));
        expect(document.activeElement).toBe(chip("team", "remove"));
        click(chip("team", "remove"));
        expect(document.activeElement).toBe(grid.element);
    });

    it("goes to the grid when all are removed", () => {
        const grid = filtered();
        const clear = bar().querySelector<HTMLElement>('[data-action="clear-all"]')!;
        clear.focus();
        click(clear);
        expect(document.activeElement).toBe(grid.element);
    });

    it("keeps the focus on a chip when another filter changes", () => {
        const grid = filtered();
        chip("team").focus();
        grid.applyFilter({ columnKey: "status", value: [{ value: "done" }] });
        expect(document.activeElement).toBe(chip("team"));
    });

    it("shows a new tooltip when only the hidden values changed", () => {
        const values = (last: string) =>
            ["aaaaaaaaaaaaaaaaaaaaaaaaa", "b", last].map((value) => ({ value }));
        const grid = create({
            rows,
            filterBar: true,
            filters: [{ columnKey: "name", type: "options", value: values("c") }],
        });
        grid.applyFilter({ columnKey: "name", value: values("d") });
        expect(chip("name").title).toMatch(/b, d$/);
    });
});

describe("the chip of a column that is not in the grid", () => {
    const range = {
        name: "range",
        create: () => ({ element: document.createElement("div"), getValue: () => 1 }),
        label: () => "Q1",
        match: () => true,
    };
    const orphaned = (extra: Partial<AVGridOptions<any>> = {}) => {
        const grid = create<any>({
            rows,
            columns: [{ key: "name", name: "Name" }, { key: "status", name: "Status" }, { key: "team", name: "Team", filterType: "text" }, { key: "id", name: "Id", filter: range }],
            filterBar: true,
            filters: [
                { columnKey: "status", value: ["open"] },
                { columnKey: "team", value: "dat" },
                { columnKey: "id", value: { from: 1 } },
            ],
            ...extra,
        });
        grid.setColumns([{ key: "name", name: "Name" }]);
        return grid;
    };
    const ticked = () =>
        Array.from(document.querySelectorAll('.avg-filter-popover .avg-list-item[aria-checked="true"]')).map((e) => e.textContent);
    const press = (action: string) => click(document.querySelector(`.avg-filter-popover [data-action="${action}"]`)!);

    it("stays, also when the filters are set again", () => {
        const grid = orphaned();
        const texts = ["Status: open", "Team: contains dat", "Id: Q1"];
        expect(chipTexts()).toEqual(texts);
        grid.setFilters(grid.getFilters());
        grid.setOptions({ filters: grid.getFilters() });
        expect(chipTexts()).toEqual(texts);
        // Its definition went with the column, so nobody can say `Q1` any more when it is drawn again.
        grid.applyFilter({ columnKey: "name", value: ["Ada"] });
        expect(chipTexts()).toEqual([...texts.slice(0, 2), "Id: range", "Name: Ada"]);
    });

    it("can be cleared by the user, one by one and all together", () => {
        const onFiltersChange = vi.fn();
        const grid = orphaned({ onFiltersChange });
        click(chip("status").querySelector('[data-action="remove"]')!);
        expect(grid.getFilters().map((f) => f.columnKey)).toEqual(["team", "id"]);
        click(bar().querySelector('[data-action="clear-all"]')!);
        expect(grid.getFilters()).toEqual([]);
        expect(onFiltersChange).toHaveBeenCalledTimes(2);
        expect(chipTexts()).toEqual([]);
    });

    it("opens the checklist, with what the filter holds", async () => {
        const grid = orphaned();
        withLayout(() => click(chipBody("status")));
        await settle();
        expect(ticked()).toEqual(["open"]);
        click(Array.from(document.querySelectorAll(".avg-filter-popover .avg-list-item")).find((e) => e.textContent === "(empty)")!);
        press("apply");
        await settle();
        expect(grid.getFilters()[0].value.map((o: any) => o.value)).toEqual(["open", ""]);
        expect(popover()).toBeNull();

        withLayout(() => click(chipBody("status")));
        await settle();
        press("clear");
        expect(grid.isFiltered("status")).toBe(false);
    });

    it("opens the text filter, with its text", async () => {
        const grid = orphaned();
        withLayout(() => click(chipBody("team")));
        await settle();
        const input = document.querySelector<HTMLInputElement>(".avg-text-filter-input")!;
        expect(input.value).toBe("dat");
        input.value = "plat";
        press("apply");
        expect(grid.getFilters().find((f) => f.columnKey === "team")?.value).toEqual({ op: "contains", text: "plat" });
    });

    it("opens nothing for a filter of the column's own kind, and says why", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const grid = orphaned();
        withLayout(() => click(chipBody("id")));
        await settle();
        expect(popover()).toBeNull();
        expect(warn.mock.calls[0][0]).toContain("not in the grid any more");
        expect(chip("id").classList.contains("avg-filter-chip-open")).toBe(false);
        grid.removeFilter("id");
        await expect(grid.showFilterPopover("id")).resolves.toBeUndefined();
        expect(warn.mock.calls[1][0]).toContain("no such column");
    });

    it("lets filterLabel say what it reads", () => {
        orphaned({ filterLabel: (f, column) => (column ? undefined : `kept ${f.columnKey}`) }).applyFilter({
            columnKey: "name",
            value: ["Ada"],
        });
        expect(chipTexts()).toContain("Id: kept id");
    });
});
