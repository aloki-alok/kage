import { useState } from 'react';
import { readPref, writePref } from '../host/prefs.ts';
import type { SideRow } from '../hub-client/sidebar.ts';
import type { SettingsState } from './useSettings.ts';
import { NAME_PREF, SETUP_PREF } from './FirstRun.tsx';
import { afterSetup } from '../hub-client/first-run.ts';

export type Welcome = 'preview' | 'review' | 'setup' | 'closed' | undefined;
export type Opening = SideRow & { opening?: true };

export const startedChat = (key: string, held?: boolean): Opening => ({ kind: 'chat', key, opening: true, title: 'Private chat', connector: 'mac', mark: held ? 'held' : 'queued', meta: '' });

export function useWelcome(settings: SettingsState, open: (row: Opening) => void) {
  const [openedChat] = useState(() => new URLSearchParams(location.search).has('open'));
  const [welcome, setWelcome] = useState<Welcome>(() => new URLSearchParams(location.search).get('first-run') === 'preview' ? 'preview' : undefined);
  const unfinished = Boolean(readPref(SETUP_PREF)) || (!readPref('kage.welcomed') && settings.view.fresh);
  const due = settings.loaded && !settings.loadFailed && !openedChat && unfinished;
  const showWelcome = welcome !== 'closed' && Boolean(welcome || due);
  function end(later: boolean) {
    setWelcome('closed');
    if (welcome === 'preview') history.replaceState(history.state, '', location.pathname);
    const after = afterSetup(welcome, later);
    if (after === 'ignore') return;
    if (after !== 'resume') { writePref(SETUP_PREF, undefined); writePref(NAME_PREF, undefined); }
    if (after === 'done') writePref('kage.welcomed', '1');
    void settings.retry();
  }
  function closeWelcome(key?: string, held?: boolean, later = false) {
    end(later);
    if (key) open(startedChat(key, held));
  }
  return { welcome, setWelcome, showWelcome, closeWelcome };
}
