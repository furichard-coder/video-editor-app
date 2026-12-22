import { activeModal } from "../modal-focus";

const TYPING = "input:not([type='range']), select, textarea, [contenteditable='true'], [role='menu']";

/** The plain key of a playback or editing shortcut; undefined while the user is typing or a dialog is open. */
export function shortcutKey(event: KeyboardEvent): string | undefined {
  if (event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented || activeModal()) return undefined;
  const target = event.target instanceof Element ? event.target : undefined;
  if (target?.closest(TYPING)) return undefined;
  // The space bar presses the focused button.
  if (event.key === " " && target?.closest("button, a")) return undefined;
  return event.key.toLowerCase();
}
