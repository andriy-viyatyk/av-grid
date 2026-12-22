/**
 * The filter bar: one removable chip per applied filter.
 *
 * ```js
 * // Mounted by the grid, directly above it.
 * const grid = AVGrid.create("#host", { rows, filterBar: true });
 *
 * // Or placed by hand, anywhere on the page — a toolbar, a sidebar, another panel entirely.
 * const grid = AVGrid.create("#grid", { rows });
 * const bar = AVGrid.createFilterBar("#toolbar", { grid });
 * ```
 *
 * Ported from `filters/FilterBar.tsx`, which was two components over UIKit's `Tag` and
 * `IconButton` and read its filters from a React context. Here the bar is a plain element that
 * subscribes to the grid's internal `onFiltersChanged`, so both mounting paths are the same
 * object and any number of bars can watch one grid.
 *
 * A chip reads `ColumnName: open,pending (+3)`. Clicking its body reopens the filter popover
 * **anchored to the chip**, which is what makes the bar an editing surface rather than a
 * read-out; the ✕ removes that one filter, and the ✕ at the right end removes all of them. With
 * no filters applied the bar takes no space at all.
 *
 * **Not ported:** the reference's "rows are frozen while editing" refresh button. Freezing is a
 * Persephone editing concern that happens to have been rendered in the filter bar.
 */

import type { AVGridModel } from "../model/AVGridModel";
import type { Column, DisplayFormat, Filter, TextFilterValue } from "../types";
import { formatDisplayValue, valueLabel } from "../cellValue";
import { textFilterOpLabel, textFilterOpNeedsText } from "../textFilterOps";
import { createIconButton } from "./Button";
import { chevronDownIcon, chevronUpIcon, closeIcon } from "./icons";
import { showFilterPopover } from "./FilterPopover";

/**
 * How much of the value list a chip shows before it becomes a count.
 *
 * The reference's number, and worth keeping: it is short enough that a filter on twenty values
 * cannot push the other chips off the bar, and long enough that the common one- or two-value
 * filter is shown in full.
 */
const MAX_LABEL_CHARS = 25;

/** The same name the checklist gives a blank label, so one option reads the same in both. */
const EMPTY_LABEL = "(empty)";

/** The gap between a chip and the popover it opens. Clears the chip's border and padding. */
const CHIP_OFFSET: [number, number] = [0, 4];

/**
 * One option, as text.
 *
 * The reference formatted the option's *label* — `formatDispayValue(option.label, format)` —
 * which round-trips a date through a string and back. Here a `Date` is formatted from the value
 * it still has, and everything else uses the label it was given. That matters for the options
 * the grid supplies itself: `(null)` re-parsed as a date is `NaN`, which the reference would
 * have rendered as an empty chip.
 */
function optionText(option: any, displayFormat?: DisplayFormat): string {
    if (option?.value instanceof Date) {
        return formatDisplayValue(option.value, displayFormat);
    }
    const label = option?.label ?? valueLabel(option?.value, displayFormat);
    return label.length ? label : EMPTY_LABEL;
}

/**
 * The value list of an `"options"` filter, truncated to `maxCharCount` with the remainder as a
 * count: `open,pending (+3)`.
 *
 * Ported from `optionsFilterValues()`, character budget and all — including that the budget is
 * spent on the values and not on the commas between them, so the result runs a little over. It
 * is a label, not a layout constraint; the chip ellipsizes anything that still does not fit.
 */
export function optionsFilterValues(filter: Filter, maxCharCount: number): string {
    const values = Array.isArray(filter.value) ? [...filter.value] : [];
    let text = "";

    while (text.length < maxCharCount && values.length) {
        let part = optionText(values.shift(), filter.displayFormat);
        if (text.length + part.length > maxCharCount) {
            part = part.substring(0, maxCharCount - text.length);
        }
        text += `${text ? "," : ""}${part}`;
    }

    return values.length ? `${text} (+${values.length})` : text;
}

/**
 * A `"text"` filter's chip text: `contains smith` — the operator word spelled as the popover's
 * chip is labelled (`starts with`, not `startsWith`), then the text as typed; a text-free
 * operator is the word alone: `is empty`.
 */
function textFilterValues(filter: Filter): string {
    const value = filter.value as TextFilterValue | undefined;
    if (!value) return "";
    const op = value.op ?? "contains";
    if (!textFilterOpNeedsText(op)) return textFilterOpLabel(op);
    if (!value.text) return "";
    return `${textFilterOpLabel(op)} ${value.text}`;
}

/**
 * The chip's text: a custom filter's own `label`, else the built-in value list.
 *
 * The host's label is not truncated. `MAX_LABEL_CHARS` exists because a checklist of twenty
 * values would push every other chip off the bar; a `label` that long is the definition's
 * decision, and the chip ellipsizes what does not fit.
 *
 * Guarded, because it is host code on the bar's redraw path: a throw here would leave the bar
 * permanently stale rather than showing one wrong chip.
 */
function filterValues<R>(
    filter: Filter,
    maxCharCount: number,
    column?: Column<R>,
): string {
    const definition = column?.filter;
    if (definition) {
        try {
            return definition.label(filter.value, column!);
        } catch (e) {
            console.warn(
                `av-grid: the "${definition.name}" filter's \`label\` threw for column ` +
                    `"${filter.columnKey}":`,
                e,
            );
            return definition.name;
        }
    }
    if (filter.type === "text") return textFilterValues(filter);
    // Of a column that is gone, with a filter of its own: nobody can read its value any more.
    if (filter.type !== undefined && filter.type !== "options") return filter.type;
    return optionsFilterValues(filter, maxCharCount);
}

/** Every value, for the chip's tooltip — the whole list the label had to cut short. */
function fullValues<R>(filter: Filter, column?: Column<R>): string {
    // A custom filter has one label and no list behind it, so the tooltip is that label.
    if (column?.filter) return filterValues(filter, MAX_LABEL_CHARS, column);
    // Only the list of an options filter is ever cut short.
    if (filter.type !== undefined && filter.type !== "options") {
        return filterValues(filter, MAX_LABEL_CHARS, column);
    }
    const values = Array.isArray(filter.value) ? filter.value : [];
    return values.map((o) => optionText(o, filter.displayFormat)).join(", ");
}

export interface FilterBarOptions<R = any> {
    /** The grid whose filters this bar shows. */
    model: AVGridModel<R>;
    /** Added to the bar's root element. */
    className?: string;
    /** Emitted as `data-name`, for finding this bar in a test or a devtools tree. */
    name?: string;
    /**
     * The ✕ that removes all filters, at the bar's right end. Default `true`. Pass `false`
     * for a bar embedded in a toolbar that has its own clear control — wire that control to
     * `grid.clearFilters()`.
     */
    clearButton?: boolean;
    /** Column keys whose chips stay first on the bar, active or inactive. */
    pinned?: readonly string[];
}

/**
 * The strings a chip shows for one filter — for a host drawing its own chips.
 * `grid.describeFilter(filter)` is the public way in.
 */
export interface FilterChipText {
    /** The chip's leading label: the column's name. */
    name: string;
    /** The value list, truncated the way the built-in chip truncates: `open,pending (+3)`. */
    values: string;
    /** The tooltip: the full untruncated list behind `values`. */
    title: string;
}

/**
 * The host's `filterLabel`, if any, over the built-in text. Guarded like a definition's
 * `label`: host code on the bar's redraw path, so a throw warns, naming the column, and the
 * chip shows the default rather than the bar going stale.
 */
function hostLabel<R>(
    model: AVGridModel<R>,
    filter: Filter,
    column: Column<R> | undefined,
    defaultText: string,
): string | undefined {
    const hook = model.options.filterLabel;
    if (!hook) return undefined;
    try {
        const out = hook(filter, column, defaultText);
        return typeof out === "string" ? out : undefined;
    } catch (e) {
        console.warn(`av-grid: \`filterLabel\` threw for column "${filter.columnKey}":`, e);
        return undefined;
    }
}

/**
 * The strings the built-in chip would show for this filter — the bar's own chips and
 * `grid.describeFilter()` both come through here, so the two can never disagree. A host
 * `filterLabel` replaces `values` and, being untruncated, the tooltip's list as well.
 */
export function describeFilter<R>(model: AVGridModel<R>, filter: Filter): FilterChipText {
    // The full set: a filter on a hidden column still reads by its definition's `label`, and
    // `filterLabel` still receives the column.
    const column = model.models.columns.columnByKey(filter.columnKey);
    const name = filter.columnName ?? filter.columnKey;
    const builtIn = filterValues(filter, MAX_LABEL_CHARS, column);
    const override = hostLabel(model, filter, column, builtIn);
    return {
        name,
        values: override ?? builtIn,
        title: `${name}: ${override ?? fullValues(filter, column)}`,
    };
}

export class FilterBar<R = any> {
    /** The bar's root. Append it wherever you want the bar to be. */
    readonly element: HTMLDivElement;

    private readonly model: AVGridModel<R>;
    private readonly chips: HTMLDivElement;
    private readonly clearButton?: HTMLButtonElement;
    private readonly subscription: { unsubscribe: () => void };

    /**
     * Chips by column key, kept across redraws so an open popover's anchor stays in the
     * document. Rebuilt only when the chip's own text changes — which is what `data-signature`
     * on the element records.
     */
    private readonly chipElements = new Map<string, HTMLElement>();

    /** Which chip's popover is open, so its caret points up and it stays lit. */
    private openKey?: string;

    private destroyed = false;
    private pinned: readonly string[];

    constructor(options: FilterBarOptions<R>) {
        this.model = options.model;
        this.pinned = Array.from(new Set(options.pinned ?? []));

        const doc = document;
        this.element = doc.createElement("div");
        this.element.className = ["avg-filter-bar", options.className]
            .filter(Boolean)
            .join(" ");
        this.element.setAttribute("data-type", "filter-bar");
        if (options.name) this.element.setAttribute("data-name", options.name);

        this.chips = doc.createElement("div");
        this.chips.className = "avg-filter-bar-chips";
        this.element.append(this.chips);
        if (options.clearButton !== false) {
            this.clearButton = createIconButton(closeIcon, "clear-all", {
                title: "Remove all filters",
                className: "avg-filter-bar-clear",
            });
            this.element.append(this.clearButton);
        }

        // One listener for the whole bar, resolved by `data-action` — the same rule the grid
        // itself follows, and the reason a chip can be rebuilt without unbinding anything.
        this.element.addEventListener("click", this.onClick);
        this.element.addEventListener("keydown", this.onKeyDown);
        this.subscription = this.model.events.onFiltersChanged.subscribe(this.refresh);

        this.refresh();
    }

    /** Redraw from the model. Called for you whenever the filters change. */
    refresh = (): void => {
        if (this.destroyed) return;

        const filters = this.model.models.filters.filters;
        const next: HTMLElement[] = [];
        const live = new Set<string>();
        const byKey = new Map(filters.map((f) => [f.columnKey, f] as const));
        const order: Array<{ key: string; filter?: Filter }> = [];
        for (const key of this.pinned) {
            if (this.model.models.columns.columnByKey(key)) {
                order.push({ key, filter: byKey.get(key) });
            }
        }
        const pinnedKeys = new Set(order.map((item) => item.key));
        for (const filter of filters) {
            if (!pinnedKeys.has(filter.columnKey)) {
                order.push({ key: filter.columnKey, filter });
            }
        }

        for (const { key, filter } of order) {
            const text = filter ? describeFilter(this.model, filter) : this.inactiveText(key);
            // NUL-separated: a separator no column name or value can contain.
            const signature =
                `${filter ? "a" : "i"}${pinnedKeys.has(key) ? "p" : ""}\0` +
                `${text.name}\0${text.values}\0${text.title}`;
            let chip = this.chipElements.get(key);
            if (!chip || chip.getAttribute("data-signature") !== signature) {
                chip = this.buildChip(key, filter, pinnedKeys.has(key), signature, text);
                this.chipElements.set(key, chip);
            }
            live.add(key);
            next.push(chip);
        }

        for (const key of Array.from(this.chipElements.keys())) {
            if (!live.has(key)) this.chipElements.delete(key);
        }

        // Putting a chip back takes the focus from it, and a rebuilt or removed one has lost it.
        const focused = this.chips.contains(document.activeElement)
            ? document.activeElement
            : null;
        const focusedChip = focused?.closest(".avg-filter-chip");
        const at = focusedChip ? Array.from(this.chips.children).indexOf(focusedChip) : -1;
        this.chips.replaceChildren(...next);
        if (focused && focusedChip) {
            const key = focusedChip.getAttribute("data-column-key") ?? "";
            this.focusChip(
                this.chipElements.get(key) ?? next[Math.min(at, next.length - 1)],
                focused.getAttribute("data-action") ?? "edit",
            );
        }
        // Hidden rather than empty: an empty bar is a strip of border and background that looks
        // like a rendering fault, and it would push the grid down for nothing.
        this.element.classList.toggle("avg-filter-bar-empty", !order.length);
        this.clearButton?.classList.toggle("avg-filter-bar-clear-hidden", !filters.length);
        this.syncOpen();
    };

    setPinned(keys: readonly string[] | undefined): void {
        const next = Array.from(new Set(keys ?? []));
        if (next.length === this.pinned.length && next.every((key, i) => key === this.pinned[i])) return;
        this.pinned = next;
        this.refresh();
    }

    private inactiveText(key: string): FilterChipText {
        const name = this.model.models.filters.filterOrDefault(key).columnName ?? key;
        return { name, values: "", title: name };
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.element.removeEventListener("click", this.onClick);
        this.element.removeEventListener("keydown", this.onKeyDown);
        this.subscription.unsubscribe();
        // Only if it is ours: another bar, or the header funnel, may own the open popover.
        if (this.openKey && this.model.flags.filterPopover?.columnKey === this.openKey) {
            this.model.flags.filterPopover.close();
        }
        this.chipElements.clear();
        this.element.remove();
    }

    // =========================================================================================
    // Chips
    // =========================================================================================

    /**
     * Build one chip from the strings `describeFilter` resolved. The signature is what it renders
     * as one string: different signature, different chip — which is also how a changed
     * `filterLabel` answer reaches the bar on the next refresh.
     */
    private buildChip(
        key: string,
        filter: Filter | undefined,
        isPinned: boolean,
        signature: string,
        text: FilterChipText,
    ): HTMLElement {
        const chip = document.createElement("span");
        chip.className = filter ? "avg-filter-chip" : "avg-filter-chip avg-filter-chip--inactive";
        chip.setAttribute("data-signature", signature);
        // The key goes on the chip rather than being looked up by position: chips are rebuilt
        // as the filters change, and a handler that read an index would act on the wrong one.
        chip.setAttribute("data-column-key", key);
        if (isPinned) chip.setAttribute("data-pinned", "");

        const body = document.createElement("span");
        body.className = "avg-filter-chip-body";
        body.setAttribute("data-action", "edit");
        body.setAttribute("role", "button");
        body.setAttribute("aria-haspopup", "dialog");
        body.tabIndex = 0;
        body.title = text.title;

        const name = document.createElement("span");
        name.className = "avg-filter-chip-name";
        name.textContent = filter ? `${text.name}:` : text.name;

        const values = document.createElement("span");
        values.className = "avg-filter-chip-values";
        values.textContent = text.values;

        const caret = document.createElement("span");
        caret.className = "avg-filter-chip-caret";
        caret.innerHTML = chevronDownIcon;

        body.append(name);
        if (filter) body.append(values, caret);
        chip.append(body);
        if (filter) {
            chip.append(
                createIconButton(closeIcon, "remove", {
                    title: "Remove filter",
                    className: "avg-filter-chip-remove",
                }),
            );
        }
        return chip;
    }

    /** Point the open chip's caret up and light it. Nothing else about the chip changes. */
    private syncOpen(): void {
        for (const [key, chip] of this.chipElements) {
            const open = key === this.openKey;
            chip.classList.toggle("avg-filter-chip-open", open);
            chip.firstElementChild?.setAttribute("aria-expanded", String(open));
            const caret = chip.querySelector(".avg-filter-chip-caret");
            if (caret) caret.innerHTML = open ? chevronUpIcon : chevronDownIcon;
        }
    }

    /**
     * Focus a part of a chip: the body, or the ✕ if it was the ✕ that had the focus. With no chip
     * left the focus goes to the grid, where the filter was.
     */
    private focusChip(chip: HTMLElement | undefined, action = "edit"): void {
        const part =
            chip?.querySelector<HTMLElement>(`[data-action="${action}"]`) ??
            chip?.querySelector<HTMLElement>('[data-action="edit"]');
        if (part) part.focus({ preventScroll: true });
        else this.model.focusGrid();
    }

    // =========================================================================================
    // Interaction
    // =========================================================================================

    /** Enter and Space press a chip, as they press the ✕ beside it, which is a real button. */
    private onKeyDown = (e: KeyboardEvent): void => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const target = e.target as Element | null;
        if (target?.getAttribute("data-action") !== "edit") return;
        e.preventDefault();
        const columnKey = target.closest(".avg-filter-chip")?.getAttribute("data-column-key");
        if (columnKey) void this.edit(columnKey, target);
    };

    private onClick = (e: MouseEvent): void => {
        const target = (e.target as Element | null)?.closest?.("[data-action]");
        if (!target || !this.element.contains(target)) return;

        const action = target.getAttribute("data-action");
        if (action === "clear-all") {
            this.model.models.filters.clearFilters();
            // The button hides with the last filter, and takes the focus along.
            if (document.activeElement === this.clearButton) this.model.focusGrid();
            return;
        }

        const columnKey = target
            .closest(".avg-filter-chip")
            ?.getAttribute("data-column-key");
        if (!columnKey) return;

        if (action === "remove") {
            this.model.models.filters.removeFilter(columnKey);
        } else if (action === "edit") {
            void this.edit(columnKey, target);
        }
    };

    /**
     * Open this chip's popover, anchored to the chip body, and keep the chip lit until it
     * closes.
     *
     * A second click closes instead of reopening — `Popover` exempts its own anchor from
     * outside-dismissal so that this decision is made here, exactly as the header funnel makes
     * it. The ✕ is *outside* the anchor, so clicking it while the popover is open dismisses it
     * and removes the filter, which is the one thing a user doing that can have meant.
     */
    private async edit(columnKey: string, anchor: Element): Promise<void> {
        if (this.model.flags.filterPopover?.columnKey === columnKey) {
            this.model.flags.filterPopover.close();
            return;
        }

        this.openKey = columnKey;
        this.syncOpen();
        try {
            await showFilterPopover(this.model, columnKey, {
                anchor,
                offset: CHIP_OFFSET,
            });
        } finally {
            // Only if it is still this chip's: a click on another chip opens that one before
            // this promise settles, and clearing the flag then would unlight the wrong chip.
            if (this.openKey === columnKey) {
                this.openKey = undefined;
                this.syncOpen();
            }
            // Applying a filter rebuilds the chip the popover would give the focus back to.
            const { activeElement, body } = document;
            if (!this.destroyed && (!activeElement || activeElement === body)) {
                this.focusChip(this.chipElements.get(columnKey));
            }
        }
    }
}
