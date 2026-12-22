/**
 * The filter popover — the dispatch point between a column and the body that filters it.
 *
 * ```js
 * const applied = await showFilterPopover(model, { columnKey: "status" });
 * ```
 *
 * Ported from `filters/FilterPopover.tsx`. There, the open popover was state in a React
 * context, rendered by a component mounted next to the grid; here it is a function that mounts
 * a `Popover`, and the shape the reference reached one level up — **a promise that resolves
 * when the popover closes** — is the whole API. It resolves with the filter that was applied,
 * or `undefined` if the popover was dismissed.
 *
 * The body is chosen by the column: a `filter` definition of its own, else its `filterType`,
 * else the filter's own `type`. Three arms — the built-in checklist, the built-in text filter
 * (`filterType: "text"`), and a host's element, which the grid wraps in the same panel and the
 * same Apply / Clear.
 */

import type { AVGridModel } from "../model/AVGridModel";
import type { Filter, Point } from "../types";
import { Popover, popoverHost, type PopoverSize } from "./Popover";
import {
    OptionsFilterContent,
    OPTIONS_FILTER_MIN_WIDTH,
} from "./OptionsFilterContent";
import { CustomFilterContent } from "./CustomFilterContent";
import { TextFilterContent } from "./TextFilterContent";

/**
 * What the popover needs of whatever is inside it. `OptionsFilterContent` and
 * `CustomFilterContent` both satisfy it, which is what keeps the dispatch to two lines.
 */
interface FilterPopoverBody {
    readonly element: HTMLElement;
    focus(): void;
    measure(): void;
    destroy(): void;
}

export interface ShowFilterPopoverOptions {
    /**
     * What to anchor to. Defaults to the column's own funnel button, so the common call is
     * `showFilterPopover(model, { columnKey })` and nothing else.
     *
     * Never a data cell: cells are pooled, so one scrolled out from under an open popover
     * re-anchors it to a different row.
     */
    anchor?: Element | Point;
    /** `[cross, main]` — passed through to `Popover`, for a caller nudging it off its anchor. */
    offset?: [number, number];
    /** Open at a size the host remembered from the last time the user resized it. */
    size?: PopoverSize;
    /** Fired while the user drags the resize grip, with the live size. */
    onResize?: (size: PopoverSize) => void;
}

const FUNNEL = '[data-type="filter-button"]';

/** The header cell of `columnKey`, if that column is currently rendered. */
function headerFor<R>(model: AVGridModel<R>, columnKey: string): Element | undefined {
    const root = model.renderModel?.gridRef.current;
    // Scanned rather than selected: a column key is host-supplied and can hold anything a
    // JavaScript property can, which is not the same set an attribute selector can express.
    const cells = root?.querySelectorAll('[data-type="header-cell"]');
    return Array.from(cells ?? []).find((c) => c.getAttribute("data-column-key") === columnKey);
}

/** Its funnel, or the cell itself. */
function funnelFor<R>(model: AVGridModel<R>, columnKey: string): Element | undefined {
    const header = headerFor(model, columnKey);
    return header?.querySelector(FUNNEL) ?? header;
}

/**
 * Header cells are pooled. Once the column has been scrolled out of view, the element the popover was
 * anchored to belongs to another column, or to none, and the column has another one when it is back.
 */
function headerAnchor<R>(
    model: AVGridModel<R>,
    columnKey: string,
    anchor: Element | Point,
): (() => Element | undefined) | undefined {
    if (!(anchor instanceof Element) || headerFor(model, columnKey)?.contains(anchor) !== true) {
        return undefined;
    }
    return anchor.matches(FUNNEL)
        ? () => funnelFor(model, columnKey)
        : () => headerFor(model, columnKey);
}

/**
 * Open the filter popover for one column and resolve when it closes.
 *
 * Applying inside the popover goes through `FiltersModel.applyFilter`, so the rows are already
 * filtered by the time the promise resolves — the return value is for a caller that wants to
 * know *what* was applied, not a value it has to do something with.
 */
export function showFilterPopover<R>(
    model: AVGridModel<R>,
    columnKey: string,
    options: ShowFilterPopoverOptions = {},
): Promise<Filter | undefined> {
    const filters = model.models.filters;
    const column = model.models.columns.columnByKey(columnKey);
    // A filter may outlive its column. Its chip still opens it, with the built-in body of its type.
    if (!column && !filters.isFiltered(columnKey)) {
        console.warn(
            `av-grid: showFilterPopover("${columnKey}") — no such column. ` +
                `Available: ${model.options.columns.map((c) => String(c.key)).join(", ")}.`,
        );
        return Promise.resolve(undefined);
    }

    const filter = filters.filterOrDefault(columnKey);
    // The column's own definition wins, then `filterType`, then the filter's. One arm is the
    // library's checklist and the other is the host's element; everything after this point is
    // the same for both.
    const definition = column?.filter;
    const type = definition
        ? definition.name
        : (column?.filterType ?? filter.type ?? "options");
    if (!definition && type !== "options" && type !== "text") {
        console.warn(
            `av-grid: no filter body for filterType "${type}" on column "${columnKey}". ` +
                `The built-in types are "options" and "text"; a filter type of your own is a ` +
                `\`filter\` definition on the column` +
                (column ? `.` : `, which is not in the grid any more.`),
        );
        return Promise.resolve(undefined);
    }

    // One at a time. Two popovers over one grid would both be editing the same filter list, and
    // the second to apply would silently win.
    model.flags.filterPopover?.close();

    const gridRoot = model.renderModel?.gridRef.current;
    const anchor = options.anchor ?? funnelFor(model, columnKey);
    if (!anchor) {
        console.warn(
            `av-grid: showFilterPopover("${columnKey}") — the column is not rendered, ` +
                `so there is nothing to anchor to. Pass an anchor element or a point.`,
        );
        return Promise.resolve(undefined);
    }

    const anchorWidth = anchor instanceof Element ? anchor.clientWidth : 0;
    const width = Math.max(anchorWidth, OPTIONS_FILTER_MIN_WIDTH);
    // The reference carried this flag too, for the same reason: once the user has dragged the
    // popover to a size, the option count no longer gets to decide it.
    let resized = Boolean(options.size);

    // The checklist is the only body that is resized: it is a scrolling list of unknown
    // length, where a host's element and the text filter have intrinsic sizes.
    const isChecklist = !definition && type !== "text";

    const popover = new Popover<Filter>({
        anchor,
        currentAnchor: headerAnchor(model, columnKey, anchor),
        // An element anchor resolves its own mount host; a *point* — `showFilterPopover` takes
        // one, so a host can open a column's filter from its own UI — has nothing to ask, and
        // the grid root answers instead. See `popoverHost` (task 63).
        container:
            anchor instanceof Element
                ? undefined
                : popoverHost(gridRoot, gridRoot?.ownerDocument ?? document),
        className: "avg-filter-popover",
        placement: "bottom-start",
        offset: options.offset,
        resizable: isChecklist,
        size: options.size,
        minWidth: isChecklist ? OPTIONS_FILTER_MIN_WIDTH : undefined,
        minHeight: isChecklist ? 160 : undefined,
        onResize: (size) => {
            resized = true;
            options.onResize?.(size);
        },
    });

    // Apply, then close with what was applied. Both, in that order: the popover's promise is
    // the caller's signal that the grid has already been filtered.
    const applyAndClose = (applied: Filter): void => {
        filters.applyFilter(applied);
        popover.close(filters.filterFor(applied.columnKey));
    };

    let body: FilterPopoverBody;
    if (column && definition) {
        try {
            body = new CustomFilterContent<R>({
                column,
                definition,
                filter,
                onApply: applyAndClose,
                onClose: () => popover.close(undefined),
            });
        } catch (e) {
            // Host code, called for the first time here. A throw takes the popover with it and
            // leaves the grid alone, rather than opening an empty panel.
            console.warn(
                `av-grid: the "${definition.name}" filter on column "${columnKey}" failed to ` +
                    `build its body:`,
                e,
            );
            popover.destroy();
            return Promise.resolve(undefined);
        }
    } else if (type === "text") {
        body = new TextFilterContent({
            filter,
            ops: column?.textFilterOps,
            onApply: applyAndClose,
        });
    } else {
        // Declared before it is built: the body reports its preferred height from inside its own
        // constructor, when the options resolve synchronously.
        let optionsBody: OptionsFilterContent<R>;
        optionsBody = new OptionsFilterContent<R>({
            model,
            filter,
            onApply: applyAndClose,
            width,
            onPreferredHeight: (height) => {
                if (resized) return;
                popover.setSize({ width, height });
                // The list only draws the rows its viewport holds, and the viewport just changed.
                optionsBody?.measure();
            },
        });
        body = optionsBody;
    }
    popover.content.appendChild(body.element);
    popover.root.setAttribute("role", "dialog");
    popover.root.setAttribute("aria-label", filter.columnName ?? columnKey);

    // The funnel of the column being edited stays lit while the popover is open, so a user who
    // has scrolled sideways can see which column they are filtering.
    model.flags.filterPopover = { columnKey, close: popover.close };
    model.update({ rows: [0] });

    const closed = popover.show().then((applied) => {
        // First, because a host's body may throw when it is destroyed, and a popover that still
        // counts as open would make the next click on the funnel close it instead of opening one.
        if (model.flags.filterPopover?.close === popover.close) {
            model.flags.filterPopover = undefined;
            model.update({ rows: [0] });
        }
        try {
            body.destroy();
        } catch (e) {
            console.warn(`av-grid: the filter body of column "${columnKey}" threw in destroy:`, e);
        }
        return applied;
    });

    // Both after the popover is on screen. The list measures its own viewport to know how many
    // rows to draw, and it was built inside a panel that had not been mounted yet — measured
    // then, it would have found zero and drawn nothing.
    body.measure();
    body.focus();
    return closed;
}
