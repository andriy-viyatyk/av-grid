/**
 * The layout of the columns — order, width, hidden — as plain JSON, and back onto the columns the
 * grid has now. What is saved is older than the columns it comes back to: some are gone, some are
 * new, and what the host declares about a column wins over what a user once had.
 */

import { isPinnedLeft } from "./gridUtils";
import type { Column, ColumnState } from "./types";

export function columnState<R>(columns: readonly Column<R>[]): ColumnState[] {
    return columns.map(({ key, width, hidden }) => ({
        key: String(key),
        ...(width === undefined ? undefined : { width }),
        hidden: Boolean(hidden),
    }));
}

/**
 * The columns in the order, with the widths and the visibility of `state`.
 *
 * A key that no column has is skipped. A column the state does not name keeps what it has and stays
 * behind the column it follows now. Pinned columns keep to their edge, whatever place was saved.
 */
export function withColumnState<R>(
    columns: readonly Column<R>[],
    state: readonly ColumnState[],
): Column<R>[] {
    const byKey = new Map(columns.map((column) => [String(column.key), column]));
    const saved = new Map(state.filter((s) => byKey.has(s.key)).map((s) => [s.key, s]));

    const order = [...saved.keys()];
    let previous: string | undefined;
    for (const key of byKey.keys()) {
        if (!saved.has(key)) {
            order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, key);
        }
        previous = key;
    }

    return order
        .map((key) => withOneState(byKey.get(key)!, saved.get(key)))
        .sort((a, b) => edgeOf(a) - edgeOf(b));
}

function withOneState<R>(column: Column<R>, state: ColumnState | undefined): Column<R> {
    const next: Column<R> = { ...column };
    // A pinned column has a width in pixels. One saved as a percentage is from before it was pinned.
    if (state?.width !== undefined && !(typeof state.width === "string" && edgeOf(column))) {
        next.width = state.width;
    }
    if (state?.hidden !== undefined && state.hidden !== Boolean(column.hidden)) {
        next.hidden = state.hidden;
    }
    return next;
}

/** Where a column stands: before (`-1`), among (`0`) or after (`1`) the columns that scroll. */
function edgeOf(column: Column<any>): -1 | 0 | 1 {
    if (isPinnedLeft(column)) return -1;
    return column.pinned === "right" ? 1 : 0;
}
