/**
 * A positioned floating panel — the shell the filter popover, the filter chip editor and
 * (later) the cell dropdown all open into.
 *
 * Written fresh rather than ported. The reference's `Popover.tsx` is a thin React wrapper
 * whose entire behaviour — placement, flipping, viewport clamping, live repositioning — comes
 * from `@floating-ui/react`, and this library has no runtime dependencies. What is ported is
 * the *contract*, which is worth keeping exactly: anchored to an element **or** to a point,
 * flips instead of clipping, closes on outside pointerdown and Escape, optionally resizable
 * with the new size reported back.
 *
 * The one addition is that `show()` returns a promise resolving when the popover closes. The
 * reference reached the same shape one level up, in `showFilterPopover`; down here it costs
 * nothing and makes the caller read as a single statement:
 *
 * ```ts
 * const popover = new Popover<Filter>({ anchor: funnelButton, resizable: true });
 * popover.content.append(body);
 * const applied = await popover.show();   // undefined if dismissed
 * ```
 *
 * This is the first thing in the library that lives outside the grid's own DOM, which has two
 * consequences. It carries its own copy of the `--avg-*` token block, because those are
 * defined on the grid root and `document.body` is not inside it. And it owns document-level
 * listeners, so every exit path — Escape, outside click, `close()`, `destroy()` — goes through
 * `close()`, which is the only place they come off.
 *
 * *Outside the grid's DOM* is not the same as *on the body*, and since task 63 it is not always
 * the body: a grid inside a `<dialog>` opened with `showModal()` puts that dialog in the
 * browser's **top layer** and makes the whole rest of the document inert, so a popover mounted
 * on the body is built correctly and is then invisible and unclickable — a total, silent
 * failure. `popoverHost()` answers where to mount, and the answer is the nearest open dialog
 * above the anchor, or the body.
 */

import { isImeKey } from "../core/keys";
import { resizeHandleIcon } from "./icons";

/** `side-align`. `bottom-start` means below the anchor, left edges aligned. */
export type PopoverPlacement =
    | "bottom-start"
    | "bottom-end"
    | "bottom"
    | "top-start"
    | "top-end"
    | "top"
    | "right-start"
    | "right-end"
    | "left-start"
    | "left-end";

export interface PopoverSize {
    width: number;
    height: number;
}

export interface PopoverOptions {
    /**
     * What to position against: an element (a header funnel, a filter chip) or a point in
     * viewport coordinates (a context menu at the pointer). The reference supports both and
     * the two entry points into the filter popover use them differently.
     *
     * **Not a pooled cell.** A data cell is recycled into a different row the moment it
     * scrolls out, so a popover anchored to one silently re-anchors to whatever the element
     * became. Anchor to a header cell, a chip, or a point.
     */
    anchor: Element | { x: number; y: number };
    /** Default `"bottom-start"`. Flipped to the opposite side when it will not fit. */
    placement?: PopoverPlacement;
    /** `[cross, main]` — `main` is the gap from the anchor, `cross` shifts along its edge. */
    offset?: [number, number];
    /** Added to the popover root, for a caller that wants to style its own popover. */
    className?: string;
    /** Match the anchor's width — for a dropdown that should line up with its input. */
    matchAnchorWidth?: boolean;
    /** Render a drag handle in the corner. */
    resizable?: boolean;
    /** Starting size, e.g. one the host remembered from the last time it was resized. */
    size?: PopoverSize;
    minWidth?: number;
    minHeight?: number;
    /** Fired during a resize drag with the live size. */
    onResize?: (size: PopoverSize) => void;
    /**
     * A CSS selector; an outside pointerdown landing on a match does not close the popover.
     * The anchor itself is always exempt — see `onDocumentPointerDown`.
     */
    ignoreOutside?: string;
    /**
     * Focus the popover on open, and restore the previous focus on close, unless the focus has
     * gone somewhere else by then. Default `true`.
     */
    autoFocus?: boolean;
    /** Defaults to the anchor's document, or the global one. */
    document?: Document;
    /**
     * **Internal, not public API.** For an anchor in a pooled element: finds the element that
     * stands for it now. While there is none the popover stays where it is.
     */
    currentAnchor?: () => Element | null | undefined;
    /**
     * **Internal, not public API.** Where to mount. Defaults to `popoverHost()` of the anchor,
     * which is what every element-anchored caller wants; a caller anchored to a *point* has no
     * element to ask and passes the answer for the grid root instead.
     *
     * Deliberately undocumented: a host should not have to know where the library mounts its
     * own popovers, and auto-detection is what makes task 63 a fix rather than a new surface.
     * If a consumer ever needs to mount into something that is not a dialog — a shadow root, a
     * portal — this is the option to publish, as a minor.
     */
    container?: HTMLElement;
    /**
     * **Internal, not public API.** `false` leaves Escape alone: the popover installs no key
     * listener, so the key reaches whatever has the focus. For a popover that is the continuation
     * of a focused control which handles Escape itself — the dropdown editor, whose input stays
     * focused while its list is open. Default `true`.
     */
    closeOnEscape?: boolean;
    /**
     * **Internal, not public API.** `false` keeps the popover open on an outside pointerdown;
     * `onOutside` still hears it. Default `true`.
     */
    closeOnOutside?: boolean;
    /**
     * **Internal, not public API.** Called on a pointerdown outside the popover, its anchor and
     * `ignoreOutside` — in the document's capture phase, so before anything the press lands on
     * can act on it. Runs before the popover closes (when `closeOnOutside` lets it).
     */
    onOutside?: (e: Event) => void;
}

/**
 * Where a popover should mount: the nearest **open** `<dialog>` above `node`, or the body.
 *
 * `dialog.showModal()` moves the dialog into the top layer and makes everything outside it
 * inert — not hit-testable, and painted under the `::backdrop`. A popover left on the body is
 * therefore created, positioned and then unreachable, with no error to say so. Mounting inside
 * the dialog puts it in the top layer with everything else that is live.
 *
 * The placement maths needs nothing: the root is `position: fixed`, which is resolved against
 * the viewport and is not clipped by an ancestor's `overflow: hidden`, so the same coordinates
 * mean the same thing inside the dialog. (The exception is a `transform`, `filter`,
 * `perspective`, `backdrop-filter`, `will-change` or `contain` on the dialog or anything under
 * it: that element becomes the containing block for its fixed descendants and the coordinates
 * stop being viewport coordinates. That is a property of fixed positioning, not of this
 * function — see the note in `docs/api.md`.)
 *
 * **`dialog[open]` rather than `:modal`** — `:modal` matches exactly the failing case and would
 * be the more precise selector, but it is newer than the rest of this library's baseline.
 * `dialog[open]` also matches a non-modal `show()` dialog, where mounting inside is harmless:
 * nothing is inert there, so the popover works from either parent.
 */
export function popoverHost(
    node: Element | null | undefined,
    doc: Document,
): HTMLElement {
    const dialog = node?.closest?.("dialog[open]");
    return dialog instanceof HTMLElement ? dialog : doc.body;
}

/** Distance kept between the popover and the edge of the viewport. */
const VIEWPORT_MARGIN = 8;
/** A popover is never squeezed below this, even where there is no room — it scrolls instead. */
const MIN_AVAILABLE_HEIGHT = 100;

interface Rect {
    top: number;
    left: number;
    bottom: number;
    right: number;
    width: number;
    height: number;
}

/** Where the focus was before each popover took it, by the popover's root. */
const focusBefore = new WeakMap<Element, Element | null>();

/**
 * The element to give the focus back to. A popover that a menu item opened took it from the menu,
 * which is gone by now: then it is where the menu had it from.
 */
function focusTarget(root: Element): HTMLElement | undefined {
    let target = focusBefore.get(root);
    while (target && !target.isConnected) {
        const popover = target.closest(".avg-popover");
        target = popover && focusBefore.get(popover);
    }
    return target instanceof HTMLElement ? target : undefined;
}

export class Popover<T = void> {
    private static readonly openChangeListeners = new Set<(root: HTMLElement, open: boolean) => void>();
    private static readonly openChangeQueue: Array<[HTMLElement, boolean]> = [];
    private static dispatchingOpenChange = false;

    /** Subscribe to open and close transitions from every av-grid popover. */
    static onOpenChange(listener: (root: HTMLElement, open: boolean) => void): () => void {
        const subscription = (root: HTMLElement, open: boolean): void => listener(root, open);
        this.openChangeListeners.add(subscription);
        return () => this.openChangeListeners.delete(subscription);
    }

    private static emitOpenChange(root: HTMLElement, open: boolean): void {
        this.openChangeQueue.push([root, open]);
        if (this.dispatchingOpenChange) return;
        this.dispatchingOpenChange = true;
        try {
            while (this.openChangeQueue.length) {
                const [nextRoot, nextOpen] = this.openChangeQueue.shift()!;
                for (const listener of Array.from(this.openChangeListeners)) {
                    try {
                        listener(nextRoot, nextOpen);
                    } catch (error) {
                        console.error("av-grid: Popover.onOpenChange listener threw:", error);
                    }
                }
            }
        } finally {
            this.dispatchingOpenChange = false;
        }
    }
    /** The outer, positioned element. Styling and `data-*` hooks live here. */
    readonly root: HTMLDivElement;
    /** Where the caller puts its content. Scrolls when the content outgrows the popover. */
    readonly content: HTMLDivElement;

    private readonly options: PopoverOptions;
    private readonly doc: Document;
    private readonly placement: PopoverPlacement;
    private readonly offset: [number, number];

    private open = false;
    private announcedOpen = false;
    private resolve?: (value: T | undefined) => void;
    private promise?: Promise<T | undefined>;
    private manualSize?: PopoverSize;
    /** Where the anchor was the last time it was in the document. */
    private lastAnchorRect?: Rect;
    private observer?: ResizeObserver;
    /** The placement actually used, after flipping. The resize handle reads it. */
    private resolvedPlacement: PopoverPlacement;

    constructor(options: PopoverOptions) {
        this.options = options;
        this.placement = options.placement ?? "bottom-start";
        this.resolvedPlacement = this.placement;
        this.offset = options.offset ?? [0, 4];
        this.manualSize = options.size;
        this.doc =
            options.document ??
            (options.anchor instanceof Element ? options.anchor.ownerDocument : document);

        this.root = this.doc.createElement("div");
        this.root.className = `avg-popover${options.className ? ` ${options.className}` : ""}`;
        this.root.setAttribute("data-type", "popover");
        this.root.tabIndex = -1;

        this.content = this.doc.createElement("div");
        this.content.className = "avg-popover-content";
        this.root.appendChild(this.content);

        if (options.resizable) {
            const handle = this.doc.createElement("div");
            handle.className = "avg-popover-resize";
            handle.setAttribute("data-type", "popover-resize-handle");
            handle.innerHTML = resizeHandleIcon;
            handle.addEventListener("pointerdown", this.onResizePointerDown);
            this.root.appendChild(handle);
        }
    }

    get isOpen(): boolean {
        return this.open;
    }

    /**
     * What this popover is mounted in while it is open. A submenu inherits its parent's answer
     * rather than resolving again — `closest` would find the same dialog, since the parent's
     * root is already inside it, but inheriting states the intent and costs nothing.
     */
    get mountedIn(): HTMLElement | undefined {
        return this.open ? (this.root.parentElement ?? undefined) : undefined;
    }

    private host(): HTMLElement {
        if (this.options.container) return this.options.container;
        const anchor = this.options.anchor;
        return popoverHost(anchor instanceof Element ? anchor : null, this.doc);
    }

    /**
     * Mount, position, and resolve when the popover closes — with whatever `close()` was
     * given, or `undefined` if the user dismissed it. Calling `show()` on an open popover
     * returns the same promise rather than mounting a second time.
     */
    show(): Promise<T | undefined> {
        if (this.open) return this.promise!;
        this.open = true;
        this.promise = new Promise<T | undefined>((resolve) => {
            this.resolve = resolve;
        });

        focusBefore.set(this.root, this.doc.activeElement);
        // Resolved here rather than in the constructor: a dialog can open or close between a
        // popover being built and being shown, and the answer is only true at mount time.
        this.host().appendChild(this.root);
        this.announcedOpen = true;
        Popover.emitOpenChange(this.root, true);
        // A listener may close or destroy the popover synchronously. Do not install a fresh
        // set of document listeners after that close has already removed it.
        if (!this.open) return this.promise;
        this.reposition();

        if (this.options.autoFocus !== false) this.root.focus({ preventScroll: true });

        // Capture phase, deliberately. A popover opened from a `pointerdown` handler would
        // otherwise see the tail of that very event bubble up to the document and close
        // itself immediately. Document capture runs *before* the target, so by the time a
        // listener is added mid-dispatch that phase has already passed — the in-flight event
        // cannot reach it, and every later one arrives before anything else can act on it.
        this.doc.addEventListener("pointerdown", this.onDocumentPointerDown, true);
        if (this.options.closeOnEscape !== false) {
            this.doc.addEventListener("keydown", this.onDocumentKeyDown, true);
        }
        // `true` on scroll: a scroll in any container, not just the document, moves the anchor.
        this.doc.defaultView?.addEventListener("scroll", this.onScroll, true);
        this.doc.defaultView?.addEventListener("resize", this.reposition);

        if (typeof ResizeObserver !== "undefined") {
            // Content that arrives late — options resolved from a promise — changes the size
            // the placement was computed against.
            this.observer = new ResizeObserver(() => this.reposition());
            this.observer.observe(this.content);
        }
        return this.promise;
    }

    /** Close, resolving `show()`'s promise with `result`. Safe to call more than once. */
    close = (result?: T): void => {
        if (!this.open) return;
        this.open = false;

        this.doc.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
        if (this.options.closeOnEscape !== false) {
            this.doc.removeEventListener("keydown", this.onDocumentKeyDown, true);
        }
        this.doc.defaultView?.removeEventListener("scroll", this.onScroll, true);
        this.doc.defaultView?.removeEventListener("resize", this.reposition);
        this.observer?.disconnect();
        this.observer = undefined;

        // Asked before the popover goes, and answered after: removing it takes the focus with it.
        const { activeElement, body } = this.doc;
        const hadFocus =
            !activeElement || activeElement === body || this.root.contains(activeElement);

        this.root.remove();
        if (this.announcedOpen) {
            this.announcedOpen = false;
            Popover.emitOpenChange(this.root, false);
        }
        // Back where the user was — otherwise closing a filter popover leaves the grid
        // unfocused and the next keystroke goes nowhere. Not when a menu item, or the page, has
        // put the focus elsewhere meanwhile: that is where the user is now.
        if (this.options.autoFocus !== false && hadFocus) {
            focusTarget(this.root)?.focus({ preventScroll: true });
        }

        const resolve = this.resolve;
        this.resolve = undefined;
        resolve?.(result);
    };

    /**
     * Set the size explicitly, as a resize drag does — for content that only knows how big it
     * wants to be once it has loaded. `undefined` hands the size back to the content.
     *
     * The viewport clamp still applies: a size taller than the room available is capped and the
     * content scrolls, so this can be asked for optimistically.
     */
    setSize(size: PopoverSize | undefined): void {
        this.manualSize = size;
        this.reposition();
    }

    /** Drop the popover for good. Closes it first, so no listener outlives it. */
    destroy(): void {
        this.close();
        this.root.remove();
    }

    // =========================================================================================
    // Placement
    // =========================================================================================

    /**
     * A scroll anywhere but inside the popover may have moved the anchor. The popover's own content
     * scrolling moves nothing it is placed against, and repositioning then would clear the height cap
     * mid-scroll, which collapses the overflow and snaps the list back to its top.
     */
    private onScroll = (event: Event): void => {
        if (event.target instanceof Node && this.root.contains(event.target)) return;
        this.reposition();
    };

    /**
     * Recompute the position. Called on open, on scroll, on resize, and whenever the content
     * changes size — and public, so a caller that knows it changed something can ask.
     */
    reposition = (): void => {
        if (!this.open) return;

        const view = this.doc.defaultView;
        const vw = view?.innerWidth ?? 0;
        const vh = view?.innerHeight ?? 0;
        const anchor = this.anchorRect();

        const [cross, main] = this.offset;
        const [side, align] = this.split(this.placement);

        // Room on each side of the anchor, gap and margin already taken out.
        const room = {
            bottom: vh - anchor.bottom - main - VIEWPORT_MARGIN,
            top: anchor.top - main - VIEWPORT_MARGIN,
            right: vw - anchor.right - main - VIEWPORT_MARGIN,
            left: anchor.left - main - VIEWPORT_MARGIN,
        };

        this.root.style.position = "fixed";
        this.root.style.maxHeight = "";
        if (this.manualSize) {
            this.root.style.width = `${this.manualSize.width}px`;
            this.root.style.height = `${this.manualSize.height}px`;
        } else if (this.options.matchAnchorWidth && anchor.width) {
            this.root.style.width = `${anchor.width}px`;
        }

        let size = this.root.getBoundingClientRect();
        const needed = side === "top" || side === "bottom" ? size.height : size.width;

        // Flip only when the opposite side is genuinely roomier — flipping into a squeeze
        // trades a clipped popover for a differently clipped one.
        let resolved = side;
        const opposite = { bottom: "top", top: "bottom", right: "left", left: "right" } as const;
        if (needed > room[side] && room[opposite[side]] > room[side]) resolved = opposite[side];

        // Vertical space is the one that runs out in practice — a 40,000-option filter list is
        // tall, not wide — so cap the height and let the content scroll inside.
        if (resolved === "top" || resolved === "bottom") {
            this.root.style.maxHeight = `${Math.max(MIN_AVAILABLE_HEIGHT, room[resolved])}px`;
            size = this.root.getBoundingClientRect();
        } else {
            // Beside the anchor the popover may slide up or down, so the whole viewport height is
            // its room: a submenu longer than the window scrolls instead of hanging off the bottom.
            this.root.style.maxHeight = `${Math.max(MIN_AVAILABLE_HEIGHT, vh - 2 * VIEWPORT_MARGIN)}px`;
            size = this.root.getBoundingClientRect();
        }

        let x: number;
        let y: number;
        if (resolved === "bottom" || resolved === "top") {
            y = resolved === "bottom" ? anchor.bottom + main : anchor.top - size.height - main;
            x =
                align === "end"
                    ? anchor.right - size.width + cross
                    : align === "center"
                      ? anchor.left + (anchor.width - size.width) / 2 + cross
                      : anchor.left + cross;
        } else {
            x = resolved === "right" ? anchor.right + main : anchor.left - size.width - main;
            y =
                align === "end"
                    ? anchor.bottom - size.height + cross
                    : align === "center"
                      ? anchor.top + (anchor.height - size.height) / 2 + cross
                      : anchor.top + cross;
        }

        // Shift back inside the viewport. `Math.max` last so a popover taller or wider than
        // the viewport hangs off the far edge rather than the near one, keeping the corner
        // nearest the anchor visible.
        x = Math.max(VIEWPORT_MARGIN, Math.min(x, vw - size.width - VIEWPORT_MARGIN));
        y = Math.max(VIEWPORT_MARGIN, Math.min(y, vh - size.height - VIEWPORT_MARGIN));

        this.root.style.left = `${Math.round(x)}px`;
        this.root.style.top = `${Math.round(y)}px`;

        this.resolvedPlacement = (
            align ? `${resolved}-${align}` : resolved
        ) as PopoverPlacement;
        this.root.setAttribute("data-placement", this.resolvedPlacement);
    };

    private anchorElement(): Element | null | undefined {
        const { anchor, currentAnchor } = this.options;
        if (currentAnchor) return currentAnchor();
        return anchor instanceof Element ? anchor : undefined;
    }

    private anchorRect(): Rect {
        const anchor = this.options.anchor;
        if (anchor instanceof Element) {
            const now = this.anchorElement();
            // An anchor that is gone measures zero, which would put the popover into the corner.
            if (now?.isConnected || !this.lastAnchorRect) {
                this.lastAnchorRect = (now ?? anchor).getBoundingClientRect();
            }
            return this.lastAnchorRect;
        }
        // A point is a zero-size rect, so every placement rule above applies to it unchanged.
        const { x, y } = anchor;
        return { top: y, left: x, bottom: y, right: x, width: 0, height: 0 };
    }

    private split(placement: PopoverPlacement): ["top" | "bottom" | "left" | "right", string] {
        const [side, align = "center"] = placement.split("-");
        return [side as "top" | "bottom" | "left" | "right", align];
    }

    // =========================================================================================
    // Dismissal and resize
    // =========================================================================================

    private onDocumentPointerDown = (e: Event): void => {
        const target = e.target as Element | null;
        if (!target || this.root.contains(target)) return;
        // The anchor is exempt: whoever opened the popover owns what a second click on it
        // means, and closing here would race their toggle.
        if (this.anchorElement()?.contains(target)) return;
        if (this.options.ignoreOutside && target.closest?.(this.options.ignoreOutside)) return;
        this.options.onOutside?.(e);
        if (this.options.closeOnOutside !== false) this.close();
    };

    private onDocumentKeyDown = (e: KeyboardEvent): void => {
        if (e.key !== "Escape" || isImeKey(e)) return;
        // Stopped, not just handled: the grid cancels an in-progress edit on Escape, and a
        // popover open over the grid is the outermost thing the key can mean.
        e.preventDefault();
        e.stopPropagation();
        this.close();
    };

    private onResizePointerDown = (e: PointerEvent): void => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        const handle = e.currentTarget as HTMLElement;
        const start = this.root.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        // Dragging a popover that opened *above* its anchor grows it upward, so the corner
        // being dragged moves the opposite way to the pointer's y.
        const upward = this.resolvedPlacement.startsWith("top");
        const minWidth = this.options.minWidth ?? start.width;
        const minHeight = this.options.minHeight ?? start.height;

        const onMove = (move: PointerEvent): void => {
            const dy = upward ? startY - move.clientY : move.clientY - startY;
            this.manualSize = {
                width: Math.max(minWidth, start.width + (move.clientX - startX)),
                height: Math.max(minHeight, start.height + dy),
            };
            this.reposition();
            this.options.onResize?.(this.manualSize);
        };
        const onEnd = (): void => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onEnd);
            handle.removeEventListener("lostpointercapture", onEnd);
        };

        handle.setPointerCapture(e.pointerId);
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("lostpointercapture", onEnd);
    };
}
