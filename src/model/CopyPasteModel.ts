/**
 * Clipboard copy, cut and paste.
 *
 * Ported from `AVGrid/model/CopyPasteModel.ts`, on top of the dependency-free
 * `core/csv.ts`. The shapes it copies in, the tiling rule when a small clipboard lands in a
 * big selection, and the "one cell copies its bare text" special case are all the reference's.
 * What changed is *how the clipboard is reached*, and it changed for a reason worth stating.
 *
 * | Reference | Here |
 * |---|---|
 * | ctrl+C → `navigator.clipboard.writeText()` from a keydown handler | the native `copy` event, filled in with `e.clipboardData` |
 * | ctrl+V → `navigator.clipboard.readText()` from a keydown handler | the native `paste` event, read from `e.clipboardData` |
 * | — | `cut`, which is copy plus the range delete that already existed |
 *
 * `navigator.clipboard` is permission-gated: `readText()` shows a paste prompt in Chrome every
 * time and is unavailable outright in Firefox, and both halves need a secure context. The
 * native clipboard events have none of those problems — the user pressing ctrl+V *is* the
 * permission — so they are the primary path, and the async API is the fallback for the
 * programmatic `grid.copySelection()` / `grid.paste()` calls, which have no event to ride on.
 *
 * Beside the text, a copy carries the values themselves, so that a copy and a paste between grids
 * loses nothing. `clipboardTable.ts` says when they are used.
 *
 * The listeners themselves live in `GridInteractions` with every other listener the grid owns;
 * this class is the logic they call.
 */

import { columnDisplayValue, copyText, readsAsRendered } from "../cellValue";
import {
    type ClipboardTable,
    GRID_CLIPBOARD_TYPE,
    readClipboard,
    rememberCopiedCells,
    textTable,
    writeCopiedCells,
} from "../clipboardTable";
import { recordsToCsv } from "../core/csv";
import { isCommandKey } from "../core/keys";
import { isChromeColumn } from "../gridUtils";
import type { CellContext, ChangeSource, Column } from "../types";
import type { AVGridModel } from "./AVGridModel";
import type { CellBlock } from "./WriteModel";

/**
 * What shape the selection is copied in.
 *
 * - `copy` — tab-separated, no header row. What Excel and Sheets expect.
 * - `copyWithHeaders` — the same, with the column names on the first line.
 * - `copyAsJson` — an array of objects, keyed by column key, indented four spaces.
 * - `copyAsHtmlTable` — an HTML `<table>`, with tab-separated text as the plain-text
 *   alternative, so it pastes as a formatted table into a rich-text target and as cells into a
 *   spreadsheet.
 */
export type CopyMode = "copy" | "copyWithHeaders" | "copyAsJson" | "copyAsHtmlTable";

const HTML_ESCAPES: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
};

function escapeHtml(value: string): string {
    return value.replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);
}

/** Everything the reference styled its copied table with, as inline CSS. */
const TABLE_STYLE =
    "font-family:sans-serif;font-size:12px;border:solid 1px #c0c0c0;border-collapse:collapse";
const CELL_STYLE = "border:none;border-bottom:solid 1px #c0c0c0;text-align:left;padding:2px 4px";

/** The selected cells, as a copy reads them. Rows and columns, chrome left out. */
interface CopiedSelection<R> {
    columns: Column<R>[];
    rows: readonly R[];
    shown: any[][];
}

/** What one copy puts on the clipboard. */
interface ClipboardContent {
    text: string;
    html?: string;
    /** The values behind the text. See `clipboardTable.ts`. */
    values?: string;
}

const isOneCell = ({ rows, columns }: CopiedSelection<any>): boolean =>
    rows.length === 1 && columns.length === 1;

const nameOf = (column: Column<any>): string => column.name ?? String(column.key);

function textIn<R>(mode: CopyMode, selection: CopiedSelection<R>): string {
    const { columns, shown } = selection;

    if (mode === "copyAsJson") {
        return JSON.stringify(
            shown.map((cells) =>
                Object.fromEntries(columns.map((column, i) => [String(column.key), cells[i]])),
            ),
            null,
            4,
        );
    }

    // One cell copies its bare text — no quoting, no trailing newline. Pasting a single
    // value into a search box or a shell should give the value, not a one-field CSV of it.
    if (isOneCell(selection) && mode === "copy") return copyText(shown[0][0]);

    // Keyed by index rather than by name, so two columns sharing a name stay two columns.
    return recordsToCsv(
        shown.map((cells) => cells.map(copyText)),
        columns.map((_, i) => String(i)),
        {
            header: mode === "copyWithHeaders",
            headerNames: columns.map(nameOf),
            delimiter: "\t",
        },
    );
}

function htmlTable<R>({ columns, shown }: CopiedSelection<R>): string {
    const row = (texts: string[], weight: number): string =>
        `<tr>${texts
            .map(
                (text) =>
                    `<td style="${CELL_STYLE};font-weight:${weight}">${escapeHtml(text)}</td>`,
            )
            .join("")}</tr>`;

    const head = row(columns.map(nameOf), 600);
    const body = shown.map((cells) => row(cells.map(copyText), 400)).join("");
    return `<table style="${TABLE_STYLE}"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

export class CopyPasteModel<R> {
    readonly model: AVGridModel<R>;

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.events.content.onKeyDown.subscribe(this.onContentKeyDown);
    }

    /** Clipboard handling is on unless the host turned it off. */
    get enabled(): boolean {
        return this.model.options.disableClipboard !== true;
    }

    // -----------------------------------------------------------------------
    // Reading the selection out
    // -----------------------------------------------------------------------

    /**
     * The selection, read once: which rows and columns, and what each cell copies.
     *
     * A status column — the checkbox — is not data, and a dragged range can still cover it.
     * The reference had no select column when it wrote this and so copied a
     * column of empty strings into the user's spreadsheet.
     */
    private readSelection(): CopiedSelection<R> | undefined {
        const selection = this.model.models.focus.getGridSelection();
        if (!selection?.rows.length) return undefined;
        const firstCol = selection.colRange[0];
        // With the index each sits at, which `render` needs and a filtered array would have lost.
        const columns = selection.columns
            .map((column, i) => ({ column, index: firstCol + i }))
            .filter((c) => !isChromeColumn(c.column));
        if (!columns.length) return undefined;

        const firstRow = selection.rowRange[0];
        return {
            columns: columns.map((c) => c.column),
            rows: selection.rows,
            shown: selection.rows.map((row, r) =>
                columns.map(({ column, index }) =>
                    this.cellValue(column, row, firstRow + r, index),
                ),
            ),
        };
    }

    /**
     * What a cell *shows*. Not made a text yet, because `copyAsJson` keeps a number a number.
     *
     * Copy has to agree with the screen, and for a column with a custom `render` the screen is
     * the only place the value exists. A computed column — `render: (c) => `${c.row.first}
     * ${c.row.last}`` over a `key` no row has — is the case that makes this necessary: reading
     * `row[column.key]` gives `undefined`, so it copied as an empty column while showing a full
     * one. The reference had the same hole, in `columnDisplayValue`.
     *
     * `render` may return markup or an element, and neither belongs in a spreadsheet cell, so
     * both are reduced to their text. `formatValue` and `displayFormat` win over `render` here,
     * which is *not* the order `DataCell` paints in — on screen `render` wins over both. The
     * divergence is deliberate: a `formatValue` is already the plain text a spreadsheet wants,
     * and preferring it skips parsing a fragment of markup to find the same string. A column that
     * wants the rendered text copied instead says so with `copyValue`.
     *
     * `copyValue` wins over all of them: it exists precisely for the cell whose screen form —
     * a bar, a badge, an icon — reduces to text nobody wants pasted. It is the only hook here
     * that is copy-only, and every mode goes through this method, so they cannot disagree.
     */
    private cellValue(column: Column<R>, row: R, rowIndex: number, colIndex: number): any {
        if (column.copyValue) {
            return column.copyValue(this.cellContext(column, row, rowIndex, colIndex));
        }

        // A tree cell copies its `path` — `PENN › AETNA`, never indentation. After `copyValue`,
        // which is the host's word everywhere; before the displayed text, which is the default.
        const path = this.model.models.tree.pathOf(column, row);
        if (path !== undefined) return path;

        if (!readsAsRendered(column)) return columnDisplayValue(column, row);

        const rendered = column.render(
            this.cellContext(column, row, rowIndex, colIndex),
        );
        if (rendered === null || rendered === undefined) return "";
        if (typeof rendered !== "string") return rendered.textContent ?? "";
        return rendered.includes("<") ? this.textOf(rendered) : rendered;
    }

    /**
     * The `CellContext` a hook is handed. Built only when one is set — `cellValue`'s last branch
     * is the no-hook case and allocates nothing, which is the same discipline `DataCell` keeps.
     */
    private cellContext(
        column: Column<R>,
        row: R,
        rowIndex: number,
        colIndex: number,
    ): CellContext<R> {
        return {
            value: (row as any)[column.key],
            row,
            column,
            rowIndex,
            colIndex,
            rowKey: this.model.options.getRowKey(row),
            // `copyValue` gets it too, for symmetry — though a hook that marks what it copies
            // would be putting markup on the clipboard, so nothing here is expected to call it.
            highlight: this.model.highlightText,
        };
    }

    /**
     * Reduce a fragment of markup to its text, through one reused element. A `<template>`, because
     * its content is inert: nothing in there loads or runs for a row nobody has scrolled to.
     */
    private textOf(html: string): string {
        const doc = this.model.renderModel?.gridRef.current?.ownerDocument ?? document;
        const scratch = (this.scratch ??= doc.createElement("template"));
        scratch.innerHTML = html;
        return scratch.content.textContent ?? "";
    }

    private scratch?: HTMLTemplateElement;

    /**
     * The selection as text, in one of the four shapes. Pure — nothing touches the clipboard,
     * which is what makes it the thing to call from a test or a host that has its own transport.
     */
    selectionText(mode: CopyMode = "copy"): string {
        const selection = this.readSelection();
        return selection ? textIn(mode, selection) : "";
    }

    /** The selection as an HTML table, for the `text/html` clipboard flavour. */
    selectionHtml(): string {
        const selection = this.readSelection();
        return selection ? htmlTable(selection) : "";
    }

    /** Everything a copy in this mode puts on the clipboard. */
    private clipboardContent(mode: CopyMode): ClipboardContent | undefined {
        const selection = this.readSelection();
        if (!selection) return undefined;

        // A blank cell is a line with nothing on it, as a spreadsheet writes it. An empty text is no
        // copy at all: the clipboard would keep what it had, and the paste would write that.
        const text = textIn(mode, selection) || "\n";
        const bare = isOneCell(selection) && mode === "copy" && text !== "\n";
        return {
            text,
            html: mode === "copyAsHtmlTable" ? htmlTable(selection) : undefined,
            // The other two modes are not the cells as they are: one has a row of names above them.
            values:
                mode === "copy" || mode === "copyAsHtmlTable"
                    ? this.copiedValues(selection, text, bare)
                    : undefined,
        };
    }

    private copiedValues(selection: CopiedSelection<R>, text: string, bare: boolean): string {
        const { columns, rows } = selection;
        const tree = this.model.options.treeColumn;
        return writeCopiedCells(
            {
                columns: columns.map((column) => ({
                    key: String(column.key),
                    dataType: column.dataType,
                    plain: !(
                        column.copyValue ||
                        column.formatValue ||
                        column.render ||
                        (tree?.path && tree.key === String(column.key))
                    ),
                })),
                values: rows.map((row) => columns.map((column) => (row as any)[column.key])),
                bare,
            },
            text,
        );
    }

    // -----------------------------------------------------------------------
    // Copy
    // -----------------------------------------------------------------------

    /**
     * Fill a native `copy` or `cut` event from the selection. Returns whether it wrote anything,
     * so the caller knows whether to `preventDefault()`.
     *
     * This is the path ctrl+C actually takes: no permission prompt, no secure-context
     * requirement, and the write happens synchronously inside the user gesture.
     */
    writeToEvent(e: ClipboardEvent, mode: CopyMode = "copy"): boolean {
        const data = e.clipboardData;
        if (!data) return false;

        const content = this.clipboardContent(mode);
        if (!content) return false;

        data.setData("text/plain", content.text);
        if (content.html) data.setData("text/html", content.html);
        if (content.values) data.setData(GRID_CLIPBOARD_TYPE, content.values);
        rememberCopiedCells(undefined);
        return true;
    }

    /**
     * Copy the selection through the async clipboard API — the programmatic entry point, for
     * hosts and agents that are not inside a copy event.
     *
     * Falls back to a hidden `<textarea>` and `document.execCommand("copy")` when
     * `navigator.clipboard` is missing or refuses, which is the common case on `file://` pages
     * and inside sandboxed frames. Returns whether the text reached the clipboard.
     */
    async copySelection(mode: CopyMode = "copy"): Promise<boolean> {
        const content = this.clipboardContent(mode);
        if (!content) return false;

        const copied = await this.writeToClipboard(content);
        if (copied) rememberCopiedCells(content.values);
        return copied;
    }

    private async writeToClipboard({ text, html }: ClipboardContent): Promise<boolean> {
        if (html) {
            const clipboard = navigator.clipboard as Clipboard | undefined;
            if (clipboard?.write && typeof ClipboardItem !== "undefined") {
                try {
                    await clipboard.write([
                        new ClipboardItem({
                            "text/html": new Blob([html], { type: "text/html" }),
                            "text/plain": new Blob([text], { type: "text/plain" }),
                        }),
                    ]);
                    return true;
                } catch {
                    // Fall through: plain text is a worse answer than a table, and a much
                    // better one than nothing.
                }
            }
        }

        // Asked for by name rather than with `?.`: a page without the API must take the fallback,
        // not report a copy that never happened — `cut` clears the cells on that answer.
        const clipboard = navigator.clipboard as Clipboard | undefined;
        if (!clipboard?.writeText) return this.copyByExecCommand(text);
        try {
            await clipboard.writeText(text);
            return true;
        } catch {
            return this.copyByExecCommand(text);
        }
    }

    private copyByExecCommand(text: string): boolean {
        const doc = this.model.renderModel?.gridRef.current?.ownerDocument ?? document;
        const area = doc.createElement("textarea");
        area.value = text;
        // Off-screen rather than hidden: `display:none` and `visibility:hidden` cannot be
        // selected, and an unselectable textarea copies nothing.
        area.style.cssText = "position:fixed;top:-9999px;opacity:0";
        area.setAttribute("aria-hidden", "true");
        doc.body.appendChild(area);
        try {
            area.select();
            return doc.execCommand?.("copy") ?? false;
        } catch {
            return false;
        } finally {
            area.remove();
            // The textarea stole focus to be selectable; give it back.
            this.model.focusGrid();
        }
    }

    /**
     * Copy, then clear the cells — ctrl+X. Only the editable ones, exactly as Delete does.
     *
     * The cells are named before the clipboard is asked. The browser may show a permission prompt,
     * and by the time it is answered the selection can be somewhere else: what is cleared is what
     * was copied.
     */
    async cut(): Promise<boolean> {
        const { rows, write, changes } = this.model.models;
        const { source } = changes;
        const cells = this.model.options.editable ? write.selectedCells() : undefined;
        if (!cells) return this.copySelection();

        const untrack = rows.track(cells.rows);
        try {
            const copied = await this.copySelection();
            if (copied) changes.action("cut", () => write.clearCells(cells, "cut"), source);
            return copied;
        } finally {
            untrack();
        }
    }

    // -----------------------------------------------------------------------
    // Paste
    // -----------------------------------------------------------------------

    /** Paste from a native `paste` event. No permission prompt — the keystroke is the consent. */
    pasteFromEvent(e: ClipboardEvent): boolean {
        const text = e.clipboardData?.getData("text/plain");
        const cells = this.model.models.write.selectedCells();
        if (!text || !cells || !this.model.options.editable) return false;

        // The grid's paste from here on, also when every cell already holds what is pasted.
        e.preventDefault();
        return this.pasteInto(cells, readClipboard(text, e.clipboardData?.getData(GRID_CLIPBOARD_TYPE)));
    }

    /**
     * Read the clipboard and paste it. Requires clipboard-read permission, which the browser
     * may prompt for or deny outright — prefer letting the user press ctrl+V, or pass the text
     * to `pasteText` yourself.
     *
     * Pastes into the cells that were selected when it was called, as `cut` does.
     */
    async paste(): Promise<boolean> {
        const { rows, write, changes } = this.model.models;
        const { source } = changes;
        const cells = write.selectedCells();
        if (!cells) return false;

        const untrack = rows.track(cells.rows);
        try {
            let text: string | undefined;
            try {
                text = await navigator.clipboard?.readText();
            } catch {
                return false;
            }
            return text ? this.pasteInto(cells, readClipboard(text), source) : false;
        } finally {
            untrack();
        }
    }

    /**
     * Paste tab-separated text into the selection.
     *
     * Two rules, both the reference's, both what a spreadsheet does:
     *
     * - **A single selected cell expands** to whatever the clipboard needs. On a grid with
     *   `canAddRows` / `canAddColumns` the grid grows to fit; without them the target is clamped
     *   to the last row and column that exist and the overflow is dropped rather than wrapped.
     * - **A larger selection tiles.** Two rows of clipboard into six rows of selection fills all
     *   six, which is how a user copies one row onto many.
     *
     * A blank line is a row of blank cells, and a line shorter than the widest one is blank for the
     * rest of its cells — both clear what they land on.
     *
     * The text is all there is to go by here: the values a copy carries belong to `paste()` and to a
     * paste event, which read the clipboard.
     *
     * Every cell goes through `WriteModel`, so `validate`, `onEdit` and the readonly rules apply
     * to a paste exactly as they do to typing.
     */
    pasteText(text: string): boolean {
        const cells = this.model.models.write.selectedCells();
        return cells && text ? this.pasteInto(cells, textTable(text)) : false;
    }

    private pasteInto(
        selected: CellBlock<R>,
        table: ClipboardTable,
        source?: ChangeSource,
    ): boolean {
        // A grid destroyed while the clipboard was being read. Asked before anything is added.
        if (this.model.disposed) return false;

        // Adding rows and columns to make room runs host code too.
        const { rows, changes } = this.model.models;
        const untrack = rows.track(selected.rows);
        try {
            // One change, with the rows and columns it needed.
            return changes.action("paste", () => this.pasteTable(selected, table), source);
        } finally {
            untrack();
        }
    }

    private pasteTable(selected: CellBlock<R>, table: ClipboardTable): boolean {
        const { rowCount, colCount } = table;
        const single = selected.rows.length === 1 && selected.columns.length === 1;
        const target = single
            ? this.growToFit(selected, rowCount, colCount)
            : this.withoutChrome(selected);
        if (!target?.rows.length || !target.columns.length) return false;

        const changed = this.model.models.write.writeCells(
            target,
            (_row, _column, r, c) => table.cell(r % rowCount, c % colCount),
            "paste",
        );

        // The selection moves to what was pasted whether or not any value differed — the user
        // asked for that rectangle, and showing it is the feedback that the paste landed.
        const first = target.rows[0].index;
        const last = target.rows[target.rows.length - 1].index;
        if (single && first >= 0 && last >= 0) {
            const { focus, write } = this.model.models;
            focus.selectRange(
                first,
                write.resolveColumn(target.columns[0]).index,
                last,
                write.resolveColumn(target.columns[target.columns.length - 1]).index,
            );
        }
        return changed;
    }

    /**
     * Chrome takes no value, by the rule `readSelection` leaves it out with — so what was copied
     * lands on the columns it came from.
     */
    private withoutChrome({ rows, columns }: CellBlock<R>): CellBlock<R> {
        return {
            rows,
            columns: columns.filter((at) => {
                const { column } = this.model.models.write.resolveColumn(at);
                return column !== undefined && !isChromeColumn(column);
            }),
        };
    }

    /**
     * The one selected cell, grown to the size of the clipboard as far as the grid allows: the rows and
     * columns from there on that are on display now, and the ones added for this paste. Nothing else,
     * because adding them runs host code, and the values must not go where the user saw no target.
     */
    private growToFit(
        selected: CellBlock<R>,
        rowCount: number,
        colCount: number,
    ): CellBlock<R> | undefined {
        const { rows: rowsModel, structure, write } = this.model.models;
        const [row] = selected.rows;
        const [column] = this.withoutChrome(selected).columns;
        const isThere = (): boolean => row.index >= 0 && write.resolveColumn(column).index >= 0;
        // Removed or hidden while the clipboard was being read.
        if (!column || !isThere()) return undefined;

        const col = write.resolveColumn(column).index;
        const { rows, columns } = write.block(
            [row.index, row.index + rowCount - 1],
            [col, col + colCount - 1],
        );
        const keys = new Set(columns.map((c) => c.key));

        // Grow to fit, when the grid is allowed to. Both are done before a single value is
        // written, so the write that follows sees its final bounds and the whole paste is one
        // structural change rather than one per overflowing row.
        const untrack = rowsModel.track(rows);
        try {
            const missingRows = rowCount - rows.length;
            if (missingRows > 0 && structure.canAddRows) {
                // Into the tracked list, so the new ones are followed too.
                for (const added of structure.appendBlankRows(missingRows)) rows.push(added);
            }
            const missingColumns = colCount - columns.length;
            if (missingColumns > 0 && structure.canAddColumns) {
                for (const added of structure.addBlankColumns(missingColumns)) {
                    keys.add(String(added.key));
                }
            }
        } finally {
            untrack();
        }
        // Or removed or hidden by the callbacks of that.
        if (!isThere()) return undefined;

        return {
            rows,
            // In the order they are in now: a new one goes in front of those pinned to the right.
            columns: this.model.data.columns.flatMap((c, index) => {
                const key = String(c.key);
                return keys.has(key) ? [{ key, index }] : [];
            }),
        };
    }

    // -----------------------------------------------------------------------
    // Keyboard
    // -----------------------------------------------------------------------

    /**
     * ctrl+shift+C only.
     *
     * ctrl+C, ctrl+X and ctrl+V are *not* handled here: they produce native clipboard events,
     * which reach the clipboard without a permission prompt and would fire in addition to
     * anything done here. ctrl+shift+C produces no such event, so copy-with-headers has to go
     * through the async API — and note that Chrome binds ctrl+shift+C to its element inspector,
     * which wins whenever devtools is open.
     */
    private onContentKeyDown = (e: KeyboardEvent): void => {
        if (!this.enabled) return;
        if (!isCommandKey(e) || !e.shiftKey || e.code !== "KeyC") return;
        if (!this.model.models.focus.focus) return;
        e.preventDefault();
        void this.copySelection("copyWithHeaders");
    };
}
