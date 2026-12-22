import { beforeEach, describe, expect, it, vi } from "vitest";
import { AVGridModel } from "./AVGridModel";
import {
    FILTERS_CONFIG_VERSION,
    filtersStorageKey,
    hasStoredFilters,
    readStoredFilters,
    reviveFilters,
    writeStoredFilters,
} from "./FiltersModel";
import { resolveOptions } from "../optionTable";
import type { AVGridOptions } from "../options";
import type { DisplayOption, Filter, FilterStorage } from "../types";

interface Row {
    id: number;
    first: string;
    last: string;
    status: string;
    due: Date;
}

const rows: Row[] = [
    { id: 1, first: "Ada", last: "Lovelace", status: "open", due: new Date("2026-01-01T00:00:00.000Z") },
    { id: 2, first: "Grace", last: "Hopper", status: "closed", due: new Date("2026-02-01T00:00:00.000Z") },
    { id: 3, first: "Alan", last: "Turing", status: "open", due: new Date("2026-01-01T00:00:00.000Z") },
];

const columns = [
    { key: "id", name: "ID" },
    { key: "first", name: "First" },
    { key: "last", name: "Last" },
    { key: "status", name: "Status", filterType: "options" as const },
    { key: "due", name: "Due", displayFormat: "date" as const },
    {
        key: "full",
        name: "Full Name",
        // A computed column: no such property on the row.
        formatValue: (_c: any, row: Row) => `${row.first} ${row.last}`,
    },
];

function makeModel(options?: Partial<AVGridOptions<Row>>) {
    const model = new AVGridModel<Row>(
        resolveOptions<Row>({ rows, columns, ...options } as AVGridOptions<Row>),
    );
    const updates: any[] = [];
    model.setRenderModel({
        update: (r: any) => updates.push(r),
        requestRepaint: () => updates.push("repaint"),
    } as any);
    return { model, updates };
}

/** A `localStorage` stand-in, so nothing here touches the real one. */
function makeStorage(seed?: Record<string, string>): FilterStorage & { map: Map<string, string> } {
    const map = new Map<string, string>(Object.entries(seed ?? {}));
    return {
        map,
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => void map.set(k, v),
        removeItem: (k) => void map.delete(k),
    };
}

const names = (model: AVGridModel<Row>) => model.data.rows.map((r) => r.first);

describe("FiltersModel", () => {
    let model: AVGridModel<Row>;
    let updates: any[];

    beforeEach(() => {
        ({ model, updates } = makeModel());
        updates.length = 0;
    });

    describe("applying", () => {
        it("filters rows to the selected values", () => {
            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            expect(names(model)).toEqual(["Ada", "Alan"]);
        });

        it("upserts by column key rather than stacking filters", () => {
            const filters = model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.applyFilter({ columnKey: "status", value: ["closed"] });

            expect(filters.getFilters()).toHaveLength(1);
            expect(names(model)).toEqual(["Grace"]);
        });

        it("removes the filter when the value is empty, rather than showing no rows", () => {
            const filters = model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.applyFilter({ columnKey: "status", value: [] });

            expect(filters.getFilters()).toEqual([]);
            expect(names(model)).toEqual(["Ada", "Grace", "Alan"]);
        });

        it("removes the filter when the value is missing entirely", () => {
            const filters = model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.applyFilter({ columnKey: "status" });

            expect(filters.isFiltered("status")).toBe(false);
        });

        it("combines two filters as AND", () => {
            const filters = model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.applyFilter({ columnKey: "first", value: ["Alan"] });
            expect(names(model)).toEqual(["Alan"]);
        });

        it("combines a filter with the search string", () => {
            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            model.setSearchString("ada");
            expect(names(model)).toEqual(["Ada"]);
        });

        it("removeFilter and clearFilters both restore every row", () => {
            const filters = model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.removeFilter("status");
            expect(names(model)).toHaveLength(3);

            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.clearFilters();
            expect(names(model)).toHaveLength(3);
        });

        it("does nothing when removing a filter that is not applied", () => {
            const onFiltersChange = vi.fn();
            model.options.onFiltersChange = onFiltersChange;
            model.models.filters.removeFilter("status");
            model.models.filters.clearFilters();
            expect(onFiltersChange).not.toHaveBeenCalled();
        });
    });

    describe("normalizing", () => {
        it("expands bare values into labelled options", () => {
            model.models.filters.setFilters([
                { columnKey: "status", value: ["open"] },
            ]);
            expect((model.models.filters.getFilters()[0] as any).value).toEqual([
                { value: "open", label: "open" },
            ]);
        });

        it("fills in the column name and the filter type from the column", () => {
            model.models.filters.setFilters([
                { columnKey: "status", value: ["open"] },
            ]);
            const [filter] = model.models.filters.getFilters();
            expect(filter.columnName).toBe("Status");
            expect(filter.type).toBe("options");
        });

        it("takes the display format from the column, for the chips to format by", () => {
            model.models.filters.setFilters([
                { columnKey: "due", value: [rows[0].due] },
            ]);
            expect(model.models.filters.getFilters()[0].displayFormat).toBe("date");
        });

        it("keeps option objects as they are", () => {
            model.models.filters.setFilters([
                {
                    columnKey: "status",
                    value: [{ value: "open", label: "Open" }],
                },
            ]);
            expect((model.models.filters.getFilters()[0] as any).value[0].label).toBe("Open");
        });

        it("rejects an unknown column loudly", () => {
            expect(() =>
                model.models.filters.setFilters([
                    { columnKey: "staus", value: ["open"] },
                ]),
            ).toThrow(/Unknown column "staus"/);
        });

        it("rejects a value that is not an array", () => {
            expect(() =>
                model.models.filters.setFilters([
                    { columnKey: "status", value: "open" } as any,
                ]),
            ).toThrow(/must be an array/);
        });
    });

    describe("values that are not strings", () => {
        it("matches dates by instant, not by object identity", () => {
            model.models.filters.applyFilter({
                columnKey: "due",
                // A different Date object for the same moment — which is what a filter
                // restored from storage always is.
                value: [new Date("2026-01-01T00:00:00.000Z")],
            });
            expect(names(model)).toEqual(["Ada", "Alan"]);
        });

        it("filters a computed column by what it displays", () => {
            model.models.filters.applyFilter({
                columnKey: "full",
                value: ["Grace Hopper"],
            });
            expect(names(model)).toEqual(["Grace"]);
        });

        /** Rows whose `first` is a name and whose `due` is whatever the test is about. */
        function modelOf(values: unknown[], column: Record<string, any> = {}) {
            const { model } = makeModel({
                rows: values.map((due, i) => ({ id: i, first: `n${i}`, due })) as any,
                columns: [{ key: "first" }, { key: "due", ...column }] as any,
            });
            const filters = model.models.filters;
            const choose = (label: string) => {
                const options = filters.getOptions("due") as any[];
                filters.applyFilter({
                    columnKey: "due",
                    value: options.filter((o) => o.label === label),
                });
                return names(model);
            };
            return { model, filters, choose };
        }

        it("offers a date once, however many rows hold it", () => {
            const day = "2026-01-01T00:00:00.000Z";
            const { filters, choose } = modelOf([new Date(day), new Date(day), new Date(0)], {
                displayFormat: "date",
            });
            const options = filters.getOptions("due") as any[];
            expect(options.map((o) => o.value)).toEqual([new Date(0), new Date(day)]);
            expect(choose(new Date(day).toLocaleDateString())).toEqual(["n0", "n1"]);
        });

        it.each([
            ["NaN", [1, NaN, NaN], "NaN", ["n1", "n2"]],
            ["an invalid date", [new Date("x"), new Date("y")], "Invalid Date", ["n0", "n1"]],
            ["an object, by its content", [{ a: 1 }, { a: 1 }], "[object Object]", ["n0", "n1"]],
            ["zero and not the empty text", [0, "", null], "0", ["n0"]],
            ["null and not undefined", [null, undefined], "(null)", ["n0"]],
        ])("offers %s once and finds its rows", (_what, values, label, found) => {
            const { choose } = modelOf(values);
            expect(choose(label)).toEqual(found);
        });

        it.each(["(undefined)", "(null)", "5", "true"])(
            "finds the rows of %s again when the filters come back from JSON",
            (label) => {
                const { model, filters, choose } = modelOf([undefined, null, 5, true]);
                const found = choose(label);
                expect(found).toHaveLength(1);

                const stored = JSON.parse(JSON.stringify(filters.getFilters()));
                const applied = filters.getFilters();
                filters.clearFilters();
                filters.setFilters(stored);
                expect(names(model)).toEqual(found);
                expect(filters.getFilters()).toEqual(applied);
            },
        );

        it("names a bare value the way the checklist does", () => {
            const { filters } = modelOf([null, new Date(0)], { displayFormat: "date" });
            filters.setFilters([{ columnKey: "due", value: [null, undefined, new Date(0), ""] }]);
            expect(filters.getFilters()[0].value.map((o: any) => o.label)).toEqual([
                "(null)",
                "(undefined)",
                new Date(0).toLocaleDateString(),
                "",
            ]);
        });

        it("searches a date by what its cell shows", () => {
            const { model } = modelOf([new Date(2026, 0, 2), new Date(2025, 5, 7)]);
            model.setSearchString(new Date(2026, 0, 2).toLocaleDateString());
            expect(names(model)).toEqual(["n0"]);
        });
    });

    describe("a custom filter whose value is an array", () => {
        const range = {
            name: "range",
            create: () => ({ element: null as any, getValue: () => undefined }),
            label: () => "",
            match: ([from, to]: any[], row: any) => row.due >= from && row.due <= to,
        };
        const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
        const january = [at("2026-01-01"), at("2026-01-31")];
        const february = [at("2026-02-01"), at("2026-02-28")];

        it("takes a new value of the same length, and not the same one again", () => {
            const onFiltersChange = vi.fn();
            const { model } = makeModel({
                columns: columns.map((c) => (c.key === "due" ? { ...c, filter: range } : c)) as any,
                onFiltersChange,
            });
            const set = (value: any) =>
                model.models.filters.setFilters([{ columnKey: "due", value }]);

            set(january);
            expect(names(model)).toEqual(["Ada", "Alan"]);
            set(february);
            expect(names(model)).toEqual(["Grace"]);
            expect(onFiltersChange).toHaveBeenCalledTimes(2);

            set(february.map((d) => new Date(d)));
            expect(onFiltersChange).toHaveBeenCalledTimes(2);

            // Open ends, which JSON writes as `null` both of them.
            set([-Infinity, Infinity]);
            set([Infinity, -Infinity]);
            expect(onFiltersChange).toHaveBeenCalledTimes(4);
            expect(names(model)).toEqual([]);
        });
    });

    describe("notifying", () => {
        it("reports the normalized list on every change", () => {
            const onFiltersChange = vi.fn();
            model.options.onFiltersChange = onFiltersChange;

            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });

            expect(onFiltersChange).toHaveBeenCalledTimes(1);
            expect(onFiltersChange.mock.calls[0][0][0].columnName).toBe("Status");
        });

        it("ignores a set of the filters it already has, so an echo cannot loop", () => {
            const onFiltersChange = vi.fn();
            model.options.onFiltersChange = onFiltersChange;

            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            model.models.filters.setFilters(model.models.filters.getFilters());

            expect(onFiltersChange).toHaveBeenCalledTimes(1);
        });

        it("marks the header row dirty, so the funnel indicator repaints", () => {
            updates.length = 0;
            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            expect(updates).toContainEqual({ rows: [0] });
        });
    });

    describe("persistence", () => {
        it("writes nothing at all without persistFilters", () => {
            const storage = makeStorage();
            const { model } = makeModel();
            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            expect(storage.map.size).toBe(0);
        });

        it("stores the filters under Filters-<name>", () => {
            const storage = makeStorage();
            const { model } = makeModel({ persistFilters: { name: "orders", storage } });

            model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });

            const raw = storage.getItem(filtersStorageKey("orders"));
            expect(raw).toBeTruthy();
            expect(JSON.parse(raw!).configVersion).toBe(FILTERS_CONFIG_VERSION);
        });

        it("restores them into the next grid, before its first render", () => {
            const storage = makeStorage();
            const first = makeModel({ persistFilters: { name: "orders", storage } });
            first.model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });

            const { model: restored } = makeModel({
                persistFilters: { name: "orders", storage },
            });
            // Not "after a repaint" — the rows are already narrowed by the time the model
            // constructor returns, because the restore happens before the first updateRows().
            expect(names(restored)).toEqual(["Ada", "Alan"]);
        });

        it("revives dates as Dates, inside the option they came from", () => {
            const storage = makeStorage();
            const first = makeModel({ persistFilters: { name: "dates", storage } });
            first.model.models.filters.applyFilter({
                columnKey: "due",
                value: [{ value: rows[0].due, label: "1 Jan" }],
            });

            const { model: restored } = makeModel({
                persistFilters: { name: "dates", storage },
            });
            const option = (restored.models.filters.getFilters()[0] as any).value[0];
            expect(option.value).toBeInstanceOf(Date);
            expect(option.value.getTime()).toBe(rows[0].due.getTime());
            // The reference replaced the whole option with a bare Date and lost this.
            expect(option.label).toBe("1 Jan");
            expect(names(restored)).toEqual(["Ada", "Alan"]);
        });

        it("prefers the stored filters over the filters option", () => {
            const storage = makeStorage();
            const first = makeModel({ persistFilters: { name: "orders", storage } });
            first.model.models.filters.applyFilter({
                columnKey: "status",
                value: ["closed"],
            });

            const { model: restored } = makeModel({
                filters: [{ columnKey: "status", value: ["open"] } as Filter],
                persistFilters: { name: "orders", storage },
            });
            expect(names(restored)).toEqual(["Grace"]);
        });

        it("falls back to the filters option when nothing is stored", () => {
            const storage = makeStorage();
            const { model } = makeModel({
                filters: [{ columnKey: "status", value: ["open"] } as Filter],
                persistFilters: { name: "empty", storage },
            });
            expect(names(model)).toEqual(["Ada", "Alan"]);
        });

        it("remembers a stored decision to have no filters", () => {
            const storage = makeStorage();
            const first = makeModel({ persistFilters: { name: "orders", storage } });
            first.model.models.filters.applyFilter({
                columnKey: "status",
                value: ["open"],
            });
            first.model.models.filters.clearFilters();

            const { model: restored } = makeModel({
                filters: [{ columnKey: "status", value: ["open"] } as Filter],
                persistFilters: { name: "orders", storage },
            });
            expect(names(restored)).toHaveLength(3);
        });

        describe("text that looks like a date", () => {
            const iso = "2026-01-01T00:00:00.000Z";
            const textRows = rows.map((r) => ({ ...r, due: r.due.toISOString() }) as any);
            const persist = (storage: FilterStorage) => ({
                persistFilters: { name: "due", storage },
            });
            /** What the grid wrote before it packed its values. */
            const oldConfig = (...filters: any[]) =>
                makeStorage({
                    [filtersStorageKey("due")]: JSON.stringify({ configVersion: "1", filters }),
                });
            const oldDue = {
                columnKey: "due",
                type: "options",
                displayFormat: "date",
                value: [{ value: iso, label: "1 Jan" }],
            };

            it.each([
                ["strings", textRows],
                ["Dates", rows],
            ])("finds its rows again after a reload, in a column of %s", (_what, data) => {
                const storage = makeStorage();
                const first = makeModel({ rows: data, ...persist(storage) });
                first.model.models.filters.applyFilter({
                    columnKey: "due",
                    value: [{ value: data[0].due, label: "1 Jan" }],
                });
                expect(names(first.model)).toEqual(["Ada", "Alan"]);

                const { model: restored } = makeModel({ rows: data, ...persist(storage) });
                expect(names(restored)).toEqual(["Ada", "Alan"]);
                // The same filter, without a trace of how it was stored.
                expect(restored.models.filters.getFilters()).toEqual(
                    first.model.models.filters.getFilters(),
                );
            });

            it("does not need the rows to be there yet", () => {
                const storage = makeStorage();
                makeModel(persist(storage)).model.models.filters.applyFilter({
                    columnKey: "due",
                    value: [rows[0].due],
                });

                const { model } = makeModel({ rows: [], ...persist(storage) });
                model.setRows(rows);
                expect(names(model)).toEqual(["Ada", "Alan"]);
            });

            it.each([
                ["strings", textRows],
                ["Dates", rows],
            ])("reads the older format by what the column holds: %s", (_what, data) => {
                const { model } = makeModel({ rows: data, ...persist(oldConfig(oldDue)) });
                expect(names(model)).toEqual(["Ada", "Alan"]);
            });

            it("drops an older filter no row can explain, and keeps the others", () => {
                const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
                const status = { columnKey: "status", type: "options", value: ["open"] };
                const { model } = makeModel({
                    rows: [],
                    ...persist(oldConfig(oldDue, status)),
                });
                expect(model.models.filters.getFilters().map((f) => f.columnKey)).toEqual([
                    "status",
                ]);
                expect(warn).toHaveBeenCalledTimes(1);
                expect(warn.mock.calls[0][0]).toContain('stored filter for column "due"');
                warn.mockRestore();
            });

            it("keeps an invalid Date invalid instead of making it 1970", () => {
                const storage = makeStorage();
                const options = { name: "due", storage };
                writeStoredFilters(
                    [{ columnKey: "due", type: "options", value: [new Date(NaN)] } as Filter],
                    options,
                );
                const [filter] = readStoredFilters(options)! as any[];
                expect(filter.value[0]).toBeInstanceOf(Date);
                expect(filter.value[0].getTime()).toBeNaN();
            });
        });

        it.each([
            ["NaN", NaN],
            ["a bigint", 6n],
            ["Infinity", Infinity],
            ["undefined", undefined],
            ["an object", { a: [1, new Date(5)] }],
        ])("finds the rows with %s again after a reload", (_what, value) => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const data = [
                { ...rows[0], due: value },
                { ...rows[1], due: null },
            ] as any[];
            const storage = makeStorage();
            const options = { rows: data, persistFilters: { name: "any", storage } };
            const filters = makeModel(options).model.models.filters;
            filters.applyFilter({ columnKey: "status", value: ["open"] });
            filters.clearFilters();
            filters.applyFilter({ columnKey: "due", value: [{ value, label: "it" }] });

            const { model } = makeModel(options);
            expect(names(model)).toEqual(["Ada"]);
            expect((model.models.filters.getFilters()[0] as any).value).toEqual([
                { value, label: "it" },
            ]);
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it("discards a config written by an older version", () => {
            const storage = makeStorage({
                [filtersStorageKey("old")]: JSON.stringify({
                    configVersion: "0",
                    filters: [{ columnKey: "status", type: "options", value: ["open"] }],
                }),
            });
            const { model } = makeModel({ persistFilters: { name: "old", storage } });
            expect(names(model)).toHaveLength(3);
        });

        it("survives a corrupt config with a warning rather than a throw", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const storage = makeStorage({ [filtersStorageKey("bad")]: "{not json" });

            expect(() =>
                makeModel({ persistFilters: { name: "bad", storage } }),
            ).not.toThrow();
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });

        it("drops a stored filter whose column is gone, and keeps the rest", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const storage = makeStorage({
                [filtersStorageKey("stale")]: JSON.stringify({
                    configVersion: FILTERS_CONFIG_VERSION,
                    filters: [
                        { columnKey: "renamedAway", type: "options", value: ["x"] },
                        { columnKey: "status", type: "options", value: ["open"] },
                    ],
                }),
            });

            const { model } = makeModel({ persistFilters: { name: "stale", storage } });
            expect(model.models.filters.getFilters()).toHaveLength(1);
            expect(names(model)).toEqual(["Ada", "Alan"]);
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });

        it("keeps filtering when the store refuses the write", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const storage: FilterStorage = {
                getItem: () => null,
                setItem: () => {
                    throw new Error("QuotaExceededError");
                },
                removeItem: () => {},
            };
            const { model } = makeModel({ persistFilters: { name: "full", storage } });

            expect(() =>
                model.models.filters.applyFilter({
                    columnKey: "status",
                    value: ["open"],
                }),
            ).not.toThrow();
            expect(names(model)).toEqual(["Ada", "Alan"]);
            warn.mockRestore();
        });
    });

    describe("a hidden column", () => {
        const withStatusHidden = columns.map((c) => (c.key === "status" ? { ...c, hidden: true } : c));

        it("keeps a persisted filter across a reload that hides the column", () => {
            const storage = makeStorage();
            const first = makeModel({ persistFilters: { name: "orders", storage } });
            first.model.models.filters.applyFilter({ columnKey: "status", value: ["open"] });

            const { model: restored } = makeModel({
                columns: withStatusHidden,
                persistFilters: { name: "orders", storage },
            });
            expect(restored.models.filters.filters.map((f) => f.columnKey)).toEqual(["status"]);
            expect(names(restored)).toEqual(["Ada", "Alan"]);
        });

        it("still narrows the options cascade of the other columns", () => {
            const { model } = makeModel({
                columns: withStatusHidden,
                filters: [{ columnKey: "status", value: ["closed"] }],
            });
            const options = model.models.filters.getOptions("first") as DisplayOption[];
            expect(options.map((o) => o.value)).toEqual(["Grace"]);
        });

        it("hands onGetOptions the visible columns, and every filter", () => {
            const seen: any[] = [];
            const { model } = makeModel({
                columns: withStatusHidden,
                filters: [{ columnKey: "status", value: ["closed"] }],
                onGetOptions: (cols, others) => {
                    seen.push(cols.map((c) => String(c.key)), others.map((f) => f.columnKey));
                    return [];
                },
            });
            model.models.filters.getOptions("first");
            expect(seen[0]).not.toContain("status");
            expect(seen[1]).toEqual(["status"]);
        });
    });

    describe("a column with editor options", () => {
        // `Column.options` / `freeText` are the *editor's* choices. The checklist offers what the
        // rows actually hold, so a free-text value is filterable and an unused option is not.
        const withOptions = (options: any, freeText: boolean) =>
            columns.map((c) => (c.key === "status" ? { ...c, options, freeText } : c));

        for (const freeText of [false, true]) {
            it(`offers the rows' values, never column.options (freeText: ${freeText})`, () => {
                const provider = vi.fn(() => ["open", "pending", "archived"]);
                for (const options of [["open", "pending", "archived"], provider]) {
                    const { model } = makeModel({ columns: withOptions(options, freeText) as any });
                    const offered = model.models.filters.getOptions("status") as DisplayOption[];
                    expect(offered.map((o) => o.value).sort()).toEqual(["closed", "open"]);
                }
                expect(provider).not.toHaveBeenCalled();
            });
        }

        it("filters such a column by its values as before", () => {
            const { model } = makeModel({
                columns: withOptions(["open", "pending"], true) as any,
                filters: [{ columnKey: "status", value: ["closed"] }],
            });
            expect(names(model)).toEqual(["Grace"]);
        });
    });

    describe("the storage helpers, without a grid", () => {
        it("answers whether a config exists before anything is created", () => {
            const storage = makeStorage();
            expect(hasStoredFilters({ name: "x", storage })).toBe(false);
            writeStoredFilters([{ columnKey: "status" }], { name: "x", storage });
            expect(hasStoredFilters({ name: "x", storage })).toBe(true);
        });

        it("tells nothing-stored apart from stored-and-empty", () => {
            const storage = makeStorage();
            expect(readStoredFilters({ name: "x", storage })).toBeUndefined();
            writeStoredFilters([], { name: "x", storage });
            expect(readStoredFilters({ name: "x", storage })).toEqual([]);
        });

        it("revives an ISO string even when the filter has no date format", () => {
            const [filter] = reviveFilters([
                {
                    columnKey: "due",
                    type: "options",
                    value: [{ value: "2026-01-01T00:00:00.000Z", label: "1 Jan" }],
                },
            ]);
            expect((filter as any).value[0].value).toBeInstanceOf(Date);
        });

        it("leaves a string that merely looks date-ish alone", () => {
            const [filter] = reviveFilters([
                { columnKey: "status", type: "options", value: [{ value: "2026-01-01", label: "x" }] },
            ]);
            expect((filter as any).value[0].value).toBe("2026-01-01");
        });
    });
});

describe("a filter whose column is not in the grid", () => {
    const without = (...keys: string[]) => columns.filter((c) => !keys.includes(c.key));
    const range = { name: "range", create: vi.fn(), label: () => "Q1", match: () => false };

    /** Filtered by status, last name and a definition of the column's own, and then all three go. */
    function orphaned(extra?: Partial<AVGridOptions<Row>>) {
        const onFiltersChange = vi.fn();
        const { model } = makeModel({
            columns: [...columns.filter((c) => c.key !== "id"), { key: "id", name: "ID", filter: range }],
            filters: [
                { columnKey: "status", value: ["open"] },
                { columnKey: "last", type: "text", value: "l" },
                { columnKey: "id", value: { from: 1, to: 2 } },
            ],
            onFiltersChange,
            ...extra,
        });
        model.setColumns(without("status", "last", "id"));
        return { model, onFiltersChange };
    }

    it("stays, and is accepted back as it is", () => {
        const { model, onFiltersChange } = orphaned();
        const filters = model.models.filters.getFilters();
        expect(filters.map((f) => f.columnKey)).toEqual(["status", "last", "id"]);
        model.setFilters(filters);
        model.setFilters(JSON.parse(JSON.stringify(filters)));
        expect(onFiltersChange).not.toHaveBeenCalled();
        expect(resolveOptions({ filters }, model.options).filters).toEqual(filters);
        // The rows still have the values, and the filter with a definition of its own keeps them all.
        expect(model.data.rows.map((r) => r.id)).toEqual([1]);
    });

    it("can be changed: the filter that is held says what the column would have said", () => {
        const { model } = orphaned();
        model.setFilters([
            { columnKey: "status", value: ["closed"] },
            { columnKey: "last", value: "hop" },
            { columnKey: "id", value: { from: 5 } },
        ]);
        expect(model.models.filters.getFilters()).toEqual([
            { columnKey: "status", columnName: "Status", type: "options", displayFormat: undefined, value: [{ value: "closed", label: "closed" }] },
            { columnKey: "last", columnName: "Last", type: "text", displayFormat: undefined, value: { op: "contains", text: "hop" } },
            { columnKey: "id", columnName: "ID", type: "range", displayFormat: undefined, value: { from: 5 } },
        ]);
        expect(model.data.rows.map((r) => r.id)).toEqual([2]);
        model.models.filters.applyFilter({ columnKey: "status", value: ["open"] });
        model.models.filters.applyFilter({ columnKey: "last" });
        expect(model.models.filters.getFilters().map((f) => f.columnKey)).toEqual(["status", "id"]);
        expect(model.data.rows.map((r) => r.id)).toEqual([1, 3]);
    });

    it("is still checked: the wrong value or type throws", () => {
        const { model } = orphaned();
        expect(() => model.setFilters([{ columnKey: "status", value: "open" }])).toThrow("must be an array");
        expect(() => model.setFilters([{ columnKey: "status", type: "range", value: 1 }])).toThrow('"range"');
        expect(() => model.setFilters([{ columnKey: "last", value: { op: "like", text: "x" } }])).toThrow("op");
    });

    it("throws for a key nothing is held for: a typo, one that was removed, one that is early", () => {
        const { model } = orphaned();
        const filters = model.models.filters.getFilters();
        expect(() => model.setFilters([...filters, { columnKey: "stauts", value: ["x"] }])).toThrow(
            'Unknown column "stauts" in `filters[3]`. Available columns: first, due, full.',
        );
        model.setFilters(filters.slice(1));
        expect(() => model.setFilters(filters)).toThrow('Unknown column "status"');
        expect(() => makeModel({ filters: [{ columnKey: "later", value: ["x"] }] })).toThrow('"later"');
        // A hidden column is a column, so a filter that is there first needs only that.
        const early = makeModel({
            columns: [...columns, { key: "later", hidden: true, formatValue: () => "x" }],
            filters: [{ columnKey: "later", value: ["x"] }],
        });
        expect(early.model.models.filters.getFilters()).toHaveLength(1);
    });

    it("belongs to the column again when that comes back", () => {
        const { model } = orphaned();
        const filters = model.models.filters.getFilters();
        model.setColumns([...columns.filter((c) => c.key !== "id"), { key: "id", filter: range }]);
        model.setFilters(filters);
        expect(model.models.filters.getFilters()).toEqual(filters);
        expect(model.data.rows).toEqual([]); // `match` runs again
    });

    it("offers its own values with those the rows have, so that one can be taken out", () => {
        const { model } = orphaned();
        const labels = (key: string) =>
            (model.models.filters.getOptions(key) as DisplayOption[]).map((o) => o.label);
        model.models.filters.setFilters([{ columnKey: "status", value: ["open", "gone"] }]);
        expect(labels("status")).toEqual(["gone", "closed", "open"]);
        model.setRows(rows.map(({ status: _status, ...row }) => row as Row));
        expect(labels("status")).toEqual(["open", "gone"]);
    });

    it("is stored, and a grid created without the column drops it with a warning", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const storage = makeStorage();
        const persistFilters = { name: "x", storage };
        const { model } = orphaned({ persistFilters });
        model.models.filters.removeFilter("last");
        expect(readStoredFilters({ name: "x", storage })).toHaveLength(2);
        const { model: next } = makeModel({ columns: without("status", "last"), persistFilters });
        expect(next.models.filters.getFilters().map((f) => f.columnKey)).toEqual([]);
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });
});
