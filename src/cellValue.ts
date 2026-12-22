/**
 * What a value *is*: how it reads, what typed text becomes, which of two comes first, and when two
 * are the same.
 *
 * | Question | Function |
 * |---|---|
 * | **show** — what does it read as? | `formatDisplayValue`, `columnDisplayValue`, `columnDisplayText`, `cellText`, `copyText`, `valueLabel` |
 * | **parse** — what does this column make of a typed or pasted text? | `parseValue`, `defaultValidate`, `gridBoolean` |
 * | **compare** — which one sorts first? | `compareValues`, `defaultCompare` |
 * | **equal** — are they the same value? | `valueKey`, `sameValue`, `valueTest`; `exactText`, and `packValue` with `unpackValue` to carry one through JSON |
 *
 * Every other module asks here. The answers used to be written down once per consumer — the cell,
 * the filter list, the row filter, the clipboard, the editor — and `0`, `NaN`, dates and objects
 * came out differently in each. The table of cases is in `cellValue.test.ts`; a new kind of value
 * is a new row there.
 */

import { isNullOrUndefined, memorize } from "./core/utils";
import type { Column, DisplayFormat, RowCompare } from "./types";

// ---------------------------------------------------------------------------
// Show
// ---------------------------------------------------------------------------

/** A calendar day without a time. `new Date(text)` reads it as UTC, a day early west of Greenwich. */
const dayOnly = /^\d{4}-\d{2}-\d{2}$/;

function readDate(value: unknown): Date | undefined {
    if (value instanceof Date) return value;
    if (typeof value !== "string") return undefined;
    const date = new Date(dayOnly.test(value) ? `${value}T00:00:00` : value);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * A value as text. A format says how to write the values it is for; any other value is written as
 * it is, because an empty cell would hide it.
 */
export function formatDisplayValue(
    value: any,
    format: DisplayFormat = "text",
): string {
    if (typeof value === "string" && format === "text") return value;
    if (isNullOrUndefined(value)) return "";

    if (format === "date" || format === "dateTime") {
        const date = readDate(value);
        if (date) {
            return format === "date" ? date.toLocaleDateString() : date.toLocaleString();
        }
    } else if (format === "phone") {
        const digits = String(value);
        if (/^\d{10}$/.test(digits)) {
            return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
        }
    }

    return value instanceof Date ? value.toLocaleString() : String(value);
}

/** The value a cell shows: the column's own formatter, then `displayFormat`, then raw. */
export function columnDisplayValue<R>(column: Column<R>, row: R): any {
    if (column.formatValue) return column.formatValue(column, row);

    return column.displayFormat
        ? formatDisplayValue(row[column.key as keyof R], column.displayFormat)
        : row[column.key as keyof R];
}

/** The text of a cell without a `render`, as it is on screen. `value` is `row[column.key]`. */
export function cellText<R>(column: Column<R>, row: R, value: unknown): string {
    if (column.formatValue || column.displayFormat) {
        return formatDisplayValue(columnDisplayValue(column, row));
    }
    if (value === 0 && column.hideZero) return "";
    return formatDisplayValue(value);
}

/** The text a column shows for a row: what its cells read as, unless `render` draws them. */
export function columnDisplayText<R>(column: Column<R>, row: R): string {
    return cellText(column, row, row[column.key as keyof R]);
}

/**
 * Does only `render` know what the cells of a column say? A `formatValue` or a `displayFormat` beside
 * it is the plain text of what it draws.
 */
export function readsAsRendered<R>(
    column: Column<R>,
): column is Column<R> & Required<Pick<Column<R>, "render">> {
    return Boolean(column.render && !column.formatValue && !column.displayFormat);
}

/**
 * A value as clipboard text: what it reads as, for one cell and for a range alike. Only an object
 * is written differently from the screen, as JSON, because `[object Object]` says nothing.
 */
export function copyText(value: unknown): string {
    if (typeof value === "object" && value !== null && !(value instanceof Date)) {
        try {
            return JSON.stringify(value) ?? String(value);
        } catch {
            // A cycle, or a `bigint` inside.
            return String(value);
        }
    }
    return formatDisplayValue(value);
}

/** The name of a value in a filter's list and on its chip. A missing value has a name of its own. */
export function valueLabel(value: unknown, format?: DisplayFormat): string {
    if (value === undefined) return "(undefined)";
    if (value === null) return "(null)";
    return formatDisplayValue(value, format);
}

/** `"false"`, `"no"` and `"0"` read as false, so a CSV-ish string column can drive a boolean cell. */
export function falseString(v: any): boolean {
    if (!v || typeof v !== "string") return false;
    const text = v.toLowerCase();
    return text === "false" || text === "no" || text === "0";
}

export function gridBoolean(v: any): boolean {
    return Boolean(v && !falseString(v));
}

// ---------------------------------------------------------------------------
// Parse
// ---------------------------------------------------------------------------

/** The options a value has to be one of. A list that is only suggested, or not known yet, is none. */
export function strictOptions(column: Column<any>): any[] | undefined {
    return Array.isArray(column.options) && !column.freeText ? column.options : undefined;
}

function numberIn(value: unknown): number | undefined {
    if (typeof value === "number") return value;
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const n = Number(value);
    return Number.isNaN(n) ? undefined : n;
}

/**
 * The option that `value` names, or `undefined`. The option itself is returned, so the cell gets a
 * value of the option's type: `"2"` pasted over the options `[1, 2, 3]` is the number `2`.
 */
function findOption(column: Column<any>, options: any[], value: unknown): unknown {
    const same = options.find((o) => sameValue(o, value));
    if (same !== undefined) return same;

    if (typeof value === "string") {
        const named = options.find(
            (o) => String(o) === value || formatDisplayValue(o, column.displayFormat) === value,
        );
        if (named !== undefined) return named;
    }

    const typed = column.dataType === "boolean" ? gridBoolean(value) : numberIn(value);
    return typed === undefined ? undefined : options.find((o) => o === typed);
}

/**
 * What a column makes of a value that was typed, pasted or set, when it has no `validate`.
 * `undefined` means the value is refused.
 *
 * - A column with a strict list of `options` takes one of them, or a blank.
 * - A `"number"` column always gets a number from text: `0` when the text is not one, and `0` when
 *   it is empty. `undefined`, which is what the Delete key passes, and `null` are not text: they
 *   clear the cell. So does an empty text when the column has options and `0` is not one.
 * - A column without a `dataType` keeps what it holds. A cell that held a number (`previous`) gets a
 *   number from a text that is one: an editor always hands back a string, and one edit would turn a
 *   numeric column into one that sorts "10" before "9". A text that is not a number stays text.
 */
export function parseValue(column: Column<any>, value: any, previous?: unknown): any {
    const options = strictOptions(column);
    if (options && !isNullOrUndefined(value) && value !== "") {
        return findOption(column, options, value);
    }

    switch (column.dataType) {
        case "boolean":
            return gridBoolean(value);
        case "number": {
            if (isNullOrUndefined(value)) return null;
            if (options && !options.some((o) => o === 0)) return null;
            const n = Number(value);
            return Number.isNaN(n) ? 0 : n;
        }
        case undefined:
            if (typeof previous === "number" && typeof value === "string") {
                const n = numberIn(value);
                return Number.isFinite(n) ? n : value;
            }
            return value;
        default:
            return value;
    }
}

/** What the grid makes of an edited value when the column has no `validate`. See `parseValue`. */
export function defaultValidate<R>(col: Column<R>, _row: R, val: any): any {
    return parseValue(col, val);
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

/**
 * Where each kind of value sorts, ascending. A comparator that calls two values of different kinds
 * equal is not an order at all, and the whole column comes out unsorted.
 */
const enum Rank {
    Missing,
    Number,
    NotANumber,
    Date,
    InvalidDate,
    Text,
    Boolean,
    Other,
}

function rankOf(value: any): Rank {
    if (isNullOrUndefined(value)) return Rank.Missing;
    switch (typeof value) {
        case "number":
            return Number.isNaN(value) ? Rank.NotANumber : Rank.Number;
        case "bigint":
            return Rank.Number;
        case "string":
            return Rank.Text;
        case "boolean":
            return Rank.Boolean;
        default:
            if (!(value instanceof Date)) return Rank.Other;
            return Number.isNaN(value.getTime()) ? Rank.InvalidDate : Rank.Date;
    }
}

/**
 * The order of any two values: missing ones first, then numbers, dates, text and booleans, each
 * among its own kind. The ordinary cases come first, because a sort of 100,000 rows asks this about
 * two million times.
 */
export function compareValues(left: any, right: any): number {
    if (typeof left === "number" && typeof right === "number") {
        const difference = left - right;
        // Not a number for `NaN` itself, and for two equal infinities.
        if (difference === difference) return difference;
    } else if (typeof left === "string" && typeof right === "string") {
        return left.localeCompare(right);
    } else if (typeof left === "boolean" && typeof right === "boolean") {
        return Number(left) - Number(right);
    } else if (left instanceof Date && right instanceof Date) {
        const difference = left.getTime() - right.getTime();
        if (difference === difference) return difference;
    }

    const rank = rankOf(left);
    const byRank = rank - rankOf(right);
    if (byRank) return byRank;
    // Numbers without a difference: a `bigint`, or two infinities.
    if (rank === Rank.Number) return left < right ? -1 : left > right ? 1 : 0;
    return 0;
}

/**
 * A comparator for one property, memorized by key so a re-sort reuses the same function
 * identity — which matters because `AVGridData.rowCompare` change detection is by identity.
 */
export const defaultCompare = memorize((propertyKey?: string) =>
    propertyKey
        ? (left: any, right: any): number =>
              compareValues(left[propertyKey], right[propertyKey])
        : compareValues,
) as (propertyKey?: string) => RowCompare;

// ---------------------------------------------------------------------------
// Equal
// ---------------------------------------------------------------------------

/**
 * What a value is the same *as*, for a `Set` or a `Map`: a date is its instant and an object its
 * content, so two objects read from two rows, or before and after a reload, are one value. `NaN`
 * equals itself, and `1` is not `"1"`.
 */
export function valueKey(value: unknown): unknown {
    if (typeof value !== "object" || value === null) return value;
    // The leading NUL keeps the keys apart from the texts a cell may hold.
    if (value instanceof Date) return `\0date:${value.getTime()}`;
    const content = exactText(value);
    return content === undefined ? value : `\0${content}`;
}

export function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    return Object.is(valueKey(a), valueKey(b));
}

/**
 * Is a value one of `values`? For a test that runs once per row: the values are looked up, not gone
 * through, and dates are kept as numbers because a `valueKey` for each row's date costs a text.
 */
export function valueTest(values: readonly unknown[]): (value: unknown) => boolean {
    const keys = new Set<unknown>();
    const instants = new Set<number>();
    for (const value of values) {
        if (value instanceof Date) instants.add(value.getTime());
        else keys.add(valueKey(value));
    }
    return (value) =>
        typeof value === "object" && value instanceof Date
            ? instants.has(value.getTime())
            : keys.has(valueKey(value));
}

/**
 * A value written as text, exactly: two values have the same text when they have the same content.
 * `undefined` for something that cannot be written down: a function, a class instance, a cycle.
 */
export function exactText(value: unknown): string | undefined {
    try {
        return JSON.stringify(packValue(value));
    } catch {
        return undefined;
    }
}

/**
 * A value as something JSON can carry, with what JSON loses — `undefined`, `NaN`, the infinities,
 * `bigint`, `Date` and `RegExp`, at any depth. Each of those, and every array and object, is an
 * array that starts with its kind. Throws for what has no such form.
 */
export function packValue(value: unknown): unknown {
    switch (typeof value) {
        case "string":
        case "boolean":
            return value;
        case "number":
            return Number.isFinite(value) ? value : ["number", String(value)];
        case "undefined":
            return ["undefined"];
        case "bigint":
            return ["bigint", String(value)];
        case "object": {
            if (value === null) return null;
            // An invalid date has no number, and JSON writes `null` for it.
            if (value instanceof Date) return ["date", value.getTime()];
            if (value instanceof RegExp) return ["regexp", [value.source, value.flags]];
            if (Array.isArray(value)) return ["array", value.map(packValue)];
            const proto = Object.getPrototypeOf(value);
            // The prototype of a plain object, from this window or from another one.
            if (proto !== null && Object.getPrototypeOf(proto) !== null) break;
            return [
                "object",
                Object.entries(value).flatMap(([key, v]) =>
                    v === undefined ? [] : [[key, packValue(v)]],
                ),
            ];
        }
    }
    throw new TypeError("av-grid: this value has no text form.");
}

/** The value behind a `packValue`: a new one on every call, so nothing is shared between cells. */
export function unpackValue(packed: any): unknown {
    if (!Array.isArray(packed)) return packed;
    const [kind, content] = packed;
    switch (kind) {
        case "number":
            return Number(content);
        case "undefined":
            return undefined;
        case "bigint":
            return BigInt(content);
        case "date":
            return new Date(content ?? NaN);
        case "regexp":
            return new RegExp(content[0], content[1]);
        case "array":
            return content.map(unpackValue);
        case "object":
            return Object.fromEntries(content.map(([key, v]: [string, unknown]) => [key, unpackValue(v)]));
        default:
            throw new TypeError(`av-grid: unknown kind of value "${kind}".`);
    }
}
