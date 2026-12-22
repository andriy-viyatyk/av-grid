// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { Popover } from "./Popover";

/**
 * happy-dom does no layout, so every rect here is stubbed. That makes these tests a check on
 * the placement *arithmetic* — flip, align, clamp — and nothing more; whether a popover
 * actually appears where it should is a board question, not a happy-dom one.
 */
function rect(left: number, top: number, width: number, height: number): DOMRect {
    return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
    } as DOMRect;
}

function anchorAt(left: number, top: number, width = 100, height = 20): HTMLElement {
    const el = document.createElement("button");
    el.getBoundingClientRect = () => rect(left, top, width, height);
    document.body.appendChild(el);
    return el;
}

/** Size the popover itself, which is otherwise 0×0 under happy-dom. */
function sized<T>(popover: Popover<T>, width: number, height: number): Popover<T> {
    popover.root.getBoundingClientRect = () => {
        const max = parseInt(popover.root.style.maxHeight || "", 10);
        return rect(0, 0, width, Number.isFinite(max) ? Math.min(height, max) : height);
    };
    return popover;
}

const open: Popover<any>[] = [];
function make<T = void>(...args: ConstructorParameters<typeof Popover<T>>): Popover<T> {
    const popover = new Popover<T>(...args);
    open.push(popover);
    return popover;
}

afterEach(() => {
    open.splice(0).forEach((p) => p.destroy());
    document.body.innerHTML = "";
});

describe("opening and closing", () => {
    it("mounts on show and unmounts on close", async () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        popover.content.textContent = "body";

        const closed = popover.show();
        expect(document.body.contains(popover.root)).toBe(true);
        expect(popover.isOpen).toBe(true);

        popover.close();
        await closed;
        expect(document.body.contains(popover.root)).toBe(false);
        expect(popover.isOpen).toBe(false);
    });

    it("resolves the promise with whatever close() was given", async () => {
        const popover = make<string>({ anchor: anchorAt(10, 10) });
        const closed = popover.show();
        popover.close("applied");
        await expect(closed).resolves.toBe("applied");
    });

    it("resolves undefined when dismissed rather than closed with a result", async () => {
        const popover = make<string>({ anchor: anchorAt(10, 10) });
        const closed = popover.show();
        document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await expect(closed).resolves.toBeUndefined();
    });

    it("returns the same promise when show() is called twice", () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        expect(popover.show()).toBe(popover.show());
    });

    it("is safe to close twice", async () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        const closed = popover.show();
        popover.close();
        popover.close();
        await expect(closed).resolves.toBeUndefined();
    });
});

describe("dismissal", () => {
    it("closes on Escape, and stops the key reaching anything else", async () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        const closed = popover.show();

        const seen = vi.fn();
        document.body.addEventListener("keydown", seen);
        const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
        popover.root.dispatchEvent(event);

        await expect(closed).resolves.toBeUndefined();
        // The grid cancels an edit on Escape; a popover over it must win.
        expect(seen).not.toHaveBeenCalled();
    });

    it("ignores keys that are not Escape", () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        void popover.show();
        popover.root.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
        expect(popover.isOpen).toBe(true);
    });

    it("closes on an outside pointerdown but not on one inside", () => {
        const outside = document.createElement("div");
        document.body.appendChild(outside);
        const popover = make({ anchor: anchorAt(10, 10) });
        void popover.show();

        popover.content.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(popover.isOpen).toBe(true);

        outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(popover.isOpen).toBe(false);
    });

    it("leaves the anchor to whoever opened it", () => {
        const anchor = anchorAt(10, 10);
        const popover = make({ anchor });
        void popover.show();
        anchor.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        // Closing here would race the opener's own toggle.
        expect(popover.isOpen).toBe(true);
    });

    it("honours ignoreOutside", () => {
        const chip = document.createElement("div");
        chip.className = "avg-filter-chip";
        document.body.appendChild(chip);

        const popover = make({ anchor: anchorAt(10, 10), ignoreOutside: ".avg-filter-chip" });
        void popover.show();
        chip.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(popover.isOpen).toBe(true);
    });

    it("takes every document listener with it when it closes", () => {
        const add = vi.spyOn(document, "addEventListener");
        const remove = vi.spyOn(document, "removeEventListener");

        const popover = make({ anchor: anchorAt(10, 10) });
        void popover.show();
        const added = add.mock.calls.map((c) => c[0]).sort();
        popover.close();
        const removed = remove.mock.calls.map((c) => c[0]).sort();

        expect(added.length).toBeGreaterThan(0);
        expect(removed).toEqual(added);
        add.mockRestore();
        remove.mockRestore();
    });
});

/**
 * The internal options the options editor uses: its input keeps the focus while the list is
 * open, so Escape must reach the input and an outside press must be *reported*, not acted on.
 */
describe("dismissal handed to the caller (internal options)", () => {
    it("closeOnEscape: false leaves Escape alone — it reaches the focused element", () => {
        const popover = make({ anchor: anchorAt(10, 10), closeOnEscape: false });
        void popover.show();

        const seen = vi.fn();
        document.body.addEventListener("keydown", seen);
        const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        popover.root.dispatchEvent(event);

        expect(popover.isOpen).toBe(true);
        expect(seen).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(false);
        document.body.removeEventListener("keydown", seen);
    });

    it("closeOnOutside: false stays open, and onOutside hears the press", () => {
        const outside = document.createElement("div");
        document.body.appendChild(outside);
        const onOutside = vi.fn();
        const popover = make({ anchor: anchorAt(10, 10), closeOnOutside: false, onOutside });
        void popover.show();

        outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(popover.isOpen).toBe(true);
        expect(onOutside).toHaveBeenCalledTimes(1);
    });

    it("reports the outside press before anything it lands on hears it", () => {
        const outside = document.createElement("div");
        document.body.appendChild(outside);
        const order: string[] = [];
        outside.addEventListener("pointerdown", () => order.push("target"));
        const popover = make({
            anchor: anchorAt(10, 10),
            closeOnOutside: false,
            onOutside: () => order.push("onOutside"),
        });
        void popover.show();

        outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(order).toEqual(["onOutside", "target"]);
    });

    it("onOutside alone still closes, after reporting", () => {
        const outside = document.createElement("div");
        document.body.appendChild(outside);
        const onOutside = vi.fn();
        const popover = make({ anchor: anchorAt(10, 10), onOutside });
        void popover.show();

        outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(onOutside).toHaveBeenCalledTimes(1);
        expect(popover.isOpen).toBe(false);
    });

    it("does not report a press inside, on the anchor, or on ignoreOutside", () => {
        const anchor = anchorAt(10, 10);
        const chip = document.createElement("div");
        chip.className = "avg-filter-chip";
        document.body.appendChild(chip);
        const onOutside = vi.fn();
        const popover = make({
            anchor,
            closeOnOutside: false,
            ignoreOutside: ".avg-filter-chip",
            onOutside,
        });
        void popover.show();

        popover.content.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        anchor.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        chip.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(onOutside).not.toHaveBeenCalled();
    });

    it("still takes every document listener with it when it closes", () => {
        const add = vi.spyOn(document, "addEventListener");
        const remove = vi.spyOn(document, "removeEventListener");

        const popover = make({ anchor: anchorAt(10, 10), closeOnEscape: false });
        void popover.show();
        const added = add.mock.calls.map((c) => c[0]).sort();
        popover.close();
        const removed = remove.mock.calls.map((c) => c[0]).sort();

        expect(added).not.toContain("keydown");
        expect(removed).toEqual(added);
        add.mockRestore();
        remove.mockRestore();
    });
});

describe("focus", () => {
    it("focuses the popover and hands focus back on close", () => {
        const before = document.createElement("input");
        document.body.appendChild(before);
        before.focus();

        const popover = make({ anchor: anchorAt(10, 10) });
        void popover.show();
        expect(document.activeElement).toBe(popover.root);

        popover.close();
        expect(document.activeElement).toBe(before);
    });

    it("leaves focus alone when autoFocus is off", () => {
        const before = document.createElement("input");
        document.body.appendChild(before);
        before.focus();

        const popover = make({ anchor: anchorAt(10, 10), autoFocus: false });
        void popover.show();
        expect(document.activeElement).toBe(before);
    });
});

describe("placement", () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    it("sits below the anchor with left edges aligned", () => {
        const popover = sized(make({ anchor: anchorAt(120, 40, 100, 20) }), 200, 150);
        void popover.show();
        // bottom-start: anchor.bottom (60) + the default 4px gap, and anchor.left.
        expect(popover.root.style.top).toBe("64px");
        expect(popover.root.style.left).toBe("120px");
        expect(popover.root.getAttribute("data-placement")).toBe("bottom-start");
    });

    it("aligns right edges for a -end placement", () => {
        const popover = sized(
            make({ anchor: anchorAt(400, 40, 100, 20), placement: "bottom-end" }),
            200,
            150,
        );
        void popover.show();
        // anchor.right (500) - width (200).
        expect(popover.root.style.left).toBe("300px");
    });

    it("flips above the anchor when there is no room below", () => {
        const popover = sized(make({ anchor: anchorAt(120, vh - 60, 100, 20) }), 200, 300);
        void popover.show();
        expect(popover.root.getAttribute("data-placement")).toBe("top-start");
    });

    it("does not flip into a worse squeeze", () => {
        // Pinned near the top: below is tight, above is tighter. Staying put keeps more of it.
        const popover = sized(make({ anchor: anchorAt(120, 10, 100, 20) }), 200, 4000);
        void popover.show();
        expect(popover.root.getAttribute("data-placement")).toBe("bottom-start");
    });

    it("caps its height to the space available and lets the content scroll", () => {
        const anchor = anchorAt(120, vh - 200, 100, 20);
        const popover = sized(make({ anchor }), 200, 900);
        void popover.show();
        const maxHeight = parseInt(popover.root.style.maxHeight, 10);
        expect(maxHeight).toBeGreaterThan(0);
        expect(maxHeight).toBeLessThan(900);
    });

    it("caps a side placement to the viewport height and keeps it inside, top to bottom", () => {
        const anchor = anchorAt(120, vh - 100, 100, 20);
        const popover = sized(make({ anchor, placement: "right-start" }), 200, vh * 2);
        void popover.show();
        const maxHeight = parseInt(popover.root.style.maxHeight, 10);
        expect(maxHeight).toBe(vh - 16);
        expect(popover.root.style.top).toBe("8px");
        expect(popover.root.getAttribute("data-placement")).toBe("right-start");
    });

    it("does not reposition when its own content scrolls, only when something outside does", () => {
        const popover = sized(make({ anchor: anchorAt(120, 100, 100, 20), placement: "right-start" }), 200, 150);
        const list = document.createElement("div");
        popover.content.appendChild(list);
        void popover.show();
        popover.root.style.top = "1px";

        list.dispatchEvent(new Event("scroll"));
        expect(popover.root.style.top).toBe("1px");

        document.dispatchEvent(new Event("scroll"));
        expect(popover.root.style.top).toBe("100px");
    });

    it("leaves a side placement that fits where it is, beside its anchor", () => {
        const popover = sized(make({ anchor: anchorAt(120, 100, 100, 20), placement: "right-start" }), 200, 150);
        void popover.show();
        expect(popover.root.style.top).toBe("100px");
        expect(popover.root.style.left).toBe("224px");
    });

    it("shifts back inside the viewport rather than hanging off the right edge", () => {
        const popover = sized(make({ anchor: anchorAt(vw - 40, 40, 30, 20) }), 300, 100);
        void popover.show();
        const left = parseInt(popover.root.style.left, 10);
        expect(left + 300).toBeLessThanOrEqual(vw - 8);
    });

    it("positions against a point", () => {
        const popover = sized(make({ anchor: { x: 250, y: 300 } }), 200, 100);
        void popover.show();
        expect(popover.root.style.left).toBe("250px");
        expect(popover.root.style.top).toBe("304px");
    });

    it("places to the side for a right placement", () => {
        const popover = sized(
            make({ anchor: anchorAt(100, 100, 60, 20), placement: "right-start" }),
            150,
            100,
        );
        void popover.show();
        expect(popover.root.style.left).toBe("164px"); // anchor.right + gap
        expect(popover.root.style.top).toBe("100px");
    });

    it("applies a custom offset", () => {
        const popover = sized(
            make({ anchor: anchorAt(100, 100, 60, 20), offset: [10, 20] }),
            150,
            100,
        );
        void popover.show();
        expect(popover.root.style.left).toBe("110px");
        expect(popover.root.style.top).toBe("140px");
    });

    it("matches the anchor's width when asked", () => {
        const popover = make({ anchor: anchorAt(100, 100, 260, 20), matchAnchorWidth: true });
        void popover.show();
        expect(popover.root.style.width).toBe("260px");
    });

    it("uses a supplied size over the anchor's width", () => {
        const popover = make({
            anchor: anchorAt(100, 100, 260, 20),
            matchAnchorWidth: true,
            size: { width: 400, height: 300 },
        });
        void popover.show();
        expect(popover.root.style.width).toBe("400px");
        expect(popover.root.style.height).toBe("300px");
    });

    it("does nothing when repositioned while closed", () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        expect(() => popover.reposition()).not.toThrow();
        expect(popover.root.style.left).toBe("");
    });
});

describe("the resize handle", () => {
    it("is rendered only when resizable", () => {
        const plain = make({ anchor: anchorAt(10, 10) });
        expect(plain.root.querySelector(".avg-popover-resize")).toBeNull();

        const resizable = make({ anchor: anchorAt(10, 10), resizable: true });
        expect(resizable.root.querySelector(".avg-popover-resize")).not.toBeNull();
    });
});

/**
 * Task 63 — where a popover mounts.
 *
 * happy-dom has a `<dialog>` element but no `showModal()`, no top layer and no inertness, so
 * nothing here reproduces the defect: these assert the *decision* (which element the root ends
 * up in) and nothing about whether the popover can be seen or clicked. That is a board
 * question, and `examples/16-dialog.html` is where it was answered.
 */
describe("the mount host (task 63)", () => {
    function dialog(open = true): HTMLElement {
        const el = document.createElement("dialog");
        if (open) el.setAttribute("open", "");
        document.body.appendChild(el);
        return el;
    }

    it("mounts on the body for an anchor on an ordinary page", async () => {
        const popover = make({ anchor: anchorAt(10, 10) });
        void popover.show();
        expect(popover.root.parentElement).toBe(document.body);
    });

    it("mounts inside the open dialog its anchor is in", async () => {
        const host = dialog();
        const anchor = anchorAt(10, 10);
        host.appendChild(anchor);

        const popover = make({ anchor });
        void popover.show();
        // A modal dialog is in the top layer and everything outside it is inert, so a popover
        // left on the body would be built and then unreachable.
        expect(popover.root.parentElement).toBe(host);
    });

    it("mounts several levels down from the dialog", async () => {
        const host = dialog();
        const panel = document.createElement("div");
        host.appendChild(panel);
        const anchor = anchorAt(10, 10);
        panel.appendChild(anchor);

        const popover = make({ anchor });
        void popover.show();
        expect(popover.root.parentElement).toBe(host);
    });

    it("ignores a dialog that is not open", async () => {
        const host = dialog(false);
        const anchor = anchorAt(10, 10);
        host.appendChild(anchor);

        const popover = make({ anchor });
        void popover.show();
        expect(popover.root.parentElement).toBe(document.body);
    });

    it("mounts on the body for a point anchor, which has nothing to ask", async () => {
        // Why `ContextMenu` and the point arm of `showFilterPopover` pass `container`
        // explicitly: a point carries no position in the tree.
        const popover = make({ anchor: { x: 10, y: 10 } });
        void popover.show();
        expect(popover.root.parentElement).toBe(document.body);
    });

    it("takes an explicit container over anything it would resolve", async () => {
        const host = dialog();
        const anchor = anchorAt(10, 10);
        document.body.appendChild(anchor);

        const popover = make({ anchor, container: host });
        void popover.show();
        expect(popover.root.parentElement).toBe(host);
    });

    it("resolves at show time, not at construction", async () => {
        const host = dialog(false);
        const anchor = anchorAt(10, 10);
        host.appendChild(anchor);

        const popover = make({ anchor });
        // The dialog opens between building the popover and showing it, which is the ordinary
        // order when a host opens its dialog and the grid inside it is already alive.
        host.setAttribute("open", "");
        void popover.show();
        expect(popover.root.parentElement).toBe(host);
    });

    it("reports where it mounted only while it is open", async () => {
        const host = dialog();
        const anchor = anchorAt(10, 10);
        host.appendChild(anchor);

        const popover = make({ anchor });
        expect(popover.mountedIn).toBeUndefined();
        void popover.show();
        expect(popover.mountedIn).toBe(host);
        popover.close();
        expect(popover.mountedIn).toBeUndefined();
    });
});

describe("Popover.onOpenChange", () => {
    it("reports each attached and removed transition and isolates listener errors", () => {
        const popover = make({ anchor: { x: 10, y: 10 } });
        const events: Array<[HTMLElement, boolean]> = [];
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const offThrowing = Popover.onOpenChange(() => { throw new Error("listener"); });
        const off = Popover.onOpenChange((root, open) => events.push([root, open]));
        const destroyedWhileOpen = make({ anchor: { x: 20, y: 20 } });
        try {
            popover.show();
            popover.close();
            popover.close();
            popover.destroy();
            destroyedWhileOpen.show();
            destroyedWhileOpen.destroy();
            expect(events).toEqual([
                [popover.root, true], [popover.root, false],
                [destroyedWhileOpen.root, true], [destroyedWhileOpen.root, false],
            ]);
            expect(error).toHaveBeenCalledTimes(4);
        } finally {
            off();
            offThrowing();
            error.mockRestore();
            popover.destroy();
            destroyedWhileOpen.destroy();
        }
    });
});

describe("whose focus it is", () => {
    const button = (): HTMLButtonElement => document.body.appendChild(document.createElement("button"));

    it("does not take the focus back from where the page has put it", () => {
        const [before, after] = [button(), button()];
        before.focus();
        const popover = make({ anchor: before });
        void popover.show();
        after.focus();
        popover.close();
        expect(document.activeElement).toBe(after);
    });

    it("gives it back to where the popover that opened it had it from", () => {
        const start = button();
        start.focus();
        const menu = make({ anchor: start });
        void menu.show();
        const second = make({ anchor: { x: 0, y: 0 } });
        void second.show();
        menu.close();
        expect(second.root.contains(document.activeElement)).toBe(true);
        second.close();
        expect(document.activeElement).toBe(start);
    });

    it("leaves Escape to an input method", () => {
        const popover = make({ anchor: button() });
        void popover.show();
        const composing = { key: "Escape", bubbles: true, cancelable: true, isComposing: true };
        const e = new KeyboardEvent("keydown", composing);
        popover.root.dispatchEvent(e);
        expect(popover.isOpen).toBe(true);
        expect(e.defaultPrevented).toBe(false);
    });
});

describe("an anchor that comes and goes", () => {
    it("stays where it was while the anchor is out of the document", () => {
        const anchor = anchorAt(300, 40);
        const popover = sized(make({ anchor }), 200, 100);
        void popover.show();
        const left = popover.root.style.left;
        anchor.remove();
        anchor.getBoundingClientRect = () => rect(0, 0, 0, 0);
        popover.reposition();
        expect(popover.root.style.left).toBe(left);
    });

    it("follows the element that stands for the anchor now", () => {
        const [first, second] = [anchorAt(300, 40), anchorAt(100, 40)];
        let current: Element | undefined = first;
        const popover = sized(make({ anchor: first, currentAnchor: () => current }), 200, 100);
        void popover.show();
        expect(popover.root.style.left).toBe("300px");
        current = undefined;
        popover.reposition();
        expect(popover.root.style.left).toBe("300px");
        current = second;
        popover.reposition();
        expect(popover.root.style.left).toBe("100px");
        // And it is this one now that a press does not close it from.
        second.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(popover.isOpen).toBe(true);
    });
});
