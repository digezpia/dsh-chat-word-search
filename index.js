/**
 * Host half of chat word search.
 *
 * There is nothing to do here: the find-in-chat bar is browser-side, it reads
 * the open Session's own event window and pages older history through the
 * Session's `loadOlder()` verb, so no Host service, index, or tool is added.
 * This row exists so the bundle owns a visible, switchable plugin row of its
 * own in Plugin Manager.
 */
export function apply() {}
