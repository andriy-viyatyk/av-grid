/**
 * Public entry point.
 *
 * `AVGrid` is the headline export and the only thing most callers need:
 *
 * ```js
 * import { AVGrid } from "av-grid";
 * const grid = AVGrid.create("#host", { rows });
 * ```
 *
 * Everything under it stays exported. The virtualization engine (`RenderGrid` and friends) is
 * its own package, `av-render-grid`, re-exported here unchanged; a host that needs only the
 * engine can depend on that package instead.
 *
 * Everything reachable from this file is public API and is in `docs/api.md`. Everything else is
 * internal and may change without notice.
 */

// --- the grid -------------------------------------------------------------

export { AVGrid } from "./AVGrid";
export type {
    AVGridStateSnapshot,
    ColumnStateSnapshot,
    ViewportSnapshot,
} from "./AVGrid";
export type { AVGridOptions, ResolvedOptions } from "./options";
export type { TreeColumnOptions } from "./types";
export { CALLBACK_OPTION_KEYS, PAINT_PATH_CALLBACK_KEYS } from "./options";
export type { CallbackOptionKey } from "./options";
export { AVGridError } from "./validate";
export {
    injectStyles,
    css as avGridCss,
    AVGRID_STYLE_ID,
} from "./styles/av-grid.css";

// --- models, for hosts that want to reach past the façade -----------------

export { AVGridModel } from "./model/AVGridModel";
export type { AVGridState } from "./model/AVGridModel";
export { AVGridData } from "./model/AVGridData";
export type { AVGridDataChangeEvent } from "./model/AVGridData";
export { AVGridEvents } from "./model/AVGridEvents";
export { ColumnsModel, defaultColumnWidth as defaultGridColumnWidth } from "./model/ColumnsModel";
export { RowsModel } from "./model/RowsModel";
export {
    FiltersModel,
    FILTERS_CONFIG_VERSION,
    filtersStorageKey,
    hasStoredFilters,
    readStoredFilters,
    writeStoredFilters,
    reviveFilters,
    defaultFilterOptions,
} from "./model/FiltersModel";
export { FocusModel } from "./model/FocusModel";
export type {
    GridSelection,
    SelectionType,
    SelectedCount,
    UpdateFocusOptions,
} from "./model/FocusModel";
export { SelectedModel } from "./model/SelectedModel";
export type { SelectAllState } from "./model/SelectedModel";
export { CopyPasteModel } from "./model/CopyPasteModel";
export type { CopyMode } from "./model/CopyPasteModel";
export { EditingModel } from "./model/EditingModel";
export { createCellInput } from "./view/CellInput";
export { createCellSelect } from "./view/CellSelect";
export { createDefaultEditor } from "./view/DefaultEditFormatter";
export { SortColumnModel } from "./model/SortColumnModel";
export { StructureModel } from "./model/StructureModel";
export { SELECT_COLUMN_KEY, createSelectColumn } from "./view/SelectColumn";
export { Popover } from "./view/Popover";
export type { PopoverOptions, PopoverPlacement, PopoverSize } from "./view/Popover";
export { VirtualList } from "./view/VirtualList";
export type {
    VirtualListMove,
    VirtualListItem,
    VirtualListOptions,
    VirtualListValue,
} from "./view/VirtualList";
export { Menu, showMenu, MENU_SEARCH_THRESHOLD, MENU_SUBMENU_DELAY_MS } from "./view/Menu";
export type { MenuOptions } from "./view/Menu";
export {
    gridContextMenuItems,
    gridContextMenuEvent,
    showGridContextMenu,
} from "./view/ContextMenu";
export { showFilterPopover } from "./view/FilterPopover";
export type { ShowFilterPopoverOptions } from "./view/FilterPopover";
export {
    OptionsFilterContent,
    OPTIONS_FILTER_MIN_WIDTH,
} from "./view/OptionsFilterContent";
export type { OptionsFilterContentOptions } from "./view/OptionsFilterContent";
export { CustomFilterContent } from "./view/CustomFilterContent";
export type { CustomFilterContentOptions } from "./view/CustomFilterContent";
export { TextFilterContent, TEXT_FILTER_MIN_WIDTH } from "./view/TextFilterContent";
export type { TextFilterContentOptions } from "./view/TextFilterContent";
export {
    TEXT_FILTER_OPS,
    DEFAULT_TEXT_FILTER_OPS,
    textFilterOpLabel,
} from "./textFilterOps";
export type { TextFilterOpInfo } from "./textFilterOps";
export { FilterBar, optionsFilterValues, describeFilter } from "./view/FilterBar";
export type { FilterBarOptions, FilterChipText } from "./view/FilterBar";
export { createButton, createIconButton } from "./view/Button";

// --- helpers --------------------------------------------------------------

export {
    defaultCompare,
    formatDisplayValue,
    columnDisplayValue,
    columnDisplayText,
    defaultValidate,
    gridBoolean,
    falseString,
} from "./cellValue";
export { filterRows, rowsToCsvText, searchWords } from "./gridUtils";
export { highlightText } from "./highlight";
export { detectColumnWidth, detectColumnWidths } from "./column-width";
export type { ColumnWidthOptions } from "./column-width";
export {
    inferColumns,
    inferGetRowKey,
    inferRowKeyProperty,
    validateFilters,
} from "./validate";

// --- the engine: re-exported from `av-render-grid` ------------------------
//
// The engine is its own package (packages/render-grid), versioned in lockstep with this one.
// This list is deliberately explicit — it is av-grid's public surface, and a name the engine
// adds later is not exported here until it is chosen to be. `getLength`, `getStarts` and
// `minColumnWidth` are engine-only.

export { RenderGrid } from "av-render-grid";
export type { RenderGridShellOptions, RenderGridStats } from "av-render-grid";

export { RenderGridModel, defaultRowHeight, defaultColumnWidth } from "av-render-grid";
export type { RenderGridOptions, RenderGridElements, RenderGridState } from "av-render-grid";

export { CellPool } from "av-render-grid";
export type { CellPoolStats } from "av-render-grid";

export {
    calcRenderInfo,
    calcScrollOffset,
    calcScrollOffsetX,
    calcScrollOffsetY,
    renderInfoInitialState,
    whiteSpace,
    prepareRerender,
    applyCellStyle,
} from "av-render-grid";

// --- measured row heights (opt-in companion over the engine) ---------------

export {
    MeasuredRowGrid,
    MeasuredRowHeights,
    MEASURED_ROW_DEBOUNCE_MS,
    DEFAULT_MIN_ROW_HEIGHT,
} from "av-render-grid";
export type {
    MeasuredRowGridOptions,
    MeasuredRowCellFunc,
    MeasuredRowCellParams,
    MeasuredRowHeightOptions,
    MeasuredRowGeometry,
} from "av-render-grid";

// --- primitives -----------------------------------------------------------

export { Observable, Model, AsyncRef } from "av-render-grid";
export type { Unsubscribe, Listener, StateUpdate } from "av-render-grid";
export { Subscription } from "./core/events";
export type { SubscriptionCallback, SubscriptionHandle } from "./core/events";
export { recordsToCsv, csvToRecords } from "./core/csv";
export type { CsvStringifyOptions } from "./core/csv";

// The engine's types (its render/types.ts), all of them.
export type {
    RenderedCell,
    RenderInfoObject,
    RenderCellKey,
    RenderInfoCellObject,
    RenderRange,
    RenderCell,
    RenderPoint,
    RenderSize,
    RenderSizeOptional,
    Percent,
    ElementLength,
    LengthFunc,
    RenderCellMap,
    RowAlign,
    RenderRect,
    RenderLength,
    AdjustRenderRangeFunc,
    CellStyle,
    RerenderInfoPrepared,
    RerenderInfo,
    RenderedRange,
    RenderInnerSize,
    RenderInput,
    RenderInputPrepared,
    RecycleFunc,
    CellReuseKey,
    SetReuseKeyFunc,
    RenderCellParams,
    RenderCellFunc,
    RenderData,
    CalcRenderInfoInput,
} from "av-render-grid";

export * from "./types";

/** Bumped on release; `AVGrid.version` and the docs both quote it. */
export const version = "2.15.1";
