/** Most board steps kept for Undo. Older steps are dropped so memory stays flat. */
export const HISTORY_LIMIT = 50;

/** Returns a new stack with `item` on top, keeping only the newest HISTORY_LIMIT entries. */
export function pushBounded<T>(stack: readonly T[], item: T): T[] {
  return [...stack, item].slice(-HISTORY_LIMIT);
}

export type HistoryShortcut = 'undo' | 'redo';

/** Ctrl+Z (or Cmd+Z) undoes; Ctrl+Y or Ctrl+Shift+Z (Cmd variants too) redoes. */
export function getHistoryShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): HistoryShortcut | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}
