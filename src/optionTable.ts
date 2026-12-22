/**
 * What each option is: how it is checked, what the grid keeps for it, and what has to happen when
 * it changes.
 *
 * `create()` and `setOptions()` both read this table, so an option cannot be checked by one and
 * accepted by the other, or work in one and be ignored in the other. The type of `OPTION_TABLE`
 * asks for an entry per option: a new one that is not listed here does not compile.
 *
 * A call has two halves, and everything that can refuse a value is in the first one:
 *
 * 1. `resolveOptions` checks every value against the options **as they will be** — the new columns
 *    against the new rows, the new sort against the new columns — and fills in the defaults.
 * 2. `applyOptions` stores the result and tells the rest of the grid.
 *
 * An explicit `undefined` is the way to ask for a default. It is what a host adapter sends for a
 * prop that went away, and it means the same here as leaving the option out of `create()`.
 */

import { defaultRowHeight, type LengthFunc, type RenderGridShellOptions } from "av-render-grid";
import type { AVGridModel } from "./model/AVGridModel";
import {
    CALLBACK_OPTION_KEYS,
    type AVGridOptions,
    type CallbackOptionKey,
    type ResolvedOptions,
} from "./options";
import {
    AVGridError,
    columnKeys,
    inferGetRowKey,
    requireOptions,
    resolveColumns,
    validateColumns,
    validateFilters,
    validateFooterRows,
    validateGetRowKey,
    validateHeight,
    validateOnTreeToggle,
    validatePersistFilters,
    validateRows,
    validateSelected,
    validateSort,
    validateTreeColumn,
} from "./validate";

/** Rendered outside the viewport. Four rows absorbs a fast scroll; one column is plenty. */
const DEFAULT_OVERSCAN_ROW = 4;
const DEFAULT_OVERSCAN_COLUMN = 1;

/** The parts of a grid an option can reach. `AVGrid` provides them; nothing else does. */
export interface OptionTarget<R> {
    readonly model: AVGridModel<R>;
    /** The engine's `rowHeight`, which `rowHeight`, `headerHeight` and column groups decide. */
    engineRowHeight(): number | LengthFunc;
    /** The engine's `height`, which depends on `growToHeight` and on the host element. */
    rootHeight(): string | undefined;
    injectStyles(): void;
    syncAffordances(): void;
    syncAria(): void;
    syncCellBorders(): void;
    syncColumnGroups(): void;
    syncFilterBar(): void;
    syncHighlight(): void;
}

interface OptionRule<V> {
    /**
     * Check the value and return what the grid keeps for it. Throw an `AVGridError` to refuse it.
     *
     * `next` is the options as they will be, those above this one in the table already resolved.
     * `current` is the options of a live grid, and is not there at `create()`.
     */
    resolve?: (
        value: V | undefined,
        next: ResolvedOptions<any>,
        current?: ResolvedOptions<any>,
    ) => V | undefined;
    /**
     * For state the grid itself changes too: the setter that compares, stores and reports it. It
     * runs for every option given. An option without one is simply stored.
     */
    set?: (
        model: AVGridModel<any>,
        next: ResolvedOptions<any>,
        given: ReadonlySet<string>,
    ) => void;
    /**
     * What has to follow when a stored option changed, besides the repaint that always does.
     * Options that share a function run it once.
     */
    apply?: (target: OptionTarget<any>) => void;
    /** What the engine is given for it, at `create()` and when it changed. */
    engine?: (target: OptionTarget<any>) => Partial<RenderGridShellOptions>;
    /** Read once. `setOptions()` ignores it. */
    createOnly?: true;
}

type OptionTable = {
    [K in keyof Required<AVGridOptions>]: OptionRule<AVGridOptions[K]>;
};

/** Read where it is used, each time. Storing it is all there is to do. */
const STORED: OptionRule<any> = {};

const syncAffordances = (target: OptionTarget<any>) => target.syncAffordances();
const syncColumnGroups = (target: OptionTarget<any>) => target.syncColumnGroups();
const syncHighlight = (target: OptionTarget<any>) => target.syncHighlight();
const refilterRows = ({ model }: OptionTarget<any>) => model.models.rows.refilterRows();
const engineRowHeight = (target: OptionTarget<any>) => ({ rowHeight: target.engineRowHeight() });

/**
 * **The order of the entries is the order they are resolved and applied in**, and the first half
 * of it matters: columns are checked against rows, a sort and filters against columns, and a focus
 * finds its cell in all of them.
 */
const OPTION_TABLE: OptionTable = {
    // --- the data, and what orders it --------------------------------------
    rows: {
        resolve: (rows) => validateRows(rows),
        // Together with new columns they go in through those, in one step.
        set: (model, next, given) => {
            if (!given.has("columns")) model.setRows(next.rows);
        },
    },
    getRowKey: {
        resolve: (getRowKey, { rows }) => validateGetRowKey(getRowKey) ?? inferGetRowKey(rows),
    },
    columns: {
        // A key the grid already has stays acceptable: its column may have no value in any row yet.
        resolve: (columns, next, current) =>
            resolveColumns(
                columns,
                next.rows,
                current && columnKeys(current.columns),
                Boolean(next.externalFilter),
            ),
        set: (model, next, given) => {
            // The rows first, because the columns are applied to them.
            if (given.has("rows")) model.models.rows.takeRows(next.rows);
            model.setColumns(next.columns);
        },
    },
    selectColumn: {
        apply: ({ model }) => model.models.columns.updateColumnsData(model.options.columns),
    },
    externalFilter: {
        resolve: (value, next, current) => {
            // Turned off, `match` is needed again: a definition accepted without one must not be
            // left keeping every row. New columns have been checked for it above.
            if (!value && current?.externalFilter && next.columns === current.columns) {
                validateColumns(next.columns, next.rows, columnKeys(current.columns));
            }
            return Boolean(value);
        },
        apply: refilterRows,
    },
    externalSort: { resolve: Boolean, apply: refilterRows },
    searchString: { set: (model, next) => model.setSearchString(next.searchString) },
    filters: {
        resolve: (filters, next, current) =>
            validateFilters(filters, next.columns, current?.filters),
        set: (model, next) => model.setFilters(next.filters),
    },
    // Before `sort`, whose arity follows it.
    multiSort: {
        resolve: Boolean,
        apply: ({ model }) => model.models.sortColumn.normalizeArity(),
    },
    sort: {
        resolve: (sort, next, current) => {
            const checked = validateSort(sort, next.columns, next.multiSort, current?.sort);
            // Unsorted is `undefined` in either mode.
            return Array.isArray(checked) && !checked.length ? undefined : checked;
        },
        set: (model, next) => model.setSort(next.sort ?? undefined),
    },
    onTreeToggle: { resolve: (onTreeToggle) => validateOnTreeToggle(onTreeToggle) },
    treeColumn: { resolve: (tree, next) => validateTreeColumn(tree, next.columns) },

    // --- what is selected in it --------------------------------------------
    selected: {
        resolve: (selected) => validateSelected(selected),
        set: (model, next) => model.models.selected.setSelected(next.selected),
    },
    focus: { set: (model, next) => model.models.focus.setFocus(next.focus ?? undefined) },
    tabWraps: STORED,

    // --- editing and structure ---------------------------------------------
    // An editor left open on a grid that is not editable any more would commit on its next blur.
    editable: { apply: ({ model }) => model.models.editing.settle() },
    canAddRows: { apply: syncAffordances },
    canDeleteRows: STORED,
    canAddColumns: { apply: syncAffordances },
    canDeleteColumns: STORED,
    newRow: STORED,
    newColumn: STORED,
    addRowLabel: { apply: syncAffordances },
    rowNoun: { apply: syncAffordances },
    disableClipboard: STORED,

    // --- layout ------------------------------------------------------------
    rowHeight: {
        resolve: (height) => validateHeight("rowHeight", height) ?? defaultRowHeight,
        engine: engineRowHeight,
    },
    // No default to fill in: it follows `rowHeight`, whatever that is at the time.
    headerHeight: {
        resolve: (height) => validateHeight("headerHeight", height),
        engine: engineRowHeight,
    },
    fitToWidth: { engine: ({ model }) => ({ fitToWidth: model.options.fitToWidth ?? false }) },
    growToHeight: {
        engine: (target) => ({
            height: target.rootHeight(),
            growToHeight: target.model.options.growToHeight,
        }),
    },
    growToWidth: { engine: ({ model }) => ({ growToWidth: model.options.growToWidth }) },
    overscanRow: {
        engine: ({ model }) => ({
            overscanRow: model.options.overscanRow ?? DEFAULT_OVERSCAN_ROW,
        }),
    },
    overscanColumn: {
        engine: ({ model }) => ({
            overscanColumn: model.options.overscanColumn ?? DEFAULT_OVERSCAN_COLUMN,
        }),
    },
    whiteSpaceY: { engine: ({ model }) => ({ whiteSpaceY: model.options.whiteSpaceY }) },
    initialScroll: { createOnly: true },
    footerRows: {
        resolve: (footerRows) => validateFooterRows(footerRows),
        apply: (target) => target.syncAria(),
        engine: ({ model }) => ({ stickyBottom: model.options.footerRows?.length ?? 0 }),
    },
    extraElement: { apply: syncAffordances },

    // --- presentation ------------------------------------------------------
    name: { engine: ({ model }) => ({ name: model.options.name }) },
    className: {
        engine: ({ model }) => ({
            className: ["avg-grid", model.options.className].filter(Boolean).join(" "),
        }),
    },
    injectStyles: { apply: (target) => target.injectStyles() },
    cellBorders: { apply: (target) => target.syncCellBorders() },
    highlightSearch: { apply: syncHighlight },
    highlightString: { apply: syncHighlight },
    filterBar: { apply: (target) => target.syncFilterBar() },

    // --- filtering, sorting and menus: what the user may do -----------------
    // Read when a filter is stored. What is in the storage is read at `create()` alone.
    persistFilters: { resolve: (persist) => validatePersistFilters(persist) },
    onGetOptions: STORED,
    disableSorting: STORED,
    disableFiltering: STORED,
    disableColumnReorder: STORED,
    disableContextMenu: STORED,
    onGridContextMenu: STORED,
    menuIcons: STORED,

    // --- callbacks ---------------------------------------------------------
    ...(Object.fromEntries(CALLBACK_OPTION_KEYS.map((key) => [key, STORED])) as Record<
        CallbackOptionKey,
        OptionRule<any>
    >),
    columnGroupRender: { apply: syncColumnGroups },
    columnGroupClass: { apply: syncColumnGroups },
};

const RULES = Object.entries(OPTION_TABLE) as [string, OptionRule<any>][];

/** A name that is not an option is kept, as `create()` keeps it, and means nothing. */
const ruleOf = (key: string): OptionRule<any> =>
    (OPTION_TABLE as Record<string, OptionRule<any>>)[key] ?? STORED;

/**
 * Check every option given, fill in the defaults, and return the options as they will be. Throws
 * an `AVGridError` that names the option, and changes nothing.
 *
 * `current` is the options of a live grid: then only what is given is checked, against the rest.
 */
export function resolveOptions<R>(
    options: unknown,
    current?: ResolvedOptions<R>,
): ResolvedOptions<R> {
    if (!current) requireOptions(options);

    const given = { ...(options as Partial<AVGridOptions<R>>) };
    const next: Record<string, any> = { ...current, ...given };
    for (const [key, { resolve }] of RULES) {
        if (!resolve || (current && !(key in given))) continue;
        try {
            next[key] = resolve(next[key], next as ResolvedOptions<R>, current);
        } catch (e) {
            if (e instanceof AVGridError) e.option = key;
            throw e;
        }
    }
    return next as ResolvedOptions<R>;
}

/**
 * Give a live grid some of its options again. Every one of them is checked before any is applied.
 * Returns what the engine has to be told.
 */
export function applyOptions<R>(
    target: OptionTarget<R>,
    options: Partial<AVGridOptions<R>>,
): Partial<RenderGridShellOptions> {
    const { model } = target;
    const next: Record<string, any> = resolveOptions<R>(options, model.options);
    const held: Record<string, any> = model.options;

    const given = new Set(Object.keys(options).filter((key) => !ruleOf(key).createOnly));
    const changed = new Set<string>();
    for (const key of given) {
        if (ruleOf(key).set) continue;
        // An object passed again may have been changed in place, and nobody here can tell.
        const same = Object.is(held[key], next[key]);
        if (!same || (typeof next[key] === "object" && next[key] !== null)) changed.add(key);
        held[key] = next[key];
    }

    const applied = new Set<unknown>();
    for (const [key, { set, apply }] of RULES) {
        if (!given.has(key)) continue;
        set?.(model, next as ResolvedOptions<R>, given);
        if (apply && changed.has(key) && !applied.has(apply)) {
            applied.add(apply);
            apply(target);
        }
        // Both may run host code, which may have destroyed the grid.
        if (model.disposed) return {};
    }

    return engineOptions(target, changed);
}

/** The engine's share of the options: of all of them, or of the ones in `changed`. */
export function engineOptions<R>(
    target: OptionTarget<R>,
    changed?: ReadonlySet<string>,
): Partial<RenderGridShellOptions> {
    const engine: Partial<RenderGridShellOptions> = {};
    for (const [key, rule] of RULES) {
        if (!changed || changed.has(key)) Object.assign(engine, rule.engine?.(target));
    }
    return engine;
}
