/**
 * Debounce a call, with an optional readiness gate.
 *
 * Ported from Persephone's `core/utils` (used there by RenderFlexGrid). Internal to the engine:
 * `MeasuredRowHeights` uses it for its per-row measurement and it is not exported.
 */

export function debounce<T extends (...args: never[]) => void>(
    func: T,
    delay: number,
    canRun?: () => boolean,
): ((...args: Parameters<T>) => void) & { cancel: () => void } {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const debounced = (...args: Parameters<T>) => {
        const run = () => {
            if (!canRun || canRun()) {
                func(...args);
                return;
            }
            // Not ready yet — keep waiting rather than dropping the call.
            timeoutId = setTimeout(run, delay);
        };

        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(run, delay);
    };

    // `destroy()` must be able to release every pending timer.
    debounced.cancel = () => {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = null;
    };

    return debounced;
}
