/**
 * Keeping the end of the content in view while the content grows: what `MeasuredRowGrid.followTail`
 * switches on.
 *
 * The user decides whether the view follows, and says so by scrolling: at the end it follows, away
 * from it it stays. So there are two halves. A recompute that finds the end somewhere else moves the
 * view there *before* anything is drawn, and the paint draws the last rows at once, with no frame
 * in which the new rows are out of sight. And a scroll event is read for what the user did, which has
 * to tell the user's scroll from the echo of a position written here: that echo arrives a frame
 * later, when the end may have moved on again.
 *
 * Positions less than a pixel apart are the same: a browser rounds what is written to `scrollTop`.
 */

import type { RenderInputPrepared } from "./types";

/** The offset at which the end of the content is at the end of the viewport. */
function endOf({ innerSize, input }: RenderInputPrepared): number {
    // Content that fits is not scrolled at all — the rule `updateRenderInfo` snaps to the top by.
    if (innerSize.height < input.size.height) return 0;
    return innerSize.height - input.size.height + input.scrollBarHeight;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1;

export class Tail {
    private following = true;
    /** The view was moved to a new end, and the container has not been told. */
    private moved = false;
    /** The end as it is on screen. */
    private painted = 0;

    /** `seen` is where the container is now. */
    constructor(private seen: number) {}

    /** Where the view has to go to stay at the end. `undefined` when it is there, or not following. */
    moveTo(info: RenderInputPrepared, y: number): number | undefined {
        if (!this.following || !info.input.size.height) return undefined;
        const end = endOf(info);
        if (near(end, y)) return undefined;
        this.moved = true;
        return end;
    }

    /** The container reports its position. */
    scrolled(y: number): void {
        if (near(y, this.seen)) return; // the echo
        this.seen = y;
        this.following = y > this.painted - 1;
    }

    /** The host scrolls to an offset. Said beforehand: no event follows when the view is there. */
    aimed(info: RenderInputPrepared, y: number): void {
        this.following = y > endOf(info) - 1;
    }

    /** The content is on screen, at offset `y`: put the container there, if the view was moved. */
    settle(container: HTMLElement, info: RenderInputPrepared, y: number): void {
        const before = this.painted;
        this.painted = endOf(info);
        if (y > this.painted - 1) this.following = true;
        if (!this.moved) {
            // Shorter content has put the container there. No event says so if it was hidden meanwhile.
            if (this.painted < before && near(container.scrollTop, y)) this.seen = y;
            return;
        }
        this.moved = false;
        const now = container.scrollTop;
        // Shorter content has put it there already.
        if (now < y && !near(now, y)) {
            // Not where it was: somebody has scrolled, and the event is on its way.
            if (!near(now, this.seen)) return;
            container.scrollTop = y;
        }
        this.seen = container.scrollTop;
    }
}
