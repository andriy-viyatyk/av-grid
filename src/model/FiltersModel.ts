/**
 * Which filters are applied — and nothing about which rows survive them.
 *
 * Ported from `filters/useFilters.tsx` with the React context removed. What was a provider
 * holding state, an `onApplyFilter` callback and a `localStorage` round-trip becomes a plain
 * model owned by the grid, which the header cells, the filter bar and the popover all reach
 * directly. The apply logic is the reference's, unchanged in shape: **upsert by `columnKey`,
 * delete when the value is nullish** — so "apply a filter with no values" and "remove the
 * filter" are the same call, which is what makes the popover's Clear button one line.
 *
 * The split from `RowsModel` is deliberate and load-bearing: this model owns the list,
 * `RowsModel` owns the pipeline that reads it. Neither knows the other's internals, which is
 * why a filter change costs exactly one `updateRows()` however it arrived.
 *
 * Persistence is the one place the port diverges. The reference writes `localStorage`
 * directly; a library may not assume it is allowed to. So the storage is injected, and
 * passing `persistFilters` at all is the host's consent to write.
 */

import {
    compareValues,
    exactText,
    packValue,
    sameValue,
    unpackValue,
    valueKey,
    valueLabel,
    valueTest,
} from "../cellValue";
import { filterRows, optionFilterValues, optionValue, searchWords } from "../gridUtils";
import { validateFilters } from "../validate";
import type {
    AnyFilter,
    Column,
    DisplayOption,
    Filter,
    FilterStorage,
    PersistFiltersOptions,
} from "../types";
import type { AVGridModel } from "./AVGridModel";

/**
 * Bumped when the stored shape changes. "2" has the values as `packValue` writes them; the version
 * before it is still read (see `reviveUnmarkedFilters`), and anything older is discarded.
 */
export const FILTERS_CONFIG_VERSION = "2";
const UNMARKED_DATES_VERSION = "1";

export const filtersStorageKey = (name: string): string => `Filters-${name}`;

/** The ISO form `JSON.stringify` gives a `Date` — in unmarked filters, all there is to go by. */
const dateRegex =
    /^\d{4}-(0\d|1[0-2])-([0-2]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)\.\d{3}Z$/;

function resolveStorage(
    persist: PersistFiltersOptions | undefined,
): FilterStorage | undefined {
    if (!persist?.name) return undefined;
    if (persist.storage) return persist.storage;
    try {
        return typeof localStorage === "undefined" ? undefined : localStorage;
    } catch {
        // A sandboxed document can throw on the *access*, not just the write.
        return undefined;
    }
}

function reviveValue(value: any, isDateFilter: boolean): any {
    const raw = value !== null && typeof value === "object" && "value" in value
        ? (value as DisplayOption).value
        : value;

    if (typeof raw !== "string" || !(isDateFilter || dateRegex.test(raw))) {
        return value;
    }
    const revived = new Date(raw);
    if (isNaN(revived.getTime())) return value;

    return value !== null && typeof value === "object" && "value" in value
        ? { ...(value as DisplayOption), value: revived }
        : revived;
}

/** Only the checklist's values are options. A custom filter's value has whatever shape it has. */
const holdsOptions = (filter: AnyFilter): boolean =>
    Array.isArray(filter.value) && (filter.type ?? "options") === "options";

/** An option as storage holds it: with `packValue`, which keeps what JSON would lose of its value. */
function packOption(option: any): unknown {
    const isOption = option !== null && typeof option === "object" && "value" in option;
    return isOption ? { ...option, value: packAny(option.value) } : packAny(option);
}

/** Something with no exact form, an instance of a class, is stored as what JSON makes of it. */
function packAny(value: unknown): unknown {
    try {
        return packValue(value);
    } catch {
        return packValue(JSON.parse(JSON.stringify(value) ?? "null"));
    }
}

function unpackOption(stored: any): unknown {
    // A bare value that is an object is packed as an array, so an object is an option.
    const isOption = stored !== null && typeof stored === "object" && "value" in stored;
    return isOption ? { ...stored, value: unpackValue(stored.value) } : unpackValue(stored);
}

/** Does this column hold `Date`s or strings? `undefined` when no row can answer that. */
function columnValueType<R>(
    column: Column<R> | undefined,
    columnKey: string,
    rows: readonly R[],
): "date" | "string" | undefined {
    for (const row of rows) {
        for (const value of optionFilterValues(row, column, columnKey)) {
            if (value instanceof Date) return "date";
            if (typeof value === "string" && value !== "") return "string";
        }
    }
    return undefined;
}

/**
 * Filters stored before values were packed, read with the rows as the guide: a string that looks
 * like a date becomes one only in a column that holds `Date`s. When no row can tell, the filter is
 * dropped — guessed wrong, it would match nothing and hide every row.
 */
function reviveUnmarkedFilters<R>(
    filters: readonly any[],
    columns: readonly Column<R>[],
    rows: readonly R[],
): Filter[] {
    return reviveFilters(filters, columns).flatMap((revived, i) => {
        const stored = filters[i] as AnyFilter;
        const column = columns.find((c) => String(c.key) === revived.columnKey);
        // A column that is gone, a custom filter, or nothing in it that looks like a date.
        if (!column || column.filter || !holdsOptions(stored)) return [revived];
        const value = (revived as AnyFilter).value as any[];
        if (value.every((option, j) => option === stored.value[j])) return [revived];

        const type = columnValueType(column, revived.columnKey, rows);
        if (type === "date") return [revived];
        if (type === "string") return [stored];
        console.warn(
            `av-grid: dropping stored filter for column "${revived.columnKey}": it was stored ` +
                `by an earlier version, and there are no rows to tell a date from its text.`,
        );
        return [];
    });
}

/**
 * Turn what `JSON.parse` gave back into filters, reviving ISO date strings into `Date`s. For
 * filters a host serialized itself: the grid's own storage packs its values and does not guess.
 *
 * The reference replaced each option *object* with a bare `Date`, so a restored filter lost
 * its labels and `filtersMatch` had to accept two shapes to cope. Here the `Date` goes back
 * where it came from — inside the option — and the shape is the same before and after a
 * reload. That is a reference bug fixed, not a divergence for its own sake.
 */
export function reviveFilters<R>(
    filters: readonly any[],
    /** Needed only to find a custom filter's `deserialize`; omit for the built-in type. */
    columns?: readonly Column<R>[],
): Filter[] {
    return reviveEach(filters, columns, (option, filter) =>
        reviveValue(
            option,
            filter.displayFormat === "date" || filter.displayFormat === "dateTime",
        ),
    );
}

function reviveEach<R>(
    filters: readonly any[],
    columns: readonly Column<R>[] | undefined,
    reviveOption: (option: any, filter: AnyFilter) => any,
): Filter[] {
    return filters.map((filter) => {
        const f = filter as AnyFilter;

        // A custom filter's value has whatever shape its own `getValue` gave it, so the revival
        // below — which assumes an options array — must not touch it. `deserialize` is
        // the definition's chance to rebuild anything JSON could not carry.
        const definition = columns?.find((c) => String(c.key) === f.columnKey)?.filter;
        if (definition) {
            return definition.deserialize
                ? { ...f, value: definition.deserialize(f.value) }
                : f;
        }

        if (!Array.isArray(f.value)) return f;
        return { ...f, value: f.value.map((option) => reviveOption(option, f)) };
    });
}

/** Is there a stored filter config for this name? Answers before a grid exists. */
export function hasStoredFilters(persist: PersistFiltersOptions): boolean {
    const storage = resolveStorage(persist);
    if (!storage) return false;
    try {
        return Boolean(storage.getItem(filtersStorageKey(persist.name)));
    } catch {
        return false;
    }
}

/**
 * Read the stored filters, or `undefined` if there is nothing usable there.
 *
 * `undefined` and `[]` mean different things: nothing stored versus a stored decision to have
 * no filters. The first falls back to the `filters` option, the second overrides it.
 */
export function readStoredFilters<R>(
    persist: PersistFiltersOptions | undefined,
    columns?: readonly Column<R>[],
): Filter[] | undefined {
    return loadStoredFilters(persist, (filters) => reviveFilters(filters, columns), columns);
}

/** `reviveUnmarked` reads a config from before values were packed — only the grid has rows for it. */
function loadStoredFilters<R>(
    persist: PersistFiltersOptions | undefined,
    reviveUnmarked: (filters: readonly any[]) => Filter[],
    columns?: readonly Column<R>[],
): Filter[] | undefined {
    const storage = resolveStorage(persist);
    if (!storage || !persist) return undefined;

    try {
        const raw = storage.getItem(filtersStorageKey(persist.name));
        if (!raw) return undefined;
        const config = JSON.parse(raw);
        if (config && Array.isArray(config.filters)) {
            if (config.configVersion === FILTERS_CONFIG_VERSION) {
                return reviveEach(config.filters, columns, (option, filter) =>
                    holdsOptions(filter) ? unpackOption(option) : option,
                );
            }
            if (config.configVersion === UNMARKED_DATES_VERSION) {
                return reviveUnmarked(config.filters);
            }
        }
    } catch (e) {
        // A corrupt or foreign config is not worth throwing over — the grid renders unfiltered
        // and the next change overwrites it. Warn, because silence here is indistinguishable
        // from "the user had no filters".
        console.warn(
            `av-grid: could not restore filters from ${filtersStorageKey(persist.name)}:`,
            e,
        );
    }
    return undefined;
}

export function writeStoredFilters<R>(
    filters: readonly Filter[],
    persist: PersistFiltersOptions | undefined,
    /** Needed only to find a custom filter's `serialize`; omit for the built-in type. */
    columns?: readonly Column<R>[],
): void {
    const storage = resolveStorage(persist);
    if (!storage || !persist) return;

    try {
        const stored = filters.map((filter) => {
            const definition = columns?.find(
                (c) => String(c.key) === filter.columnKey,
            )?.filter;
            if (definition) {
                return definition.serialize
                    ? { ...filter, value: definition.serialize(filter.value) }
                    : filter;
            }
            const f = filter as AnyFilter;
            return holdsOptions(f) ? { ...f, value: f.value.map(packOption) } : f;
        });
        storage.setItem(
            filtersStorageKey(persist.name),
            JSON.stringify({ configVersion: FILTERS_CONFIG_VERSION, filters: stored }),
        );
    } catch (e) {
        // Quota, or a private-mode store that accepts nothing. Filtering still works; only
        // remembering it does not.
        console.warn("av-grid: could not persist filters:", e);
    }
}

/** The same value under the same name: the chip shows the name, so a new one is a change. */
function sameOption(a: any, b: any): boolean {
    return a === b || (a?.label === b?.label && sameValue(optionValue(a), optionValue(b)));
}

/**
 * The distinct values of one column, as options — what the popover shows when the host has not
 * said otherwise.
 *
 * Ported from the reference's *host* implementation (`GridEditor.onGetOptions`), which every
 * Persephone grid had to write for itself. Here it is the default, so `filterType: "options"`
 * needs no host code at all — an `onGetOptions` option remains for a host whose values do not
 * live in the rows.
 *
 * The options **cascade**: they are computed over the rows the *other* filters and the search
 * box have already left, so a value that would select nothing is never offered. Two divergences
 * from the reference, both deliberate: the grid's `searchString` narrows them too (it hides
 * rows just as a filter does), and `search` matches the option *labels* rather than being fed
 * back in as a row search, which is what the popover's search box means by it.
 */
export function defaultFilterOptions<R>(
    rows: readonly R[],
    columns: Column<R>[],
    filters: readonly Filter[],
    columnKey: string,
    search?: string,
    searchString?: string,
    filterColumns: readonly Column<R>[] = columns,
    withCounts = false,
): DisplayOption[] {
    const column = filterColumns.find((c) => String(c.key) === columnKey) ??
        columns.find((c) => String(c.key) === columnKey);
    const others = filters.filter((f) => f.columnKey !== columnKey);

    // By `valueKey`, as the row filter matches: every row has its own `Date` object for the same
    // date, and an option per object would be an option per row.
    const distinct = new Map<unknown, { value: any; count: number; lastRow: number }>();
    let n = 0;
    for (const row of filterRows(rows, columns, searchString, others, filterColumns)) {
        n++;
        // The same rule the row filter matches by: a computed column has no row property, so
        // its distinct values are the ones it displays.
        for (const value of optionFilterValues(row, column, columnKey)) {
            const key = valueKey(value);
            const known = distinct.get(key);
            if (!known) distinct.set(key, { value, count: 1, lastRow: n });
            // A row that holds the value twice is still one row.
            else if (known.lastRow !== n) {
                known.count++;
                known.lastRow = n;
            }
        }
    }

    const found = Array.from(distinct.values());
    found.sort((a, b) => compareValues(a.value, b.value));

    const options = found.map<DisplayOption>(({ value, count }) => ({
        ...(withCounts ? { count } : undefined),
        value,
        // Only when true. An option becomes the filter's value, which is what `getFilters()`
        // hands back and what persistence writes — `italic: false` on every one of them is
        // noise in both.
        ...(value === undefined || value === null ? { italic: true } : undefined),
        // Named rather than blank: a row reading `(null)` is a value you can choose, an empty
        // row is a rendering bug. `(empty)` for the empty string is applied by the list body,
        // which is where the same rule has to hold for host-supplied options too.
        //
        // The column's own formatting, so an option reads exactly as the cells it will keep — a
        // date option that said `Tue Jan 02 2024 00:00:00 GMT+…` against cells reading `1/2/2024`
        // is the same value twice over.
        label: valueLabel(value, column?.displayFormat),
    }));

    const words = searchWords(search);
    if (!words.length) return options;
    return options.filter((option) => {
        const label = option.label.toLowerCase();
        return words.every((word) => label.includes(word));
    });
}

/**
 * Two custom filter values, compared by content.
 *
 * A definition's `getValue` builds a fresh object every time, so `===` would report every
 * `setFilters` as a change — and a host echoing `onFiltersChange` straight back would then loop.
 * A value with a class instance in it has no exact text and is compared by its JSON for that
 * reason; what even JSON cannot take (a cycle) falls back to identity.
 */
function sameCustomValue(a: any, b: any): boolean {
    if (sameValue(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (exactText(a) !== undefined && exactText(b) !== undefined) return false;
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch {
        return false;
    }
}

/** `custom`: the column has its own `filter`, so an array is that filter's value, not options. */
function sameFilter(a: Filter, b: Filter, custom: boolean): boolean {
    if (a === b) return true;
    if (!b || a.columnKey !== b.columnKey || a.type !== b.type) return false;

    const av = (a as AnyFilter).value;
    const bv = (b as AnyFilter).value;
    if (custom || !Array.isArray(av) || !Array.isArray(bv)) return sameCustomValue(av, bv);
    return av.length === bv.length && av.every((o, i) => sameOption(o, bv[i]));
}

export class FiltersModel<R> {
    readonly model: AVGridModel<R>;

    constructor(model: AVGridModel<R>) {
        this.model = model;

        // Stored filters win over the `filters` option: the option is the grid's default, the
        // stored list is what this user last chose. Only when nothing is stored does the
        // option apply — which is also what makes `persistFilters` safe to add to an existing
        // grid without changing its first render.
        const stored = loadStoredFilters(
            model.options.persistFilters,
            (filters) => reviveUnmarkedFilters(filters, this.columns, model.options.rows),
            this.columns,
        );
        if (stored) this.model.options.filters = this.restore(stored);
    }

    /**
     * Validate stored filters one at a time, dropping what no longer fits.
     *
     * Host input is validated loudly, because a typo there is a bug the author can fix.
     * Storage is different: a filter written months ago against a column that has since been
     * renamed is not a bug in today's code, and throwing out of `create()` over it would take
     * the whole grid down. So each is checked alone and a casualty is warned about.
     */
    private restore(stored: readonly Filter[]): Filter[] {
        const kept: Filter[] = [];
        for (const filter of stored) {
            try {
                kept.push(...this.validate([filter]));
            } catch (e) {
                console.warn(
                    `av-grid: dropping stored filter for column "${filter?.columnKey}":`,
                    e instanceof Error ? e.message : e,
                );
            }
        }
        return kept;
    }

    /** The applied filters, normalized. Treat as read-only; `setFilters` replaces it. */
    get filters(): Filter[] {
        return this.model.options.filters ?? [];
    }

    getFilters(): Filter[] {
        return [...this.filters];
    }

    filterFor(columnKey: string): Filter | undefined {
        return this.filters.find((f) => f.columnKey === columnKey);
    }

    /** Does this column have a filter on it? The header cell's funnel reads this. */
    isFiltered(columnKey: string): boolean {
        return this.filters.some((f) => f.columnKey === columnKey);
    }

    /**
     * The filter on this column, or a blank normalized one — what the popover opens onto.
     *
     * A column with no filter yet still has a `columnName`, a `type` and a `displayFormat`, so
     * the popover never has to reach back to the column set to find out what it is editing.
     */
    filterOrDefault(columnKey: string): Filter {
        const existing = this.filterFor(columnKey);
        return existing ?? this.validate([{ columnKey }])[0];
    }

    /**
     * The options to offer for one column — the host's `onGetOptions`, or the distinct values
     * of the column when there is none.
     *
     * Handed the *other* filters, never this column's own: a checklist that excluded the values
     * you had already unticked could never be used to tick them back on.
     */
    getOptions(
        columnKey: string,
        search?: string,
    ): DisplayOption[] | Promise<DisplayOption[]> {
        // The *visible* columns, deliberately: the cascade describes what is on screen, and a
        // host's `onGetOptions` is told about the same columns the user is looking at. The other
        // filters are resolved over the full set though — a filter on a hidden column narrows the
        // cascade exactly as it narrows the rows.
        const columns = this.model.data.columns;
        const others = this.filters.filter((f) => f.columnKey !== columnKey);
        const host = this.model.options.onGetOptions;
        if (host) return host(columns, others, columnKey, search);

        const found = defaultFilterOptions(
            this.model.options.rows,
            columns,
            this.filters,
            columnKey,
            search,
            this.model.options.searchString,
            this.model.options.columns,
        );
        if (this.model.models.columns.columnByKey(columnKey)) return found;

        // The column is gone, and its values usually with it. What the filter holds is offered all
        // the same, so that the user can see it and take a value out.
        const inRows = found.filter((option) => option.value !== undefined);
        const known = valueTest(inRows.map((option) => option.value));
        const value = this.filterFor(columnKey)?.value;
        const held = (Array.isArray(value) ? (value as DisplayOption[]) : []).filter(
            (option) => !known(optionValue(option)),
        );
        return [...held, ...inRows];
    }

    setFilters = (filters: readonly Filter[] | undefined): void => {
        const next = this.validate(filters);
        if (this.same(next, this.filters)) return;
        this.model.options.filters = next;
        this.filtersChanged();
    };

    /**
     * Upsert one filter by `columnKey`, or remove it when the value is empty.
     *
     * The reference's `onApplyFilter`, and the reason the popover needs no separate remove
     * path: applying an empty selection removes the filter instead of filtering to nothing.
     *
     * ```js
     * grid.applyFilter({ columnKey: "status", value: ["open"] });   // apply
     * grid.applyFilter({ columnKey: "status" });                    // remove
     * ```
     */
    applyFilter = (filter: Filter): void => {
        const [normalized] = this.validate([filter]);
        const value = (normalized as AnyFilter).value;
        if (value === undefined || value === null || (Array.isArray(value) && !value.length)) {
            this.removeFilter(normalized.columnKey);
            return;
        }

        const current = this.filters;
        const exists = current.some((f) => f.columnKey === normalized.columnKey);
        this.model.options.filters = exists
            ? current.map((f) =>
                  f.columnKey === normalized.columnKey ? normalized : f,
              )
            : [...current, normalized];
        this.filtersChanged();
    };

    removeFilter = (columnKey: string): void => {
        const current = this.filters;
        const next = current.filter((f) => f.columnKey !== columnKey);
        if (next.length === current.length) return;
        this.model.options.filters = next;
        this.filtersChanged();
    };

    clearFilters = (): void => {
        if (!this.filters.length) return;
        this.model.options.filters = [];
        this.filtersChanged();
    };

    /**
     * The columns a filter is resolved against: the **full** set, `hidden` ones included. A
     * filter names a column, not a cell on screen — hiding the column must not make the filter
     * "unknown" (which is what happened when this read `data.columns`, the visible set). This is
     * also the set `validateOptions` uses at `create()`, so mount and update agree. And it is
     * always there, including while this model's own constructor runs, before the data model has
     * built the visible set.
     */
    private get columns(): Column<R>[] {
        return this.model.options.columns;
    }

    private validate = (filters: readonly Filter[] | undefined): Filter[] =>
        validateFilters<R>(filters, this.columns, this.filters);

    /**
     * Same filters? A `setFilters` that changes nothing must not re-run the pipeline — a host
     * echoing `onFiltersChange` straight back would otherwise loop, and re-filtering 100k rows
     * is not free.
     *
     * Compared by value rather than by identity, because it has to be: `getFilters()` hands
     * back a normalized copy, and `setFilters()` normalizes again on the way in, so the very
     * round-trip this guards against never produces the same objects.
     */
    private same = (a: readonly Filter[], b: readonly Filter[]): boolean =>
        a.length === b.length &&
        a.every((f, i) => {
            const column = this.columns.find((c) => String(c.key) === f.columnKey);
            return sameFilter(f, b[i], column?.filter !== undefined);
        });

    private filtersChanged = (): void => {
        writeStoredFilters(
            this.filters,
            this.model.options.persistFilters,
            this.columns,
        );
        // `refilterRows`, not `updateRows`: a filter change ends an editing freeze, because the
        // order the freeze was holding steady is the one the filter has just replaced.
        this.model.models.focus.keepInView(this.model.models.rows.refilterRows);
        this.model.options.onFiltersChange?.(this.getFilters());
        // The filter bar redraws from this. Internal, and separate from the host callback above,
        // so a host passing `onFiltersChange` does not displace the bar's own subscription.
        this.model.events.onFiltersChanged.send(this.getFilters());
        // The header row carries the funnel state, and `updateRows` has already marked
        // everything — but a frozen grid short-circuits that, so mark it explicitly.
        this.model.update({ rows: [0] });
    };
}
