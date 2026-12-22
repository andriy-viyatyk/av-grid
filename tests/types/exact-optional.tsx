/** Compiled against emitted declarations with exactOptionalPropertyTypes enabled. */
import {
    AVGrid,
    columnDisplayText,
    MeasuredRowGrid,
    type AVGridOptions,
    type CellAt,
    type ChangeSource,
    type Column,
    type ColumnState,
    type DataChangeEvent,
    type DataChangeReason,
} from "av-grid";
import type { MeasuredRowGridOptions } from "av-render-grid";
import { AVGridReact, type AVGridInstance, type AVGridReactProps } from "av-grid/react";

type AllUndefined<T> = {
    [K in keyof T as {} extends Pick<T, K> ? K : never]-?: undefined;
};

type Row = { id: string };

// Kept explicit so adding an optional AVGridOptions field breaks this fixture until covered.
const options: AllUndefined<AVGridOptions<Row>> = {
    columns: undefined, getRowKey: undefined, selectColumn: undefined, selected: undefined,
    focus: undefined, tabWraps: undefined, onSelectionChange: undefined, editable: undefined, onEdit: undefined,
    onInvalidEdit: undefined, onDataChange: undefined, canAddRows: undefined, canDeleteRows: undefined,
    canAddColumns: undefined, canDeleteColumns: undefined, newRow: undefined, newColumn: undefined,
    addRowLabel: undefined, rowNoun: undefined, onAddRows: undefined, onDeleteRows: undefined,
    onAddColumns: undefined, onDeleteColumns: undefined, disableClipboard: undefined,
    rowHeight: undefined, headerHeight: undefined, fitToWidth: undefined, cellBorders: undefined,
    growToHeight: undefined, growToWidth: undefined, overscanRow: undefined, overscanColumn: undefined,
    whiteSpaceY: undefined, className: undefined, name: undefined, injectStyles: undefined,
    extraElement: undefined, footerRows: undefined, footerRowClass: undefined,
    columnGroupRender: undefined, columnGroupClass: undefined, sort: undefined, multiSort: undefined,
    searchString: undefined, highlightSearch: undefined, highlightString: undefined, filters: undefined,
    persistFilters: undefined, onGetOptions: undefined, filterLabel: undefined, externalFilter: undefined,
    externalSort: undefined, disableSorting: undefined, disableFiltering: undefined,
    disableColumnReorder: undefined, treeColumn: undefined, onTreeToggle: undefined, filterBar: undefined,
    onSortChange: undefined, onFiltersChange: undefined, onColumnResize: undefined,
    onColumnResizeEnd: undefined, onColumnsReorder: undefined, onColumnsChange: undefined, initialScroll: undefined,
    onScrollChange: undefined, onVisibleRowsChange: undefined, onFocusChange: undefined,
    onCellClick: undefined, onCellDoubleClick: undefined, onCellContextMenu: undefined,
    getContextMenuItems: undefined, onGridContextMenu: undefined, disableContextMenu: undefined, menuIcons: undefined,
    onCellClass: undefined, rowClass: undefined,
};

export function core(host: HTMLElement): void {
    AVGrid.create<Row>(host, { rows: [], ...options }).setOptions(options);
}

const reactProps: AVGridReactProps<Row> = { rows: [], ...options, style: undefined };
export const exactOptionalElement = <AVGridReact<Row> {...reactProps} className={undefined} />;

/** The members a host saves and restores a grid by, with the types it writes them with. */
export function host(grid: AVGrid<Row>, element: HTMLElement, instance: AVGridInstance<Row>): void {
    const state: ColumnState[] = grid.getColumnState();
    grid.applyColumnState(state);
    instance.applyColumnState([{ key: "id", width: "50%" }, { key: "id", hidden: true }]);
    const written: boolean = grid.setCellValueByKey("1", "id", "2");
    const focused: boolean = grid.focusCellByKey("1", "id", written);
    const cell: CellAt<Row> | undefined = grid.getCellAt(element);
    const text: string = cell ? columnDisplayText(cell.column, cell.row) : String(focused);
    const cut: boolean | undefined = cell?.truncated;
    grid.element.addEventListener("pointermove", (e) => grid.getCellAt(e.target)?.text);
    // @ts-expect-error a column key is a string
    grid.setCellValueByKey("1", 1, text);
    // @ts-expect-error a state names its column
    grid.applyColumnState([{ width: cut ? 1 : 2 }]);
}

export const hostOptions: AVGridOptions<Row> = {
    rows: [],
    onDataChange: (e: DataChangeEvent<Row>) => {
        const reason: DataChangeReason = e.reason;
        const source: ChangeSource = e.source;
        const rows: Row[] = [...e.addedRows, ...e.deletedRows, ...e.edits.map((edit) => edit.row)];
        const columns: Column<Row>[] = [...e.addedColumns, ...e.deletedColumns];
        return void [reason, source, rows, columns];
    },
    onColumnsChange: (columns, source) => void (source === "user" && columns.length),
    onColumnResizeEnd: (columnKey: string, width: number) => void [columnKey, width],
    menuIcons: { "avg-copy": "<svg/>", "avg-paste": document.createElement("i"), "avg-copy-as": undefined },
};

// A callback written before there was a source is still one.
export const oldCallback: AVGridOptions<Row> = { rows: [], onColumnsChange: (columns) => void columns.length };

export function list(element: HTMLElement, options: MeasuredRowGridOptions): void {
    new MeasuredRowGrid(element, { ...options, followTail: true }).setOptions({ followTail: false });
}

export const hostElement = <AVGridReact<Row> {...hostOptions} onDataChange={(e) => void e.edits[0]?.row.id} />;
