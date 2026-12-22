/**
 * Row filtering, the search words, and the small questions asked about columns and sorts.
 *
 * Ported from `AVGrid/avGridUtils.ts`. What a single value reads as, sorts as and equals is in
 * `cellValue.ts`.
 *
 * `filterRows` is ported in full even though the filter *models* arrive in task 15: the
 * search-string half is useful now, and having the shape settled means task 15 wires filters
 * in rather than rewriting this.
 */

import { recordsToCsv } from "./core/csv";
import { columnDisplayValue, formatDisplayValue, valueTest } from "./cellValue";
import type {
    Column,
    Filter,
    SortColumn,
    TextFilterOp,
    TextFilterValue,
} from "./types";

/**
 * A filter paired with the column it names, resolved once for the whole pass rather than
 * once per row — the difference between one lookup and a hundred thousand.
 */
interface ResolvedFilter<R> {
    filter: Filter;
    column?: Column<R>;
    /**
     * A `"text"` filter's needle, lowercased once for the whole pass. Derived here rather than
     * stored in the value: `TextFilterValue` is public surface a host reads to build a server
     * predicate, and it is persisted — a derived field there would outlive its purpose.
     */
    needle?: string;
    /** A `"text"` filter's operator, read once per pass beside the needle. */
    op?: TextFilterOp;
    /** Is this value one that an options filter keeps? Absent when nothing is selected. */
    selected?: (value: unknown) => boolean;
}

function filterValue<R>(row: R, resolved: ResolvedFilter<R>): any {
    const { filter, column } = resolved;
    // A computed column has no row property to compare, so it is matched by what it *shows* —
    // the same rule the clipboard already copies by. `formatValue` only; `render` is not
    // called here, because it may return an element and it is host code inside the row loop.
    return column?.formatValue
        ? column.formatValue(column, row)
        : row[filter.columnKey as keyof R];
}

/** What the cell reads as, which is what a `"text"` filter and the search look at. */
function shownText<R>(row: R, { filter, column }: ResolvedFilter<R>): string {
    return formatDisplayValue(
        column ? columnDisplayValue(column, row) : (row as any)?.[filter.columnKey],
    );
}

/** The option values and row matching share this projection for multi-valued columns. */
export function optionFilterValues<R>(row: R, column: Column<R> | undefined, key: string): readonly unknown[] {
    if (column?.filterValues) {
        const values = column.filterValues(row);
        return Array.isArray(values) ? values : [];
    }
    return [column?.formatValue ? column.formatValue(column, row) : (row as any)?.[key]];
}

/**
 * The value one entry of an options filter selects.
 *
 * An entry is normally a `DisplayOption`, but `filterRows` and `setFilters` are public and a
 * hand-written call may pass bare values. An option that says what it is called and has no `value`
 * is the option `(undefined)` after a trip through JSON, which drops such a property.
 */
export function optionValue(option: any): unknown {
    if (option === null || typeof option !== "object" || option instanceof Date) return option;
    if ("value" in option) return option.value;
    return isValuelessOption(option) ? undefined : option;
}

const OPTION_FIELDS = new Set(["label", "italic", "count"]);

export function isValuelessOption(option: any): boolean {
    return (
        option !== null &&
        typeof option === "object" &&
        typeof option.label === "string" &&
        Object.keys(option).every((field) => OPTION_FIELDS.has(field))
    );
}

function filtersMatch<R>(row: R, filters?: ResolvedFilter<R>[]): boolean {
    let match = true;

    if (filters?.length) {
        for (const resolved of filters) {
            const filter = resolved.filter;
            const column = resolved.column;

            // A column with its own `filter` owns the whole row test: no value is read for it,
            // because a custom filter may compare several properties or none. Resolved once for
            // the pass, so this is a property read rather than a lookup per row.
            const definition = column?.filter;
            if (definition) {
                const value = filter.value;
                // `match` may be absent only under `externalFilter`, where this pass receives
                // no filters at all — but a hand-written `filterRows` call can still get here,
                // and a definition that cannot test a row keeps it.
                if (
                    value !== undefined &&
                    value !== null &&
                    definition.match &&
                    !definition.match(value, row, column!)
                ) {
                    match = false;
                }
                if (!match) break;
                continue;
            }

            switch (filter.type ?? "options") {
                case "options": {
                    // An empty selection filters nothing — the model removes such a filter
                    // rather than showing an empty grid, and this is the same rule one level
                    // down, for anyone calling `filterRows` directly.
                    const selected = resolved.selected;
                    if (selected) {
                        match = column?.filterValues
                            ? optionFilterValues(row, column, filter.columnKey).some(selected)
                            : selected(filterValue(row, resolved));
                    }
                    break;
                }
                case "text": {
                    // The needle was resolved for the pass; no needle means no (or empty) text,
                    // which filters nothing. The haystack is the *displayed* text — the same
                    // `formatValue` → `displayFormat` → `row[key]` projection the search box
                    // matches — so a date column filters by what its cells actually read.
                    //
                    // The two state operators come first: they have no needle by definition, and
                    // "empty" is the same displayed text, empty after trim — so a nullish cell, an
                    // empty string, whitespace, and a formatter that produced nothing all read as
                    // empty, and `notBlank` is the exact complement.
                    const op = resolved.op;
                    const needle = resolved.needle;
                    if (op === "blank" || op === "notBlank") {
                        const empty = shownText(row, resolved).trim().length === 0;
                        match = op === "blank" ? empty : !empty;
                    } else if (needle !== undefined) {
                        const hay = shownText(row, resolved).toLowerCase();
                        if (op === "equals") {
                            match = hay === needle;
                        } else if (op === "startsWith") {
                            match = hay.startsWith(needle);
                        } else {
                            match = hay.includes(needle);
                        }
                    }
                    break;
                }
            }

            if (!match) break;
        }
    }

    return match;
}

function searchStringMatch<R>(
    row: R,
    columns: Column<R>[],
    searchLower?: string,
): boolean {
    if (searchLower) {
        return columns.some((c) => {
            // The text on screen, not the raw property: a computed column — one with a
            // `formatValue` and no row property behind it — is on screen, so a search that
            // could not match it was a search the user could see failing. Deferred from task
            // 13 to here because it puts a host callback inside the row loop; measured on the
            // board rather than assumed, and it only runs while a search is active.
            const value = formatDisplayValue(columnDisplayValue(c, row));

            return value !== "" && value.toLowerCase().includes(searchLower);
        });
    }
    return true;
}

const NO_WORDS: string[] = [];

/**
 * The words of a search string, lowercased — the one definition of what a word is.
 *
 * Both halves of the search read this: `filterRows` below decides which rows survive, and
 * `highlightMarkup` decides what is painted in the accent colour inside them. They have to
 * agree, or a row is kept for a word the cell then does not mark.
 *
 * Split on any whitespace rather than on `" "` alone — a search pasted from elsewhere can
 * carry a tab or a newline, and splitting on the space only would have made the whole thing
 * one word that matches nothing.
 *
 * Returns the *same empty array* for every empty search, so the common case — no search —
 * allocates nothing however often it is asked.
 */
export function searchWords(searchString: string | undefined): string[] {
    if (!searchString) return NO_WORDS;
    const words = searchString.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? words : NO_WORDS;
}

/**
 * Narrow `rows` to those matching every word of `searchString` and every applied `filter`.
 *
 * Returns the *same array* when there is nothing to apply, which is what lets `setRows()` on
 * an unfiltered 100k-row grid avoid copying anything.
 *
 * `columns` is what the search runs over; `filterColumns`, when given, is what each filter's
 * column is looked up in, and defaults to `columns`. The grid passes its visible columns as the
 * first and its full column set as the second, so a filter on a `hidden` column still resolves
 * to its column — and matches by that column's `formatValue` or `filter` definition — while the
 * search stays over what is on screen.
 */
export function filterRows<R>(
    rows: readonly R[],
    columns: Column<R>[],
    searchString?: string,
    filters?: Filter[],
    filterColumns: readonly Column<R>[] = columns,
): readonly R[] {
    if (!searchString?.length && !filters?.length) {
        return rows;
    }
    const searchLower = searchWords(searchString);

    const resolved = filters?.length
        ? filters.map<ResolvedFilter<R>>((filter) => {
              const column = filterColumns.find(
                  (c) => String(c.key) === filter.columnKey,
              );
              // A text filter's needle is lowercased here, once per pass — never per row, and
              // never written into the value, which is public and persisted. A bare string is
              // read too: `filterRows` is public and a hand-written call may skip the
              // normalization that would have wrapped it.
              const raw =
                  !column?.filter &&
                  (filter.type ?? column?.filterType) === "text"
                      ? (filter.value as TextFilterValue | string | undefined)
                      : undefined;
              const text = typeof raw === "string" ? raw : raw?.text;
              const op: TextFilterOp | undefined =
                  raw === undefined ? undefined : typeof raw === "string" ? "contains" : raw.op;
              return {
                  filter,
                  column,
                  op,
                  needle: text ? text.toLowerCase() : undefined,
                  selected:
                      !column?.filter && Array.isArray(filter.value) && filter.value.length
                          ? valueTest(filter.value.map(optionValue))
                          : undefined,
              };
          })
        : undefined;

    return rows.filter((r) => {
        if (!r) return false;
        const sMatch =
            !searchLower.length ||
            searchLower.every((s) => searchStringMatch(r, columns, s));
        return sMatch && (!resolved?.length || filtersMatch(r, resolved));
    });
}

/** Where a column stands and how wide it is. No search and no filter depends on it. */
const LAYOUT_FIELDS: ReadonlySet<string> = new Set<keyof Column>(["width", "hidden"]);

/**
 * Everything the columns say to a `filterRows` with these arguments, written out flat: while it is
 * the same, item by item, the same rows pass. With neither a search nor a filter it always is.
 *
 * All that a column says and not a list of fields, because `formatValue` and a filter's `match` are
 * handed the whole column. Written out, because a host may change a column object in place.
 */
export function filterInputs<R>(
    columns: readonly Column<R>[],
    searchString?: string,
    filters?: readonly Filter[],
    filterColumns: readonly Column<R>[] = columns,
): unknown[] {
    // By key, because a row passes or not whichever column is searched first.
    const searched = searchWords(searchString).length
        ? [...columns].sort((a, b) => (String(a.key) < String(b.key) ? -1 : 1))
        : [];
    const filtered = (filters ?? []).map(({ columnKey }) =>
        filterColumns.find((c) => String(c.key) === columnKey),
    );
    // Two lists: hiding a filtered column takes it out of the search and not out of the filter.
    return [searched.length, ...[...searched, ...filtered].flatMap(columnFacts)];
}

function columnFacts<R>(column: Column<R> | undefined): unknown[] {
    const facts = Object.entries(column ?? {}).filter(([name]) => !LAYOUT_FIELDS.has(name));
    return [facts.length, ...facts.flat()];
}

/**
 * Gather same-`group` columns together, stably: each group stays anchored where it first
 * appears, ungrouped columns keep their positions relative to the groups around them. Returns
 * the **same array** when nothing moves, so change detection by identity keeps working.
 *
 * This is normalization, not validation — an interleaved group order is the author's model of
 * "the order was prepared as a view, fix the accidents", so mixing is repaired rather than
 * raised on.
 */
export function gatherByGroup<T extends { group?: string }>(columns: T[]): T[] {
    const buckets: T[][] = [];
    const byGroup = new Map<string, T[]>();

    for (const col of columns) {
        const group = col.group;
        if (group === undefined) {
            buckets.push([col]);
        } else {
            const existing = byGroup.get(group);
            if (existing) existing.push(col);
            else {
                const bucket = [col];
                byGroup.set(group, bucket);
                buckets.push(bucket);
            }
        }
    }

    const out = buckets.flat();
    const moved = out.some((col, i) => col !== columns[i]);
    return moved ? out : columns;
}

/**
 * The sort as a list, whichever arity the state holds. `[]` for unsorted. The one place the
 * `SortColumn | readonly SortColumn[]` union is unpacked — every internal reader goes through
 * this instead of branching on `Array.isArray` itself.
 */
export function sortAsList(
    sort: SortColumn | readonly SortColumn[] | undefined,
): readonly SortColumn[] {
    if (sort === undefined) return EMPTY_SORT;
    return Array.isArray(sort) ? sort : [sort as SortColumn];
}

const EMPTY_SORT: readonly SortColumn[] = [];

/**
 * Element-by-element equality of two sort states. This guard is what makes `sort={sort}`
 * through the React wrapper terminate — the echoed value compares equal and the setter
 * returns early. Compare *values*, never identities: the host's array is rebuilt every render.
 */
export function sortEquals(
    a: SortColumn | readonly SortColumn[] | undefined,
    b: SortColumn | readonly SortColumn[] | undefined,
): boolean {
    const left = sortAsList(a);
    const right = sortAsList(b);
    return (
        left.length === right.length &&
        left.every(
            (s, i) => s.key === right[i].key && s.direction === right[i].direction,
        )
    );
}

/**
 * The same columns, in the same order? Each pair is compared property by property and not deeper:
 * `render` and the other hooks are functions, so their identity is all there is to compare.
 *
 * `ColumnsModel.setColumns` reports a change by this. It is to `onColumnsChange` what `sortEquals`
 * is to `onSortChange`: without it, a host that sends the reported columns back never stops.
 */
export function columnsEqual<R>(
    a: readonly Column<R>[],
    b: readonly Column<R>[],
): boolean {
    return a.length === b.length && a.every((column, i) => sameColumn(column, b[i]));
}

function sameColumn(a: Record<string, any>, b: Record<string, any>): boolean {
    if (a === b) return true;
    return (
        Object.keys(a).every((key) => Object.is(a[key], b[key])) &&
        Object.keys(b).every((key) => key in a || b[key] === undefined)
    );
}

/**
 * Left pinning is one question split in two — this one is **geometry**: is the column in the
 * left sticky band? Both spellings put it there. Everything positional asks this: the engine's
 * `stickyLeft` count, the `data-pinned` attribute, `draggable` (a sticky column cannot be
 * dragged out of the band, nor another dragged in), the reorder band hit-test.
 *
 * Whether the column is *data* is the other question — `isChromeColumn` below. Until task 53
 * the two were deliberately fused ("`pinned: "left"` is exactly `isStatusColumn`"); a consumer's
 * identity column — sticky, first, but resizable, focusable, copied — is what split them.
 */
export function isPinnedLeft(column: {
    isStatusColumn?: boolean;
    pinned?: "left" | "right";
}): boolean {
    return column.isStatusColumn === true || column.pinned === "left";
}

/**
 * The **behavior** half of left pinning: is this column chrome — the selection checkbox, a row
 * number — rather than data? Chrome is not focusable, not editable, not copied, has no filter
 * funnel and no resize grip. Only `isStatusColumn: true` means chrome; a column that is merely
 * `pinned: "left"` is a data column that happens to be sticky, like `pinned: "right"` always was.
 */
export function isChromeColumn(column: { isStatusColumn?: boolean }): boolean {
    return column.isStatusColumn === true;
}

/** Can a value be entered into this column, in a grid that is editable? Not into chrome. */
export function isEditableColumn(column: {
    readonly?: boolean;
    isStatusColumn?: boolean;
}): boolean {
    return !column.readonly && !isChromeColumn(column);
}

/** Length of the trailing `pinned: "right"` run — the engine's `stickyRight` count. */
export function trailingPinnedRight(
    columns: readonly { pinned?: "left" | "right" }[],
): number {
    let count = 0;
    for (let i = columns.length - 1; i >= 0 && columns[i].pinned === "right"; i--) {
        count++;
    }
    return count;
}

export function rowsToCsvText<R>(
    rows?: readonly R[],
    columns?: Column<R>[],
    withHeaders?: boolean,
    tabDelimiter?: boolean | string,
): string | undefined {
    if (!rows?.length || !columns?.length) return undefined;

    const names = columns.map((c) => c.name ?? String(c.key));
    // Keyed by index, not by name: two columns may share a name — and a computed column has no
    // row property at all — so the name is not a usable identity. The labels go to `headerNames`.
    const keys = columns.map((_, i) => String(i));

    const records = rows.map((row) =>
        columns.reduce<{ [key: string]: any }>((acc, c, i) => {
            acc[keys[i]] = columnDisplayValue(c, row);
            return acc;
        }, {}),
    );

    return recordsToCsv(records, keys, {
        header: withHeaders,
        headerNames: names,
        delimiter: tabDelimiter === true ? "\t" : (tabDelimiter as string),
    });
}
