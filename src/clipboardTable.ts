/**
 * What is on the clipboard, as a table of cells.
 *
 * Text is what every application understands, and it loses what a cell held: a missing number reads
 * as an empty text, a date as its local spelling, and one cell with a line break in it looks like
 * two rows. So a copy made by a grid also carries its **values**, under a type only a grid reads:
 *
 * | Copied with | Where the values are |
 * |---|---|
 * | the keyboard (a native `copy` event) | on the clipboard, as `GRID_CLIPBOARD_TYPE` |
 * | the menu or `copySelection()` | in this page's memory — the async API takes plain text everywhere, and a type of one's own almost nowhere |
 *
 * **The values belong to one text.** They carry its fingerprint, and are used only when the text on
 * the clipboard is still that one. Anything else — copied in another program, or replaced by a
 * `copy` listener of the page — is read as the text it is. For the values in memory that is all the
 * evidence there is: a text copied elsewhere that is the same to the letter is taken for the copy.
 */

import { clipboardToRecords } from "./core/csv";
import { packValue, sameValue, strictOptions, unpackValue } from "./cellValue";
import { isNullOrUndefined } from "./core/utils";
import type { Column, DataType } from "./types";

export const GRID_CLIPBOARD_TYPE = "application/x-av-grid+json";

/** What a paste has to know about the column a value was copied from. */
export interface CopiedColumn {
    key: string;
    dataType?: DataType;
    /** The cell shows its own value: no `formatValue`, `render` or `copyValue` in between. */
    plain: boolean;
}

/** A cell copied from a grid: the text everyone sees, and the value behind it. */
export class CopiedValue {
    constructor(
        readonly text: string,
        readonly value: unknown,
        readonly column: CopiedColumn,
    ) {}
}

export interface ClipboardTable {
    readonly rowCount: number;
    readonly colCount: number;
    /** What to write for one cell: its text, or the copied value where there is one. */
    cell(r: number, c: number): string | CopiedValue;
}

/** The copied cells, and how each of their columns was read. */
export interface CopiedCells {
    columns: CopiedColumn[];
    /** The values the rows hold, whatever the cells show. */
    values: unknown[][];
    /** The text is one cell as it is, without the quoting of a table. */
    bare: boolean;
}

/** `CopiedCells` as it is written down: each value a `packValue`, or `NO_VALUE`. */
interface Payload {
    version: 1;
    text: string;
    bare: boolean;
    columns: CopiedColumn[];
    values: unknown[][];
}

/** A value that cannot be written down — a class instance, a function. Its text is all there is. */
const NO_VALUE = ["none"];

function pack(value: unknown): unknown {
    try {
        return packValue(value);
    } catch {
        return NO_VALUE;
    }
}

/**
 * FNV-1a and the length: enough to notice another text, and small beside a large copy. Line endings
 * do not count, because Windows puts its own into any text on the clipboard.
 */
function fingerprint(text: string): string {
    const lines = text.replace(/\r\n?/g, "\n");
    let hash = 0x811c9dc5;
    for (let i = 0; i < lines.length; i++) {
        hash = Math.imul(hash ^ lines.charCodeAt(i), 0x01000193);
    }
    return `${lines.length}:${hash >>> 0}`;
}

/** The copied values, ready to go on the clipboard beside `text`. */
export function writeCopiedCells(cells: CopiedCells, text: string): string {
    const payload: Payload = {
        version: 1,
        text: fingerprint(text),
        bare: cells.bare,
        columns: cells.columns,
        values: cells.values.map((row) => row.map(pack)),
    };
    return JSON.stringify(payload);
}

/** The values of the last copy a grid made, while they could not go on the clipboard itself. */
let lastCopy: string | undefined;

/** Called after every copy. `undefined` when it carries its values, or has none: the older are void. */
export function rememberCopiedCells(written: string | undefined): void {
    lastCopy = written;
}

/** The clipboard as a table: `text`, with the values of a grid's own copy when they belong to it. */
export function readClipboard(text: string, written?: string): ClipboardTable {
    return (
        (written ? copiedTable(text, written) : undefined) ??
        (lastCopy ? copiedTable(text, lastCopy) : undefined) ??
        textTable(text)
    );
}

/**
 * Text from anywhere. A blank line is a row of blank cells, and a line shorter than the widest one
 * is blank for the rest of its cells.
 */
export function textTable(text: string): ClipboardTable {
    const records = clipboardToRecords(text);
    return {
        rowCount: records.length,
        colCount: records.reduce((widest, r) => Math.max(widest, r.length), 0),
        cell: (r, c) => records[r][c] ?? "",
    };
}

function copiedTable(text: string, written: string): ClipboardTable | undefined {
    let payload: Payload;
    try {
        payload = JSON.parse(written);
        if (payload.version !== 1 || payload.text !== fingerprint(text)) return undefined;
    } catch {
        return undefined;
    }

    const { columns, values } = payload;
    const texts = payload.bare ? [[text]] : clipboardToRecords(text);
    if (texts.length !== values.length || !columns.length) return undefined;
    return {
        rowCount: values.length,
        colCount: columns.length,
        cell: (r, c) => {
            const shown = texts[r][c] ?? "";
            const packed = values[r][c];
            if (Array.isArray(packed) && packed[0] === NO_VALUE[0]) return shown;
            // Read anew for each cell: an object pasted into two rows must not be shared by them.
            const value = unpackValue(packed);
            // The same text, with the line endings it had before the clipboard.
            const ownText = columns[c].plain && typeof value === "string";
            return new CopiedValue(ownText ? value : shown, value, columns[c]);
        },
    };
}

/**
 * May the copied value itself be written into this column, or is it the text that counts, as for a
 * paste from anywhere else? For a column without a `validate`; one with a `validate` always gets the
 * text, which is what it was written for.
 *
 * | The target | gets the value when |
 * |---|---|
 * | the column it came from | always |
 * | any column | the cell was blank |
 * | a `"number"` or `"boolean"` column | it is a number or a boolean; also when it is missing and the source has that type too |
 * | a column without a `dataType` | the cell showed the value itself; and for any `Date` |
 * | a `"string"` column | never: it takes what the cell showed |
 *
 * A strict list of `options` has the last word: the value has to be on it, or missing.
 */
export function takesCopiedValue(target: Column<any>, copied: CopiedValue): boolean {
    const { value } = copied;
    const options = strictOptions(target);
    if (options && !isNullOrUndefined(value) && !options.some((o) => sameValue(o, value))) {
        return false;
    }
    return holds(target, copied);
}

function holds(target: Column<any>, { text, value, column: source }: CopiedValue): boolean {
    const { dataType } = target;
    if (source.key === String(target.key) && source.dataType === dataType) return true;
    if (isNullOrUndefined(value) && text === "") return true;

    if (dataType === "number" || dataType === "boolean") {
        return typeof value === dataType || (value === null && source.dataType === dataType);
    }
    // A text is left to `parseValue`, which keeps a cell that held a number a number.
    if (dataType !== undefined || typeof value === "string") return false;
    return source.plain || value instanceof Date;
}
