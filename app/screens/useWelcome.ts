import { useState } from 'react';
import { readPref, writePref } from '../host/prefs.ts';
import type { SideRow } from '../hub-client/sidebar.ts';
import type { SettingsState } from './useSettings.ts';

export type Welcome = 'preview' | 'review' | 'setup' | 'closed' | undefined;
export type Opening = SideRow & { opening?: true };

export const startedChat = (key: string, held?: boolean): Opening => ({ kind: 'chat', key, opening: true, title: 'Private chat', connector: 'mac', mark: held ? 'held' : 'queued', meta: '' });

export function useWelcome(settings: SettingsState, open: (row: Opening) => void) {
  const [openedChat] = useState(() => new URLSearchParams(location.search).has('open'));
  const [welcome, setWelcome] = useState<Welcome>(() => new URLSearchParams(location.search).get('first-run') === 'preview' ? 'preview' : undefined);
  const showWelcome = welcome !== 'closed' && (welcome || (settings.loaded && !settings.loadFailed && !readPref('kage.welcomed') && !openedChat));
  function closeWelcome(key?: string, held?: boolean, later = false) {
    setWelcome('closed');
    if (!later && (!welcome || welcome === 'setup')) {
      writePref('kage.welcomed', '1');
      void settings.retry();
    }
    if (welcome === 'preview') history.replaceState(history.state, '', location.pathname);
    if (key) open(startedChat(key, held));
  }
  return { welcome, setWelcome, showWelcome: Boolean(showWelcome), closeWelcome };
}
