/**
 * Which row of the new row set is the row we knew in the old one?
 *
 * The one place that question is answered, for everything that holds a row across a `setRows()`:
 * the order an edit holds steady, the open editor, and the cells of a paste or a delete that is
 * half done when the host replaces its rows. In order:
 *
 * 1. the same object is the same row;
 * 2. the same key is the same row;
 * 3. **a row rebuilt in place** — only when every other row stands exactly where it stood. A host
 *    that answers an edit with `rows.map((r) => (r === e.row ? { ...r, name } : r))` and has no
 *    ids produces a row with a new key at the old position; so does one that lets the user edit
 *    the id. Position is weak evidence in general, so the caller names the rows it may be used for.
 *    Rows that repeat an `id` the grid inferred the key from count too, when the `id` at the
 *    position is still the same one: their keys are per object and do not survive a rebuild.
 *
 * Anything else is gone. Guessing would write a value into a row the user never saw.
 *
 * Built per row set, and lazy. The answer to an edit usually is the same rows in the same places, so
 * that is looked at first, in one pass that ends at the first row that stands elsewhere.
 */

import { inferredRowId } from "../validate";

export class RowCarry<R> {
    /** Old row → new row when nothing moved, or `null` when something did. */
    private inPlace?: Map<R, R> | null;
    /** The rows in `inPlace` that only their position speaks for. */
    private readonly guessed = new Set<R>();
    private objects?: Set<R>;
    private keys?: Map<string, R>;

    /** `rebuilt` are the rows a host may have replaced: the ones just reported to it. */
    constructor(
        private readonly before: readonly R[],
        private readonly after: readonly R[],
        private readonly getRowKey: (row: R) => string,
        private readonly rebuilt: ReadonlySet<R>,
    ) {}

    /** The row now, or `undefined` when it is gone. `trusted` rows may be told by position alone. */
    find(row: R, trusted: ReadonlySet<R>): R | undefined {
        const there = this.places?.get(row);
        if (there !== undefined && (!this.guessed.has(row) || trusted.has(row))) return there;

        this.objects ??= new Set(this.after);
        return this.objects.has(row) ? row : this.byKey(this.getRowKey(row));
    }

    /**
     * Did no row come, go or move? Then `find`, asked for every old row with the same `trusted`,
     * gives every new row, each for the one that stood in its place.
     */
    isOneToOne(trusted: ReadonlySet<R>): boolean {
        return (
            this.places?.size === this.after.length &&
            [...this.guessed].every((row) => trusted.has(row))
        );
    }

    private get places(): Map<R, R> | null {
        if (this.inPlace === undefined) this.inPlace = this.matchPlaces();
        return this.inPlace;
    }

    private matchPlaces(): Map<R, R> | null {
        const { before, after, getRowKey, rebuilt } = this;
        if (before.length !== after.length) return null;

        const places = new Map<R, R>();
        for (let i = 0; i < before.length; i++) {
            const was = before[i];
            const is = after[i];
            if (was !== is && getRowKey(was) !== getRowKey(is) && !this.sameId(was, is)) {
                if (!rebuilt.has(was)) return null;
                this.guessed.add(was);
            }
            places.set(was, is);
        }
        return places;
    }

    private byKey(key: string): R | undefined {
        if (!this.keys) {
            this.keys = new Map();
            for (const row of this.after) {
                const k = this.getRowKey(row);
                if (!this.keys.has(k)) this.keys.set(k, row);
            }
        }
        return this.keys.get(key);
    }

    private sameId(a: R, b: R): boolean {
        const id = inferredRowId(this.getRowKey, a);
        return id !== undefined && id === inferredRowId(this.getRowKey, b);
    }
}
