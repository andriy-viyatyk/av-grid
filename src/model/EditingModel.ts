/**
 * In-cell editing.
 *
 * Ported from `AVGrid/model/EditingModel.ts`. The behaviour is the reference's — where an edit
 * starts, what commits it, what a boolean column does instead of opening a text box — and three
 * things around it are not:
 *
 * | Reference | Here |
 * |---|---|
 * | `useModel()` — a `useEffect` closing the editor when `props.focus` moved | `onFocusMoved`, called from the one place focus changes |
 * | `beep()` from `core/utils/audio` on a rejected edit | the injectable `onInvalidEdit` callback, default no-op |
 * | `props.editRow(columnKey, rowKey, value)` — the host owns the write | the grid writes `row[column.key]`, then `onEdit` reports it |
 *
 * That last row is the one an agent notices. `editable: true` on its own produces a grid whose
 * cells actually change when you type in them; a host that wants to own the write returns
 * `false` from `onEdit`. The reference could not do this because its rows lived in React state
 * above the grid.
 *
 * ### The editor element and the cell pool
 *
 * The open editor is **one element, owned by this model** — not by the cell it sits in. Cells
 * are pooled: the element showing row 40 column 2 this frame may show row 60 column 5 on the
 * next, so an editor built into a cell would be recycled out from under the caret. So the model
 * builds the editor, `DataCell` parents it into whichever element currently occupies that
 * coordinate, and because the render path prefers `p.previous` over a pooled element, a repaint
 * of the editing cell re-parents nothing and the caret, selection and IME state all survive.
 *
 * Listeners *are* bound directly to the editor's input, which does not violate the
 * root-delegation invariant: that invariant is about pooled elements, and this element is
 * created per edit and discarded with it.
 *
 * ### Custom editors, and where commit-on-blur lives
 *
 * A `Column.editor` is built through the same `editorElement()` path as the two built-in ones and
 * given the same `EditorContext`, so there is one commit path rather than two. `adopt()` then adds
 * the three things a host would otherwise have to know about — see its comment.
 *
 * **Commit-on-blur is `CellInput`'s, not this model's**, and that is deliberate rather than
 * incidental. If the model committed on blur, no editor could open a panel: a date picker taking
 * the focus would close the edit that owns it. So the policy belongs to whichever editor can say
 * what leaving it means. What the model does guarantee is that focus leaving the *cell* commits —
 * `onFocusMoved` — which is a different event and one no editor can get wrong.
 *
 * ### One session per edit, and it knows its cell by key
 *
 * The rows and the columns can change under an open editor: a live update, the React `rows` prop,
 * a sort. So an edit is an `EditSession` that holds its row as a tracked `RowRef` and its column by
 * key; where they are displayed is looked up, never remembered. The editor follows its row, and a
 * commit writes into the row the edit began in. When that row or column is gone there is nothing to
 * write into, and what was typed is reported through `onInvalidEdit` with a `reason`.
 *
 * The session is also what an `EditorContext` is bound to. An editor that answers late — after a
 * server lookup, say — talks to a session that is over, and changes nothing.
 *
 * ### No key falls between the edit and its editor
 *
 * An edit opens at once, its editor with the next paint, and none at all while the cell is scrolled out
 * of view. A key pressed in between belongs to the edit: taken for one of the grid's own, a letter
 * would end the edit and begin another one with itself. So whoever needs the editor has it drawn
 * (`showEditor`): a key that opens an edit, for the keys behind it, and `takeKey` for an edit that was
 * opened in another way. That is also what brings the cell into view.
 */

import { gridBoolean } from "../cellValue";
import { isCommandKey, isImeKey, isTabKey } from "../core/keys";
import { activeElementOf } from "../core/utils";
import type {
    CellEdit,
    CellEditor,
    Column,
    EditOrigin,
    EditorContext,
    MountedCellEditor,
} from "../types";
import type { AVGridModel } from "./AVGridModel";
import type { RowRef } from "./RowsModel";
import type { ColumnRef } from "./WriteModel";

/** Left untyped on purpose: `CellEdit<any>` widens `columnKey` to `keyof any`, which no
 *  `CellEdit<R>` accepts. The empty strings are what "no edit" means everywhere here. */
const NO_EDIT = {
    rowKey: "",
    columnKey: "",
    value: undefined,
    openedBy: "key" as EditOrigin,
    changed: false,
};

/** Keys that open an editor on the focused cell rather than doing something else. */
const OPEN_KEYS = new Set(["Enter", "NumpadEnter", "F2"]);

/** The `code` of a key that types something. For an input method this is all there is to go by. */
const TYPING_CODE =
    /^(Key|Digit|Numpad\d|Intl|Minus|Equal|Bracket|Semicolon|Quote|Back(quote|slash)|Comma|Period|Slash)/;

/** One open edit, from `openEdit` to `closeEdit`. The value typed so far is `state.cellEdit`. */
interface EditSession<R> {
    readonly row: RowRef<R>;
    readonly column: ColumnRef;
    /** The column as it was when the edit began, for the report when it is removed. */
    readonly openedOn: Column<R>;
    /** Built by the first paint of the cell. */
    editor?: MountedCellEditor;
    /** Has the editor been in a cell? The first mount focuses it, a later one gives it back. */
    mounted: boolean;
    /** It has been given the focus, so keys go to it by themselves from here on. */
    focused: boolean;
    /** The cell the editor goes into once that is in the document. See `mountEditor`. */
    waitingFor?: HTMLElement;
    /** Set from the moment a paint takes the editor out of its cell until the paint is over. */
    moving: boolean;
    /** Stop following the row, and let the row order go. */
    readonly release: () => void;
}

export class EditingModel<R> {
    readonly model: AVGridModel<R>;

    /**
     * The factory used when a column supplies no `editor`. Assigned from outside so the model
     * layer does not import the view layer — the same shape the render hooks use.
     */
    createEditor?: (ctx: EditorContext<R>) => MountedCellEditor;

    /** Scroll a cell into view and paint it before returning. By grid row. Assigned like the above. */
    revealCell?: (gridRow: number, colIndex: number) => void;

    private session?: EditSession<R>;

    /**
     * What was being typed when a scroll closed the editor, and the value that has left in the cell.
     * The next letter goes on from there: see `continuedText`.
     */
    private interrupted?: { rowKey: string; columnKey: string; text: string; value: unknown };

    constructor(model: AVGridModel<R>) {
        this.model = model;
        this.model.events.content.onKeyDown.subscribe(this.onContentKeyDown);
        this.model.events.cell.onDoubleClick.subscribe(this.onCellDoubleClick);
        this.model.events.cell.onMouseDown.subscribe(this.onCellMouseDown);
    }

    // -----------------------------------------------------------------------
    // Reading
    // -----------------------------------------------------------------------

    get isEditing(): boolean {
        return this.session !== undefined;
    }

    /** The open edit, or `undefined`. The value is what the editor holds, not what the row does. */
    get edit(): CellEdit<R> | undefined {
        return this.isEditing ? this.model.state.get().cellEdit : undefined;
    }

    /**
     * Is *this* cell the one being edited? Called once per cell per paint, so a grid with nothing
     * open answers on one comparison, and only the cells of the edited row look at a column.
     */
    isEditingCell = (dataRow: number, colIndex: number): boolean =>
        this.session !== undefined &&
        dataRow === this.session.row.index &&
        String(this.model.data.columns[colIndex]?.key) === this.session.column.key;

    /** Can this column be edited at all? Status columns are chrome, not data. */
    canEdit(column: Column<R> | undefined): column is Column<R> {
        return this.model.models.write.canEdit(column);
    }

    /**
     * Does this column toggle instead of opening an editor?
     *
     * A boolean has two states and the checkbox already shows which, so there is nothing a text
     * box could add — **unless the column supplied its own editor**, in which case it has
     * something the grid does not know about (a tri-state, a reason picker) and the column wins.
     * Read from all four places an edit can open — press, double-click, Enter/F2, Space — which
     * have to agree or the cell becomes editable one way and not another. `DataCell` makes the
     * matching decision on its side: a boolean column with an editor draws a tick and no
     * checkbox, because a press on the box toggles and would make the editor unreachable.
     */
    togglesInsteadOfEditing(column: Column<R> | undefined): boolean {
        return column?.dataType === "boolean" && !column.editor;
    }

    // -----------------------------------------------------------------------
    // Opening and closing
    // -----------------------------------------------------------------------

    /**
     * Open an editor on a cell.
     *
     * `initial` is the character that started a type-to-edit; passing it replaces the cell's
     * value and puts the caret after it, which is what typing over a selected cell does in
     * every spreadsheet. An empty one opens an empty editor that has not changed anything yet:
     * the text is on its way from an input method, and may not come.
     *
     * `openedBy` decides where the caret starts — see `EditOrigin`. It defaults from `initial`,
     * so only the pointer callers have to say anything, and `pointerX` is theirs to supply.
     *
     * A cell that is not on screen is scrolled into view, once the task that asked is over.
     */
    openEdit = (
        dataRow: number,
        colIndex: number,
        initial?: string,
        openedBy: EditOrigin = initial !== undefined ? "typing" : "key",
        pointerX?: number,
    ): void => {
        this.interrupted = undefined;
        const { rows, write } = this.model.models;
        const { rows: refs, columns } = write.block([dataRow, dataRow], [colIndex, colIndex]);
        const column = this.model.data.columns[colIndex];
        if (!refs.length || !this.canEdit(column)) return;
        if (this.togglesInsteadOfEditing(column)) return;

        // Followed from here on: closing the edit before this one runs host code, and the row
        // asked for may be somewhere else afterwards.
        const row = refs[0];
        const untrack = rows.track(refs);
        let ready = false;
        try {
            if (this.isEditing) this.closeEdit(true, false);
            // Not when the cell is gone or hidden by now, and not when the host has opened
            // another edit in there: that one stands.
            ready =
                !this.isEditing &&
                !this.model.disposed &&
                row.index >= 0 &&
                this.canEdit(write.resolveColumn(columns[0]).column);
        } finally {
            if (!ready) untrack();
        }
        if (!ready) return;

        const value = initial !== undefined ? initial : (row.row as any)[column.key];

        this.model.state.update((s) => {
            s.cellEdit = {
                rowKey: row.key,
                columnKey: column.key,
                value,
                openedBy,
                pointerX,
                changed: Boolean(initial),
            };
        });

        // Editing a sorted or filtered column would otherwise move the row out from under the
        // caret on the first keystroke.
        const releaseOrder = rows.holdOrder();
        const session: EditSession<R> = {
            row,
            column: columns[0],
            openedOn: column,
            mounted: false,
            focused: false,
            moving: false,
            release: () => {
                untrack();
                releaseOrder();
            },
        };
        this.session = session;

        this.model.update({
            cells: [
                {
                    row: this.model.dataRowToGridRow(row.index),
                    col: write.resolveColumn(columns[0]).index,
                },
            ],
        });
        // Behind the recompute that was just asked for: it has built the editor if the cell is drawn.
        queueMicrotask(() => {
            if (this.session === session && !session.editor) this.showEditor(session);
        });
    };

    /**
     * Close the editor, writing the value first when `commit` is true.
     *
     * `focusGrid` is false when the close was caused by focus going somewhere else already —
     * stealing it back would fight the click that caused it. An editor that is closed while it still
     * *has* the focus passes true, or the focus would fall to the page and the grid would go deaf.
     *
     * The session ends on the first line, before any host code runs: a custom editor's `destroy`,
     * then `validate`, `onInvalidEdit` and `onEdit`. Whatever those throw or call back into, the
     * edit is over — one left half closed could never be committed or cancelled again. A `destroy`
     * that throws does not cost the user the typed value either; it is written all the same.
     */
    closeEdit = (commit: boolean, focusGrid = true): void => {
        const session = this.session;
        if (!session) return;
        this.session = undefined;
        const edit = this.model.state.get().cellEdit as CellEdit<R>;

        try {
            try {
                this.detachEditor(session);
            } finally {
                this.model.state.update((s) => {
                    s.cellEdit = { ...NO_EDIT };
                });
                if (commit && edit.changed) this.writeEdit(session, edit.value);
            }
        } finally {
            // The row even when nothing was committed: the editor is leaving the cell.
            this.model.models.write.markRows([session.row]);
            try {
                session.release();
            } finally {
                if (focusGrid && !this.isEditing) this.model.focusGrid();
            }
        }
    };

    /** Write what was typed into the cell the edit began in, or say why that is impossible. */
    private writeEdit(session: EditSession<R>, value: any): void {
        const { write } = this.model.models;
        const { column, index } = write.resolveColumn(session.column);
        if (session.row.gone || !column) {
            write.reportInvalid({
                value,
                row: session.row.row,
                column: column ?? session.openedOn,
                rowIndex: session.row.index,
                colIndex: index,
                reason: session.row.gone ? "rowRemoved" : "columnRemoved",
            });
            return;
        }
        // The user typed it, whoever closes the editor.
        this.model.models.changes.action(
            "edit",
            () => write.writeCells({ rows: [session.row], columns: [session.column] }, () => value),
            "user",
        );
    }

    /**
     * The rows or the columns changed. Called once the change is complete.
     *
     * An editor whose cell is still displayed stays open: it follows its row and column. One whose
     * cell is not displayed any more closes. Hidden by a search, a filter or `hidden`, the value is
     * committed, exactly as when the cell is scrolled out of view. Removed, it is reported. And a
     * column that has become read-only does not take the value, as with `editable: false`.
     */
    settle = (): void => {
        const session = this.session;
        if (!session) return;

        const { row } = session;
        const { column, index } = this.model.models.write.resolveColumn(session.column);
        if (row.index < 0 || index < 0) {
            this.closeEdit(true, this.editorHasFocus(session));
        } else if (!this.canEdit(column)) {
            this.closeEdit(false, this.editorHasFocus(session));
        } else if (this.edit?.rowKey !== row.key) {
            this.model.state.update((s) => {
                if (s.cellEdit) s.cellEdit = { ...s.cellEdit, rowKey: row.key };
            });
        }
    };

    private editorHasFocus(session: EditSession<R>): boolean {
        const element = session.editor?.element;
        return Boolean(element?.contains(activeElementOf(element)));
    }

    /** Commit and close. The public `grid.commitEdit()`. */
    commitEdit = (): void => this.closeEdit(true);
    /** Discard and close. The public `grid.cancelEdit()`. */
    cancelEdit = (): void => this.closeEdit(false);

    /**
     * The cell focus moved. An open editor belongs to the cell it was opened on, so it commits.
     *
     * This is the reference's `useModel()` effect, called explicitly from `FocusModel` instead
     * of running on every React render. Only for a focus somebody moved: when the rows moved under
     * it, `settle` decides.
     */
    onFocusMoved = (): void => {
        this.interrupted = undefined;
        if (!this.session) return;
        const focus = this.model.models.focus.focus;
        if (
            focus &&
            String(focus.columnKey) === this.session.column.key &&
            focus.rowKey === this.session.row.key
        ) {
            return;
        }
        this.closeEdit(true, false);
    };

    // -----------------------------------------------------------------------
    // Writing values
    // -----------------------------------------------------------------------

    /** Validate, report and write one displayed cell. Returns whether anything was written. */
    editCellAt = (dataRow: number, colIndex: number, rawValue: any): boolean => {
        const { write } = this.model.models;
        const cell = write.block([dataRow, dataRow], [colIndex, colIndex]);
        return write.writeCells(cell, () => rawValue);
    };

    /**
     * The same for a cell named by its keys, displayed or not. `false` when no row has that key.
     */
    editCellByKey = (rowKey: string, columnKey: string, rawValue: any): boolean => {
        const { rows, write } = this.model.models;
        const row = rows.refByKey(rowKey);
        if (!row) return false;
        const column = { key: columnKey, index: -1 };
        return write.writeCells({ rows: [row], columns: [column] }, () => rawValue);
    };

    /** Clear every editable cell in the selection — the Delete key, and a cut once it has copied. */
    deleteRange = (reason?: "clear" | "cut"): void => {
        const { write } = this.model.models;
        const cells = write.selectedCells();
        if (cells) write.clearCells(cells, reason);
    };

    /**
     * Flip one boolean cell — the checkbox a hovered, editable boolean cell shows.
     *
     * Deliberately *not* `toggleBooleans`: the pointer is on one cell and means that one, even
     * when a range happens to be selected around it. The keyboard is where "flip all of these"
     * lives, because that is where a selection is the thing being acted on.
     */
    toggleBooleanCell = (dataRow: number, colIndex: number): void => {
        const column = this.model.data.columns[colIndex];
        const row = this.model.data.rows[dataRow];
        if (row === undefined || !this.canEdit(column)) return;
        if (column.dataType !== "boolean") return;

        this.editCellAt(dataRow, colIndex, !gridBoolean((row as any)[column.key]));
        // The click landed on a span inside the cell, and the grid's keys arrive on the root.
        this.model.focusGrid();
    };

    /**
     * Flip the booleans in the selection.
     *
     * Enter sets them all to the opposite of the *focused* cell, so a mixed selection becomes
     * uniform; Space flips each cell on its own. Both are the reference's, and the difference
     * is worth keeping: one is "make them all like this one", the other is "invert".
     */
    toggleBooleans = (fromFocusValue: boolean): void => {
        const { focus, write } = this.model.models;
        const selection = focus.getGridSelection();
        const cells = write.selectedCells();
        if (!selection || !cells) return;
        if (!selection.columns.every((c) => c.dataType === "boolean")) return;

        const focusColumn = this.model.data.columns[selection.focusCol];
        const focusRow = this.model.data.rows[selection.focusRow];
        if (!focusColumn || focusRow === undefined) return;

        const target = !gridBoolean((focusRow as any)[focusColumn.key]);

        write.writeCells(
            cells,
            (row, column) =>
                fromFocusValue ? target : !gridBoolean((row as any)[column.key]),
            "edit",
            "columns",
        );
    };

    // -----------------------------------------------------------------------
    // The editor element
    // -----------------------------------------------------------------------

    /**
     * The editor element for the open edit, built on first ask.
     *
     * Built lazily rather than in `openEdit` because it is the *paint* that knows the editor is
     * about to be in the document, and an input that is focused before it is attached is not
     * focused at all.
     */
    editorElement(): HTMLElement | undefined {
        const session = this.session;
        if (!session) return undefined;
        if (session.editor) return session.editor.element;

        const { column, index } = this.model.models.write.resolveColumn(session.column);
        const edit = this.edit;
        if (!column || !edit) return undefined;

        const context: EditorContext<R> = {
            value: edit.value,
            row: session.row.row,
            column,
            rowIndex: session.row.index,
            colIndex: index,
            rowKey: edit.rowKey,
            openedBy: edit.openedBy ?? "key",
            pointerX: edit.pointerX,
            // Bound to this edit, not to the grid: an editor may keep them and call them after
            // the edit is over, when another cell is being edited.
            setValue: (value) => {
                if (this.session === session) this.setEditValue(value);
            },
            commit: () => {
                if (this.session === session) this.commitEdit();
            },
            cancel: () => {
                if (this.session === session) this.cancelEdit();
            },
            commitAndPass: (e) => {
                // With no edit open at all the key still goes to the grid: `CellSelect` cancels
                // first and then passes its Tab on. With another one open the key means nothing.
                if (this.session === session || !this.isEditing) this.commitAndPass(e);
                else e.preventDefault();
            },
        };

        // A column's own editor wins, exactly as `render` does for the display value, and is
        // handed the same context the built-in ones get — so it commits through the same path
        // rather than a parallel one that would have to be kept in step.
        let editor: CellEditor;
        if (column.editor) {
            const custom = column.editor(context);
            editor = custom instanceof HTMLElement ? { element: custom } : custom;
        } else if (this.createEditor) {
            editor = this.createEditor(context);
        } else {
            return undefined;
        }

        if (this.session !== session) {
            // The factory ended the edit it was called for.
            editor.destroy?.();
            return undefined;
        }

        this.adopt(editor);
        session.editor = {
            ...editor,
            focus: editor.focus ?? (() => editor.element.focus()),
        };
        return session.editor.element;
    }

    /**
     * Make a host's editor element behave like a built-in one, without taking anything over.
     *
     * Three things it would otherwise have to know, none of which an agent writing a date input
     * would guess:
     *
     * - **`avg-cell-editor`** positions it absolutely inside the cell and gives it the cell's
     *   font and colours. Without it the element lays out in flow, which looks nearly right on the
     *   first row and wrong everywhere else — the same trap as a cell renderer that forgets
     *   `position: absolute`. Added to whatever classes the host set, never replacing them.
     * - **`data-type="cell-editor"`** is how `GridInteractions` recognises keys and clipboard
     *   events as belonging to a control rather than to the grid's cell range.
     * - **Escape and Tab.** The grid binds them here so an editor that does nothing still cancels
     *   and still lets the user move on; an editor that handles either itself calls
     *   `preventDefault()` and this listener stands aside. `CellInput` already does exactly that,
     *   which is why running this over the built-in editors as well is safe: on those, all three
     *   steps are no-ops, and having one path rather than two is what keeps them that way.
     */
    private adopt(editor: CellEditor): void {
        const el = editor.element;
        el.classList.add("avg-cell-editor");
        if (!el.hasAttribute("data-type")) {
            el.setAttribute("data-type", "cell-editor");
        }
        el.addEventListener("keydown", this.onEditorKeyDown);
    }

    private onEditorKeyDown = (e: KeyboardEvent): void => {
        // Two ways an editor says "I handled this key". `preventDefault()` is the one to write
        // about, and the edit no longer being open is the one that is actually load-bearing: a
        // key dispatched without `cancelable` — a synthetic one, and every one in the test suite —
        // leaves `defaultPrevented` false however hard the handler before this called it, and
        // `CellInput`'s Tab would then commit and move twice.
        if (!this.isEditing || e.defaultPrevented || isImeKey(e)) return;
        if (e.key === "Escape") {
            e.preventDefault();
            this.cancelEdit();
        } else if (isTabKey(e)) {
            this.commitAndPass(e);
        }
    };

    /**
     * Put the editor into the cell that shows its row and column. Called by the paint.
     *
     * A cell that is new on screen is drawn before it is in the document, where nothing can have the
     * focus. The editor waits in the grid root then, and `cellAttached` puts it in.
     */
    mountEditor(cell: HTMLElement): void {
        const session = this.session;
        const element = session?.editor?.element;
        if (!session || !element) return;

        session.waitingFor = cell.isConnected ? undefined : cell;
        if (session.waitingFor) {
            if (element.isConnected) this.parkEditor();
            return;
        }
        this.editorMoving();
        moveInto(cell, element);
        this.editorMounted();
    }

    /** The engine has put a cell into the document. Asked for each one, so nearly always no. */
    cellAttached = (el: HTMLElement): void => {
        const cell = this.session?.waitingFor;
        if (cell && el.contains(cell)) this.mountEditor(cell);
    };

    /** Have the editor in its cell, in view and with the focus, before this returns. */
    private showEditor(session: EditSession<R>): void {
        const { index } = this.model.models.write.resolveColumn(session.column);
        if (session.focused || session.row.index < 0 || index < 0) return;
        this.revealCell?.(this.model.dataRowToGridRow(session.row.index), index);
        this.focusEditor(session);
    }

    /**
     * The editor is now in the document. Focus it — unless it was only moved to another cell, in
     * which case `editorMoving` gives the focus back.
     *
     * A microtask rather than a direct call: this is the middle of a paint, and a focus runs the
     * handlers of the page.
     */
    private editorMounted(): void {
        const session = this.session;
        if (!session || session.mounted) return;
        session.mounted = true;
        queueMicrotask(() => this.focusEditor(session));
    }

    /** Give the editor the focus it starts with, once. */
    private focusEditor(session: EditSession<R>): void {
        const { editor } = session;
        if (this.session !== session || session.focused || !session.mounted) return;
        if (!editor?.element.isConnected) return;
        session.focused = true;
        editor.focus();
    }

    /**
     * A paint is about to take the editor out of the cell it sits in.
     *
     * Two reasons for that. The row moved to another position, and the same paint puts the editor
     * into the cell that shows it now — then the user must not notice: the focus and the text
     * selection come back, and the blur in between reaches neither the grid nor the editor, for
     * which it would mean "the user left, commit". Or the row was scrolled far out of view, no
     * cell takes the editor, and the edit commits rather than stay open where nobody can see it.
     *
     * Which of the two it was is known when the paint is done, so the rest is deferred.
     */
    private editorMoving(): void {
        const session = this.session;
        const element = session?.editor?.element;
        if (!session || !element || !session.mounted || session.moving) return;
        session.moving = true;

        const focused = this.editorHasFocus(session);
        const giveFocusBack = keepFocus(element);
        queueMicrotask(() => {
            session.moving = false;
            const open = this.session === session;
            const inCell = element.parentElement !== null && element.parentElement !== this.gridRoot;
            const kept = open && (inCell || session.waitingFor !== undefined);
            giveFocusBack(kept);
            if (open && !kept) this.closeEdit(true, focused);
        });
    }

    /**
     * Does this cell element currently hold the open editor, or is it the one the editor waits for?
     * That one may be painted as another row before it was ever on screen, when the rows change twice
     * in a frame. A tree cell has the editor in its content host, one level down (`DataCell`).
     */
    ownsCell(el: HTMLElement): boolean {
        const { editor, waitingFor } = this.session ?? {};
        if (editor === undefined) return false;
        const holder = waitingFor ?? editor.element.parentElement;
        return holder === el || (holder !== null && holder.parentElement === el);
    }

    /**
     * A cell that holds the editor is being painted as something else. See `editorMoving`.
     *
     * The cell the editor goes to may be painted after this one, and until then the editor waits
     * in the grid root: taken out of the document, it would lose the composition of an input method.
     */
    releaseCell(): void {
        if (this.session) this.session.waitingFor = undefined;
        this.parkEditor();
    }

    private parkEditor(): void {
        this.editorMoving();
        const element = this.session?.editor?.element;
        const root = this.gridRoot;
        if (element && root && element.parentElement !== root) moveInto(root, element);
    }

    private get gridRoot(): HTMLElement | null | undefined {
        return this.model.renderModel?.gridRef.current;
    }

    /**
     * The viewport scrolled. Called from `GridInteractions`, and it returns immediately for a
     * grid with nothing open, which is nearly every scroll of nearly every grid.
     *
     * `releaseCell` above catches the editing cell being *repainted* as a different one, and
     * that is not the only way it can go: scroll far enough in one jump and the pool **evicts**
     * the element instead — removes it from the DOM and hands a different one to the new
     * coordinate — so nothing repaints it and nothing calls `releaseCell`. The edit then stays
     * open around a detached element, which for a text box means a value that can no longer be
     * typed into and for the dropdown means a popover on `document.body` with nothing left to
     * anchor to.
     *
     * The test is the render window rather than the element's `isConnected`, and deliberately:
     * the window is recomputed *inside* `onScroll`, before the paint that evicts anything, so
     * asking it is both synchronous and already correct. Waiting a frame to look at the DOM
     * instead makes the answer depend on whether the paint's frame was queued before this
     * check's — which it is, some of the time.
     */
    onViewportScrolled = (): void => {
        const session = this.session;
        if (this.interrupted) this.forgetSeenText();
        // An editor that has not been on screen cannot leave it: it is about to be scrolled to.
        if (!session?.mounted || session.row.index < 0) return;
        const { index } = this.model.models.write.resolveColumn(session.column);
        if (index < 0 || this.isDrawn(session.row.index, index)) return;

        const text = this.typedText(session);
        this.closeEdit(true, this.editorHasFocus(session));
        if (text === undefined || this.isEditing) return;
        const { row, column } = session;
        const value = (row.row as any)[column.key];
        this.interrupted = { rowKey: row.key, columnKey: column.key, text, value };
    };

    /** Has this cell an element? The overscan has, too, and a pinned column at every scroll. */
    private isDrawn(dataRow: number, colIndex: number): boolean {
        const cells = this.model.renderModel?.renderInfo.current.map;
        return cells?.[`${this.model.dataRowToGridRow(dataRow)}_${colIndex}`] !== undefined;
    }

    /** What the user has made of the value in one of the grid's own editors. */
    private typedText({ editor, openedOn, row }: EditSession<R>): string | undefined {
        if (!editor || openedOn.editor) return undefined;
        const { element } = editor;
        const input = element instanceof HTMLInputElement ? element : element.querySelector("input");
        const before = (row.row as any)[openedOn.key];
        return input?.value === String(before ?? "") ? undefined : input?.value;
    }

    /**
     * What a letter typed on this cell is added to. Nothing, usually: it replaces the value. But a
     * scroll that is still running takes a cell away from under the typing, and the letters before and
     * after that are one word. Not when the cell got another value since, a `Delete` for example, and not
     * once it has been in view again, where it can be seen not to be edited.
     */
    private continuedText(dataRow: number, colIndex: number): string {
        const before = this.interrupted;
        if (!before || this.isDrawn(dataRow, colIndex)) return "";
        const cell = this.model.cellContext(dataRow, colIndex);
        if (cell?.rowKey !== before.rowKey || String(cell.column.key) !== before.columnKey) return "";
        // A host that writes itself may have done so only now.
        const same = Object.is(cell.value, before.value) || String(cell.value) === before.text;
        return same ? before.text : "";
    }

    /** The cell of `interrupted` is in view again, after a scroll. It has the focus still. */
    private forgetSeenText(): void {
        const focus = this.model.models.focus.getGridFocus();
        if (!focus || this.isDrawn(focus.rowIndex, focus.colIndex)) this.interrupted = undefined;
    }

    private setEditValue = (value: any): void => {
        this.model.state.update((s) => {
            if (!s.cellEdit) return;
            // A new object, not a mutation: `update` shares nested objects with the previous
            // state, and an edit value that changed retroactively would be a trap later.
            s.cellEdit = { ...s.cellEdit, value, changed: true };
        });
    };

    private commitAndPass = (e: KeyboardEvent): void => {
        this.closeEdit(true);
        // Straight onto the bus: the event's target is the editor's input, and
        // `GridInteractions` deliberately ignores keys from inputs.
        this.model.events.content.onKeyDown.send(e);
    };

    private detachEditor({ editor }: EditSession<R>): void {
        try {
            editor?.destroy?.();
        } finally {
            // The element is discarded with the edit, so this matters only for a host that hands
            // the same element back on every open — a cached editor, which is a reasonable thing
            // to write and would otherwise collect one listener per edit.
            editor?.element.removeEventListener("keydown", this.onEditorKeyDown);
            editor?.element.remove();
        }
    }

    // -----------------------------------------------------------------------
    // Input
    // -----------------------------------------------------------------------

    /**
     * A key has reached the grid. Is it one for an edit whose editor does not have the focus yet?
     *
     * The editor is put on screen and gets the key as if it had been pressed in there: a copy of the
     * event goes to it, and unless it prevents that, the browser does what the key does by itself. It
     * does that where the focus is by then, so a letter is typed into the editor.
     */
    takeKey(e: KeyboardEvent): boolean {
        const session = this.session;
        if (!session || session.focused || !this.model.options.editable) return false;

        this.showEditor(session);
        if (this.session !== session) return false;
        if (!this.editorHasFocus(session)) return this.typeAhead(session, e);
        if (isImeKey(e)) return true;

        e.stopPropagation();
        const element = session.editor!.element;
        const copy = new KeyboardEvent(e.type, e);
        (activeElementOf(element) ?? element).dispatchEvent(copy);
        if (copy.defaultPrevented) e.preventDefault();
        return true;
    }

    /** The same while there is no editor to be had, in a grid that has no size: on the value itself. */
    private typeAhead(session: EditSession<R>, e: KeyboardEvent): boolean {
        const edit = this.edit;
        if (session.editor || !edit) return false;
        if (isImeKey(e)) return true;
        if (OPEN_KEYS.has(e.code)) {
            e.preventDefault();
            if (e.code !== "F2") this.commitEdit();
            return true;
        }
        if (e.key.length !== 1 || isCommandKey(e) || e.altKey) return false;
        e.preventDefault();
        // The rule the editors have for their first key: opened by key, the value is selected.
        const before = edit.openedBy === "key" ? "" : (edit.value ?? "");
        this.model.state.update((s) => {
            s.cellEdit = { ...edit, value: `${before}${e.key}`, openedBy: "typing", changed: true };
        });
        return true;
    }

    /**
     * A press on the cell that already had the focus opens the editor — the reference's
     * behaviour, and the one a spreadsheet trains people to expect: the first click focuses a
     * cell, the second one edits it. A double-click therefore still works on a cold cell,
     * because its second press lands on a cell the first press focused.
     *
     * On mousedown rather than click so the caret is in the input before the button comes back
     * up, and so this decision is made before `GridInteractions` arms a range drag.
     */
    private onCellMouseDown = (data: {
        e: MouseEvent;
        rowIndex: number;
        colIndex: number;
        col: Column<R>;
        wasFocused: boolean;
    }): void => {
        if (!data.wasFocused || data.e.button !== 0) return;
        // Any modifier means the press is doing something else: shift extends the range, ctrl
        // and meta are the host's or the platform's.
        if (data.e.shiftKey || data.e.ctrlKey || data.e.altKey || data.e.metaKey) return;
        if (!this.canEdit(data.col) || this.togglesInsteadOfEditing(data.col)) return;
        // Already open on this cell — a press inside the editor, or the second half of a
        // double-click. Re-opening would commit and rebuild it, losing the caret.
        if (this.isEditingCell(data.rowIndex, data.colIndex)) return;
        this.openEdit(data.rowIndex, data.colIndex, undefined, "pointer", data.e.clientX);
    };

    private onCellDoubleClick = (data: {
        e: MouseEvent;
        rowIndex: number;
        colIndex: number;
        col: Column<R>;
    }): void => {
        if (!this.canEdit(data.col)) return;
        if (this.togglesInsteadOfEditing(data.col)) {
            this.toggleBooleans(false);
            return;
        }
        // The press that began this double-click already opened it, on the cell its predecessor
        // focused. Only a boolean, above, still has work to do here.
        if (this.isEditingCell(data.rowIndex, data.colIndex)) return;
        this.openEdit(data.rowIndex, data.colIndex, undefined, "pointer", data.e?.clientX);
    };

    /**
     * Keys arriving on the grid root — so never from inside the editor, which handles its own.
     *
     * The reference's list, minus the Insert / ctrl+Delete branches: those add and delete rows,
     * which is task 14, and putting them here now would mean two places to change.
     */
    private onContentKeyDown = (e: KeyboardEvent): void => {
        if (!this.model.options.editable) return;

        const focus = this.model.models.focus.getGridFocus();
        if (!focus) return;
        const { column, rowIndex, colIndex } = focus;

        if (OPEN_KEYS.has(e.code)) {
            e.preventDefault();
            if (this.togglesInsteadOfEditing(column)) {
                // Enter makes the selection match the focused cell's opposite; F2 has nothing
                // to open on a boolean, so it does the same thing.
                this.toggleBooleans(true);
            } else if (this.model.models.focus.singleCellSelected) {
                this.openByKey(rowIndex, colIndex);
            }
            return;
        }

        // Space over a boolean column never types a space: it flips the cells, or opens the
        // column's own editor if it has one. Falling through to type-to-edit below would put a
        // literal " " into that editor's value.
        if (e.code === "Space" && column.dataType === "boolean") {
            e.preventDefault();
            if (this.togglesInsteadOfEditing(column)) {
                this.toggleBooleans(false);
            } else if (this.model.models.focus.singleCellSelected) {
                this.openByKey(rowIndex, colIndex);
            }
            return;
        }

        // ctrl+Delete deletes rows and ctrl+shift+Delete deletes columns — `StructureModel`
        // owns both. Clearing the cells as well would be a second, invisible edit of rows that
        // are on their way out.
        if (e.code === "Delete" && !isCommandKey(e)) {
            e.preventDefault();
            this.deleteRange();
            return;
        }

        if (e.code === "Escape") {
            this.closeEdit(false);
            return;
        }

        // Type-to-edit. `e.key.length === 1` is the reference's test for a printable key and
        // holds for every layout, where a `code` allowlist would not. An input method hides the
        // key: the editor opens empty and has the focus before the composition starts, so the text
        // is composed in the cell. Nothing is prevented then, the key is on its way there.
        const composing = isImeKey(e) && TYPING_CODE.test(e.code);
        if (!composing && e.key.length !== 1) return;
        if (isCommandKey(e) || e.altKey) return;
        if (this.togglesInsteadOfEditing(column) || !this.model.models.focus.singleCellSelected) {
            return;
        }
        if (!composing) e.preventDefault();
        const typed = this.continuedText(rowIndex, colIndex);
        this.openByKey(rowIndex, colIndex, composing ? typed : typed + e.key);
    };

    /** Open an edit with its editor, which has the focus when this returns: the next key is for it. */
    private openByKey(dataRow: number, colIndex: number, initial?: string): void {
        this.openEdit(dataRow, colIndex, initial);
        if (this.session) this.showEditor(this.session);
    }
}

/**
 * Put an element into another parent without the page noticing, where the browser can.
 *
 * Taking an input out of the document takes the focus and the caret from it, and it ends the
 * composition of an input method: the half-composed word stays, and the finished one is added to
 * it. `moveBefore` moves without taking out, but only within the document.
 */
function moveInto(parent: Element, element: Element): void {
    const { moveBefore } = parent as { moveBefore?: (node: Node, child: Node | null) => void };
    if (moveBefore && parent.isConnected && element.isConnected) {
        moveBefore.call(parent, element, null);
    } else {
        parent.appendChild(element);
    }
}

/**
 * Hold on to the focus of an element that is about to be moved in the document.
 *
 * Moving a focused input blurs it and loses the caret. The events of that blur are stopped at the
 * element, before anything inside it hears them. Call the result with whether the element is back.
 */
function keepFocus(element: HTMLElement): (back: boolean) => void {
    const active = activeElementOf(element) as HTMLInputElement | null;
    if (!active || !element.contains(active)) return () => {};

    // Not numbers for a control without a text selection, a checkbox or a date for example.
    const { selectionStart, selectionEnd, selectionDirection } = active;
    const stop = (e: Event): void => e.stopImmediatePropagation();
    element.addEventListener("blur", stop, true);
    element.addEventListener("focusout", stop, true);

    return (back) => {
        if (back && activeElementOf(element) !== active) {
            active.focus({ preventScroll: true });
            if (typeof selectionStart === "number") {
                active.setSelectionRange(
                    selectionStart,
                    selectionEnd,
                    selectionDirection ?? undefined,
                );
            }
        }
        element.removeEventListener("blur", stop, true);
        element.removeEventListener("focusout", stop, true);
    };
}
