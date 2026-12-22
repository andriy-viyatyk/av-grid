/** What every key handler in the library has to answer alike about a key. */

/**
 * Does this key belong to an input method (IME)?
 *
 * While Japanese, Chinese or Korean text is composed, every key goes to the input method first:
 * Enter accepts a candidate, the arrows walk through the list, Escape gives the composition up.
 * A handler that acts on such a key commits half a word. `keyCode` is what is left to ask in the
 * browsers that report the accepting Enter after the composition has ended.
 */
export const isImeKey = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

/** Is the command modifier down: Ctrl, or Cmd on a Mac? */
export const isCommandKey = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey;

/** Tab or Shift+Tab. With Ctrl, Alt or Cmd it switches tabs and windows, which is not the grid's. */
export const isTabKey = (e: KeyboardEvent): boolean =>
    e.key === "Tab" && !e.altKey && !isCommandKey(e);
