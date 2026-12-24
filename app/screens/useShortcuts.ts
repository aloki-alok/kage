import { useEffect } from 'react';
import { commandKey, onMac } from '../host/keys.ts';
import { nextWait, rowId, waitRow, type SideRow, type Wait } from '../hub-client/sidebar.ts';

export function useKeyboardNav(waits: readonly Wait[], row: SideRow | undefined, open: (row: SideRow) => void, openPalette: () => void, newChat: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || document.querySelector('[role="dialog"]')) return;
      if (event.metaKey && event.key.toLowerCase() === 'n' && !event.shiftKey) {
        event.preventDefault();
        newChat();
        return;
      }
      if (commandKey(event, 'k', onMac(navigator))) {
        event.preventDefault();
        openPalette();
        return;
      }
      if (!(event.metaKey && event.key.toLowerCase() === 'j') || event.shiftKey) return;
      event.preventDefault();
      const target = waitRow(nextWait(waits, row ? rowId(row) : undefined));
      if (target) open(target);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [waits, row, open, openPalette, newChat]);
}

export function useSettingsShortcut(openSettings: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!document.querySelector('[role="dialog"]') && event.metaKey && event.key === ',' && !event.shiftKey && !event.altKey) { event.preventDefault(); openSettings(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openSettings]);
}
