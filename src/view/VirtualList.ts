/**
 * A virtualized list of selectable rows — the body of the filter popover, and the cell
 * dropdown's popup.
 *
 * ```ts
 * const list = new VirtualList({
 *     items: distinctValues,          // [{ value, label? }]
 *     selected: filter.value,
 *     onChange: (values) => (pending = values),
 * });
 * popover.content.append(list.element);
 * ```
 *
 * **Why this exists.** A distinct-values checklist over a 100k-row column can legitimately
 * produce tens of thousands of options, and the reference hands all of them to `MultiListBox`
 * at once. Unvirtualized that is 50,000 DOM rows inside a popover — the one place in the
 * design that would reintroduce exactly the cost this library exists to avoid.
 *
 * **Why it is not a port.** `ListBox` + `ListBoxModel` + `ListItem` + `SectionItem` +
 * `MultiListBox` is ~1,100 lines of React carrying sections, groups, traits and a
 * general-purpose item API. What is needed here is checkbox rows, a search box, select-all and
 * `scrollToIndex`, over the engine this project already owns. What *is* taken from the
 * reference is its behaviour, which is worth being precise about: the keyboard map from
 * `ListBoxModel.onKeyDown`, and `MultiListBox`'s rule that **search and select-all compose** —
 * the tri-state reflects the rows currently matching the search, and toggling it affects those
 * rows only, leaving a selection made under a different search alone.
 *
 * The three invariants that carry the grid's performance apply here unchanged: a row resolves
 * `p.previous ?? p.recycle?.()`, every listener is on the root, and no state a repaint would
 * overwrite is kept on an element.
 */

import { RenderGrid, type RenderCellParams, type RowAlign } from "av-render-grid";
import { isImeKey } from "../core/keys";
import { searchWords } from "../gridUtils";
import { applyCellStyle, setText } from "./cellDom";
import { checkedIcon, indeterminateIcon, uncheckedIcon } from "./icons";

export type VirtualListValue = string | number;

export interface VirtualListItem {
    value: VirtualListValue;
    /** Falls back to `String(value)`. An empty label is the caller's to name — see below. */
    label?: string;
    disabled?: boolean;
    count?: number;
}

export interface VirtualListOptions {
    items?: VirtualListItem[];
    /** Initially selected values. */
    selected?: readonly VirtualListValue[];
    /** Checkboxes and a multi-value selection. `false` gives a single-pick list. Default true. */
    multiple?: boolean;
    /** Show the search box. Default true. */
    search?: boolean;
    searchPlaceholder?: string;
    /** Show the select-all row. Defaults to `multiple`. */
    selectAll?: boolean;
    selectAllLabel?: string;
    /** Shown in place of the rows when nothing matches. */
    emptyLabel?: string;
    rowHeight?: number;
    /**
     * Rows drawn beyond the viewport, in the direction of travel. Defaults to 4.
     *
     * Not a tuning knob — without it the list draws exactly the rows that fit, and a paint
     * happens on the frame *after* the scroll, so every scrolled frame shows a blank band as
     * tall as that frame's scroll. The grid has always passed 4; this list was the one caller
     * that took the engine's default of 0.
     */
    overscanRow?: number;
    className?: string;
    /** Fired on every selection change, with the values in the order they were selected. */
    onChange?: (values: VirtualListValue[], items: VirtualListItem[]) => void;
    /** Enter, or a click in single-pick mode. */
    onActivate?: (item: VirtualListItem) => void;
    /**
     * Take over filtering. When set, the list stops matching the search text itself and just
     * reports what was typed — the caller narrows the options and calls `setItems`.
     *
     * This is the seam `onGetOptions(columns, filters, columnKey, search?)` needs: the
     * reference already assumed a host might narrow a million rows' worth of options at the
     * source rather than return every one.
     */
    onSearch?: (text: string) => void;
}

const DEFAULT_ROW_HEIGHT = 24;
/** Enough to cover a fast wheel notch's worth of scroll before the next paint lands. */
const DEFAULT_OVERSCAN_ROW = 4;

/** Distinguishes the listbox ids of several lists on one page. */
let listSeq = 0;

/** Where `moveActive` goes: a number of rows, an end, or a page. */
export type VirtualListMove = number | "first" | "last" | "pageUp" | "pageDown";

const CHECKED = `<span class="avg-list-box avg-checked">${checkedIcon}</span>`;
const UNCHECKED = `<span class="avg-list-box">${uncheckedIcon}</span>`;
const INDETERMINATE = `<span class="avg-list-box avg-checked">${indeterminateIcon}</span>`;

export class VirtualList {
    /** The whole list — search box, select-all row and the scrolling body. Append this. */
    readonly element: HTMLDivElement;

    private readonly options: VirtualListOptions;
    private readonly body: HTMLDivElement;
    private readonly searchInput?: HTMLInputElement;
    private readonly selectAllRow?: HTMLDivElement;
    private readonly emptyEl: HTMLDivElement;
    /**
     * The engine underneath. Public for the same reason `AVGrid.render` is: paint timings and
     * pool hit/miss counts are how a change here is judged, and there is no measuring them
     * from outside.
     */
    readonly render: RenderGrid;

    private items: VirtualListItem[] = [];
    /** The rows on screen: `items` narrowed by the search. */
    private filtered: VirtualListItem[] = [];
    /**
     * A Set for the membership test a repaint does per visible row, and an array because the
     * order options were picked in is what `onChange` reports and what the filter chip shows.
     */
    private readonly selectedSet = new Set<VirtualListValue>();
    private selectedOrder: VirtualListValue[] = [];
    private searchText = "";
    private _activeIndex = -1;
    /** The listbox id. The rows' ids derive from it. */
    private readonly listboxId = `avg-list-${++listSeq}`;

    constructor(options: VirtualListOptions) {
        this.options = options;
        const multiple = options.multiple !== false;

        this.element = document.createElement("div");
        this.element.className = `avg-list${options.className ? ` ${options.className}` : ""}`;
        this.element.setAttribute("data-type", "list");
        if (multiple) this.element.setAttribute("data-multiple", "");

        if (options.search !== false) {
            this.searchInput = document.createElement("input");
            this.searchInput.className = "avg-list-search";
            this.searchInput.type = "text";
            this.searchInput.placeholder = options.searchPlaceholder ?? "search…";
            this.searchInput.setAttribute("aria-controls", this.listboxId);
            this.element.appendChild(this.searchInput);
        }

        if (options.selectAll ?? multiple) {
            this.selectAllRow = document.createElement("div");
            this.selectAllRow.className = "avg-list-item avg-list-all";
            this.selectAllRow.setAttribute("data-list-action", "all");
            // A stop of its own for Tab, between the search box and what follows the list: Space
            // in the search box is a space, so the keys of the list cannot reach it.
            this.selectAllRow.setAttribute("role", "checkbox");
            this.selectAllRow.tabIndex = 0;
            this.selectAllRow.innerHTML = `${UNCHECKED}<span class="avg-list-label"></span>`;
            setText(
                this.selectAllRow.lastElementChild as HTMLElement,
                options.selectAllLabel ?? "select all",
            );
            this.element.appendChild(this.selectAllRow);
        }

        this.body = document.createElement("div");
        this.body.className = "avg-list-body";
        this.body.id = this.listboxId;
        this.body.setAttribute("role", "listbox");
        if (multiple) this.body.setAttribute("aria-multiselectable", "true");
        this.element.appendChild(this.body);

        this.emptyEl = document.createElement("div");
        this.emptyEl.className = "avg-list-empty";
        setText(this.emptyEl, options.emptyLabel ?? "no matches");
        this.emptyEl.style.display = "none";
        this.element.appendChild(this.emptyEl);

        // State before engine, deliberately. `RenderGrid` paints synchronously in its own
        // constructor so a grid is on screen when it returns; building it against an empty
        // `filtered` would spend that paint on nothing and leave the list blank until the
        // next frame.
        this.items = options.items ?? [];
        this.filtered = this.items;
        this._activeIndex = this.filtered.length ? 0 : -1;
        for (const value of options.selected ?? []) {
            if (this.selectedSet.has(value)) continue;
            this.selectedSet.add(value);
            this.selectedOrder.push(value);
        }

        this.render = new RenderGrid(this.body, {
            name: "avg-list",
            className: "avg-list-grid",
            rowCount: () => this.filtered.length,
            columnCount: 1,
            rowHeight: options.rowHeight ?? DEFAULT_ROW_HEIGHT,
            overscanRow: options.overscanRow ?? DEFAULT_OVERSCAN_ROW,
            // One column, the full width of the body. `fitToWidth` also drops the horizontal
            // whitespace allowance the grid keeps for a resizable last column.
            columnWidth: () => "100%",
            fitToWidth: true,
            // No slack below the last row. A list is sized to its rows by its caller — the
            // dropdown editor does exactly that — and the grid's default 20px of trailing
            // whitespace made every such list 20px taller than its box, with a scrollbar.
            whiteSpaceY: 0,
            renderCell: this.renderCell,
            height: "100%",
        });

        // Every listener on the root, resolved by `data-index` / `data-list-action`. A row is
        // pooled — the element that is option 3 now is option 400 after a scroll — so a
        // listener bound to one would fire against the wrong option.
        this.element.addEventListener("click", this.onClick);
        this.element.addEventListener("keydown", this.onKeyDown);
        this.searchInput?.addEventListener("input", this.onSearchInput);

        this.emptyEl.style.display = this.filtered.length ? "none" : "";
        this.syncSelectAll();
        this.syncActive();
    }

    // =========================================================================================
    // Public surface
    // =========================================================================================

    /** The selected values, in the order they were picked. */
    getSelected(): VirtualListValue[] {
        return [...this.selectedOrder];
    }

    /** The selected items — the option objects, not just their values. */
    getSelectedItems(): VirtualListItem[] {
        const byValue = new Map(this.items.map((i) => [i.value, i]));
        return this.selectedOrder.map((v) => byValue.get(v) ?? { value: v });
    }

    setSelected(values: readonly VirtualListValue[], notify = false): void {
        this.selectedSet.clear();
        this.selectedOrder = [];
        for (const v of values) {
            if (this.selectedSet.has(v)) continue;
            this.selectedSet.add(v);
            this.selectedOrder.push(v);
        }
        this.syncSelectAll();
        this.render.model.update({ all: true });
        if (notify) this.emitChange();
    }

    setItems(items: VirtualListItem[]): void {
        this.items = items;
        this.applyFilter();
    }

    getItems(): readonly VirtualListItem[] {
        return this.items;
    }

    /** The rows currently on screen — `items` narrowed by the search. */
    getVisibleItems(): readonly VirtualListItem[] {
        return this.filtered;
    }

    get search(): string {
        return this.searchText;
    }

    /**
     * The highlighted row, as an index into the *visible* rows. -1 when the list is empty, or when a
     * caller cleared the highlight with `setActiveIndex(-1)`.
     */
    get activeIndex(): number {
        return this._activeIndex;
    }

    getActiveItem(): VirtualListItem | undefined {
        return this.filtered[this._activeIndex];
    }

    setActiveIndex(index: number): void {
        this.setActive(Math.max(-1, Math.min(index, this.filtered.length - 1)));
    }

    /**
     * Move the highlight — the list's own arrow-key map, callable from outside, for a caller
     * whose keys arrive somewhere else (the dropdown editor types into the cell, not the list).
     *
     * A number moves that many rows; `"first"` / `"last"` go to the ends; `"pageUp"` /
     * `"pageDown"` move by the rows that fit. The result is clamped to the rows on screen, and
     * from no highlight at all (`activeIndex` -1) any move lands on a row: forward from the top,
     * `"last"` and `"pageUp"` from where they say. The new row is scrolled into view. Does
     * nothing on an empty list.
     */
    moveActive(move: VirtualListMove): void {
        const count = this.filtered.length;
        if (!count) return;
        const page = Math.max(1, this.render.model.visibleRowCount);
        const from = this._activeIndex;
        let to: number;
        switch (move) {
            case "first":
                to = 0;
                break;
            case "last":
                to = count - 1;
                break;
            case "pageUp":
                to = from < 0 ? 0 : from - page;
                break;
            case "pageDown":
                to = from < 0 ? Math.min(page, count) - 1 : from + page;
                break;
            default:
                to = from < 0 ? (move > 0 ? move - 1 : 0) : from + move;
        }
        this.setActive(Math.max(0, Math.min(count - 1, to)));
        this.scrollToIndex(this._activeIndex);
    }

    /**
     * The DOM id the row at this *visible* index carries, for `aria-activedescendant`. `undefined`
     * for an index with no row.
     */
    optionId(index: number): string | undefined {
        if (index < 0 || index >= this.filtered.length) return undefined;
        return `${this.listboxId}-${index}`;
    }

    /** The listbox element's id. */
    get listId(): string {
        return this.listboxId;
    }

    /** Set the search text programmatically; the input follows. */
    setSearch(text: string): void {
        this.searchText = text;
        if (this.searchInput && this.searchInput.value !== text) this.searchInput.value = text;
        this.applyFilter();
    }

    /** Whether the search box is showing — false when the list has none. */
    get searchVisible(): boolean {
        return !!this.searchInput && this.searchInput.style.display !== "none";
    }

    /**
     * Show or hide the search box of a list built with one. Hiding it clears the search, so
     * no text the user can no longer see keeps narrowing the rows; focus inside the list stays
     * inside it. A list built with `search: false` has no box to show, and ignores this.
     */
    setSearchVisible(visible: boolean): void {
        if (!this.searchInput || visible === this.searchVisible) return;
        const hadFocus = this.element.contains(document.activeElement);
        this.searchInput.style.display = visible ? "" : "none";
        if (!visible && this.searchText) this.setSearch("");
        this.syncActive();
        this.measure();
        if (hadFocus) this.focus();
    }

    focus(): void {
        // The search box when there is one: typing is the first thing a user does to a list of
        // forty thousand options, and the arrow keys still work from there — they bubble to
        // the root, which is where the keyboard map lives.
        if (this.searchVisible) this.searchInput!.focus();
        else this.body.focus({ preventScroll: true });
    }

    /** **Internal, not public API.** What stands in place of the rows when there are none. */
    setEmptyLabel(text: string): void {
        setText(this.emptyEl, text);
    }

    scrollToIndex(index: number, align: RowAlign = "nearest"): void {
        void this.render.model.scrollToRow(index, align);
    }

    /** Re-measure after the list is mounted, or after its container is resized. */
    measure(): void {
        this.render.model.checkSize();
    }

    destroy(): void {
        this.element.removeEventListener("click", this.onClick);
        this.element.removeEventListener("keydown", this.onKeyDown);
        this.searchInput?.removeEventListener("input", this.onSearchInput);
        this.render.destroy();
        this.element.remove();
    }

    // =========================================================================================
    // Rows
    // =========================================================================================

    private renderCell = (p: RenderCellParams): HTMLElement => {
        const el = (p.previous ?? p.recycle?.() ?? document.createElement("div")) as HTMLElement;
        const item = this.filtered[p.row];

        // A recycled element comes back exactly as its last occupant left it, so every
        // property set here is set unconditionally — and the children are rebuilt only when
        // the element is not already the right shape.
        if (el.childElementCount !== 3) el.innerHTML = `${UNCHECKED}<span class="avg-list-label"></span><span class="avg-list-count"></span>`;
        const box = el.firstElementChild as HTMLElement;
        const label = box.nextElementSibling as HTMLElement;
        const count = el.lastElementChild as HTMLElement;

        el.className = "avg-list-item";
        el.setAttribute("data-index", String(p.row));

        const selected = !!item && this.selectedSet.has(item.value);
        // `innerHTML` only when the state actually changed: it reparses markup, which is fine
        // on a click and wasteful on every scroll frame.
        const wanted = selected ? "1" : "0";
        if (box.getAttribute("data-checked") !== wanted) {
            box.innerHTML = selected ? CHECKED : UNCHECKED;
            box.setAttribute("data-checked", wanted);
        }
        if (selected) el.setAttribute("data-selected", "");
        else el.removeAttribute("data-selected");
        if (p.row === this._activeIndex) el.setAttribute("data-active", "");
        else el.removeAttribute("data-active");
        if (item?.disabled) el.setAttribute("data-disabled", "");
        else el.removeAttribute("data-disabled");
        // Written on every paint, never only when "needed": the element is pooled, so the id and
        // the state it arrives with are another row's. A row with a checkbox is *checked*.
        el.setAttribute("role", "option");
        el.id = `${this.listboxId}-${p.row}`;
        el.setAttribute(
            this.options.multiple === false ? "aria-selected" : "aria-checked",
            selected ? "true" : "false",
        );
        if (item?.disabled) el.setAttribute("aria-disabled", "true");
        else el.removeAttribute("aria-disabled");

        setText(label, item ? (item.label ?? String(item.value)) : "");
        setText(count, item?.count === undefined ? "" : String(item.count));
        applyCellStyle(el, p.style);
        return el;
    };

    private applyFilter(): void {
        const words = searchWords(this.searchText);
        // `onSearch` means the caller narrows the options at the source, so the list shows
        // exactly what it was given.
        this.filtered =
            !words.length || this.options.onSearch
                ? this.items
                : this.items.filter((i) => {
                      const label = (i.label ?? String(i.value)).toLowerCase();
                      return words.every((word) => label.includes(word));
                  });

        this._activeIndex = this.filtered.length ? 0 : -1;
        this.emptyEl.style.display = this.filtered.length ? "none" : "";
        this.syncSelectAll();
        this.syncActive();
        this.render.model.update({ all: true });
        void this.render.model.scrollToRow(0, "top");
    }

    /**
     * The select-all box reflects the rows the search is currently showing, and nothing else.
     * Ported from `MultiListBox`, and the reason it matters: search for "north", tick all,
     * clear the search, and the box goes back to indeterminate rather than claiming everything
     * is selected.
     */
    private syncSelectAll(): void {
        if (!this.selectAllRow) return;
        let selected = 0;
        for (const item of this.filtered) if (this.selectedSet.has(item.value)) selected++;

        const state =
            this.filtered.length && selected === this.filtered.length
                ? "all"
                : selected
                  ? "some"
                  : "none";
        const box = this.selectAllRow.firstElementChild as HTMLElement;
        this.selectAllRow.setAttribute(
            "aria-checked",
            state === "all" ? "true" : state === "some" ? "mixed" : "false",
        );
        if (box.getAttribute("data-checked") === state) return;
        box.innerHTML =
            state === "all" ? CHECKED : state === "some" ? INDETERMINATE : UNCHECKED;
        box.setAttribute("data-checked", state);
        this.selectAllRow.setAttribute("data-state", state);
    }

    // =========================================================================================
    // Interaction
    // =========================================================================================

    private onSearchInput = (): void => {
        this.searchText = this.searchInput?.value ?? "";
        if (this.options.onSearch) this.options.onSearch(this.searchText);
        this.applyFilter();
    };

    private onClick = (e: MouseEvent): void => {
        const target = e.target as Element | null;
        if (!target) return;

        if (target.closest('[data-list-action="all"]')) {
            this.toggleAll();
            return;
        }
        const row = target.closest("[data-index]");
        if (!row) return;
        const index = Number(row.getAttribute("data-index"));
        const item = this.filtered[index];
        if (!item || item.disabled) return;

        this.setActive(index);
        if (this.options.multiple === false) {
            this.setSelected([item.value]);
            this.emitChange();
            this.options.onActivate?.(item);
        } else {
            this.toggle(item);
        }
    };

    private onKeyDown = (e: KeyboardEvent): void => {
        if (isImeKey(e)) return;
        if (e.target === this.selectAllRow && (e.key === " " || e.key === "Enter")) {
            e.preventDefault();
            this.toggleAll();
            return;
        }
        // The caret's, in a text box.
        if (e.target === this.searchInput && (e.key === "Home" || e.key === "End")) return;

        const moves: Record<string, VirtualListMove> = {
            ArrowDown: 1,
            ArrowUp: -1,
            Home: "first",
            End: "last",
            PageDown: "pageDown",
            PageUp: "pageUp",
        };
        const move = moves[e.key];
        if (move !== undefined) {
            if (!this.filtered.length) return;
            e.preventDefault();
            // From no highlight, ↑ lands on the first row as ↓ does — the keyboard map has
            // always started there, and the list is never left with nothing highlighted by a key.
            this.moveActive(this._activeIndex < 0 && move === -1 ? 1 : move);
            return;
        }

        switch (e.key) {
            case " ":
            case "Enter": {
                const item = this.filtered[this._activeIndex];
                if (!item || item.disabled) return;
                // Space in the search box is a space, not a toggle — the list is searchable
                // and a user typing "new york" must be able to type the gap.
                if (e.key === " " && e.target === this.searchInput) return;
                e.preventDefault();
                if (this.options.multiple === false) {
                    this.setSelected([item.value]);
                    this.emitChange();
                } else {
                    this.toggle(item);
                }
                if (e.key === "Enter") this.options.onActivate?.(item);
                break;
            }
        }
    };

    /**
     * Say which row is highlighted on the element the keys go to. A checklist without a search box
     * is that element itself, and has to be reachable; a single-pick list is driven by the input
     * of its host.
     */
    private syncActive(): void {
        const search = this.searchVisible ? this.searchInput : undefined;
        this.body.tabIndex = search || this.options.multiple === false ? -1 : 0;
        const id = this.optionId(this._activeIndex);
        for (const el of [this.searchInput, this.body]) {
            if (id && el === (search ?? this.body)) el.setAttribute("aria-activedescendant", id);
            else el?.removeAttribute("aria-activedescendant");
        }
    }

    private setActive(index: number): void {
        if (index === this._activeIndex) return;
        const previous = this._activeIndex;
        this._activeIndex = index;
        this.syncActive();
        // Two rows dirty, not the viewport: the one losing the highlight and the one gaining
        // it. Holding ArrowDown through 40,000 options repaints two rows per keystroke.
        const rows = [previous, index].filter((r) => r >= 0);
        if (rows.length) this.render.model.update({ rows });
    }

    private toggle(item: VirtualListItem): void {
        if (this.selectedSet.has(item.value)) {
            this.selectedSet.delete(item.value);
            this.selectedOrder = this.selectedOrder.filter((v) => v !== item.value);
        } else {
            this.selectedSet.add(item.value);
            this.selectedOrder.push(item.value);
        }
        const index = this.filtered.indexOf(item);
        if (index >= 0) this.render.model.update({ rows: [index] });
        this.syncSelectAll();
        this.emitChange();
    }

    private toggleAll(): void {
        const visible = this.filtered.filter((i) => !i.disabled);
        const allSelected = visible.length > 0 && visible.every((i) => this.selectedSet.has(i.value));

        if (allSelected) {
            for (const item of visible) this.selectedSet.delete(item.value);
            const gone = new Set(visible.map((i) => i.value));
            this.selectedOrder = this.selectedOrder.filter((v) => !gone.has(v));
        } else {
            for (const item of visible) {
                if (this.selectedSet.has(item.value)) continue;
                this.selectedSet.add(item.value);
                this.selectedOrder.push(item.value);
            }
        }
        this.syncSelectAll();
        // One mark for the whole operation: `all` repaints only what is on screen, so ticking
        // 40,000 options costs the same paint as ticking one.
        this.render.model.update({ all: true });
        this.emitChange();
    }

    private emitChange(): void {
        this.options.onChange?.(this.getSelected(), this.getSelectedItems());
    }
}
