import { useCallback, useState } from 'react';
import type { MenuEntry } from '../design/Menu.tsx';
import { manage, manageVerbs, type ManageVerb } from '../hub-client/manage.ts';
import { newTitle } from '../hub-client/titles.ts';
import type { SideRow } from '../hub-client/sidebar.ts';
import { chatIcon, lookMenu } from './chat-look.ts';
import { writePref } from '../host/prefs.ts';
import { throughDoor } from '../hub-client/door.ts';
import { phoneVerbs } from '../hub-client/phone-limits.ts';

const LABEL: Record<ManageVerb, string> = { rename: 'Rename', pin: 'Pin to top', unpin: 'Unpin', mute: 'Mute', unmute: 'Unmute', archive: 'Archive', restore: 'Restore', delete: 'Delete for good', pause: 'Pause', resume: 'Resume', run: 'Run now' };
const COLLAPSE_MS = 220;
const MENU_CLOSED_MS = 60;
const DONE_VERB: Partial<Record<ManageVerb, string>> = { archive: 'Archived', restore: 'Restored', delete: 'Deleted' };

export type Toast = { id: string; text: string; action?: { label: string; onClick: () => void } };

function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const tell = useCallback((toast: Toast) => setToasts(list => [...list.slice(-2), toast]), []);
  const dismiss = useCallback((id: string) => setToasts(list => list.filter(t => t.id !== id)), []);
  return { toasts, tell, dismiss };
}

export function useManage() {
  const [available, setAvailable] = useState(true);
  const [renaming, setRenaming] = useState<string>();
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [left, setLeft] = useState<{ key: string }>();
  const { toasts, tell, dismiss } = useToasts();
  const [, setMarkTick] = useState(0);
  const run = useCallback(async (row: SideRow, verb: ManageVerb, title?: string) => {
    const hide = verb === 'archive' || verb === 'delete';
    if (hide) {
      setLeaving(set => new Set(set).add(row.key));
      await new Promise(done => setTimeout(done, COLLAPSE_MS));
    }
    const result = await manage(row, verb, title);
    if (!result.ok) {
      setLeaving(set => { const next = new Set(set); next.delete(row.key); return next; });
      if (result.gone) setAvailable(false);
      else tell({ id: `${row.key}-${Date.now()}`, text: result.why });
      return;
    }
    if (hide) setLeft({ key: row.key });
    const said = DONE_VERB[verb];
    if (said) tell({ id: `${row.key}-${Date.now()}`, text: verb === 'archive' ? `Archived ${row.title}. Search still finds it.` : `${said} ${row.title}.`, ...(verb === 'archive' && { action: { label: 'Undo', onClick: () => { setLeaving(set => { const next = new Set(set); next.delete(row.key); return next; }); void manage(row, 'restore').then(back => { if (!back.ok) tell({ id: `${row.key}-${Date.now()}`, text: back.why }); }); } } }) });
    if (hide) setTimeout(() => setLeaving(set => { const next = new Set(set); next.delete(row.key); return next; }), 4000);
  }, [tell]);

  const rename = useCallback((row: SideRow, typed = '') => {
    setRenaming(undefined);
    const title = newTitle(typed, row.typed ?? row.title);
    if (title) void run(row, 'rename', title);
  }, [run]);

  const verbsFor = useCallback((row: SideRow, archived: boolean, onRename?: () => void): MenuEntry[] => {
    if (!available) return [];
    const offered = manageVerbs(row, archived), verbs = throughDoor ? phoneVerbs(offered) : offered;
    const unread: MenuEntry[] = row.kind === 'chat' && !archived ? [{ label: 'Mark as unread', onSelect: () => { writePref(`kage.seen.${row.key}`, '0'); setMarkTick(t => t + 1); } }] : [];
    return [...verbs.flatMap((verb): MenuEntry[] => {
      if (verb === 'delete') return [{ kind: 'separator' }, { label: LABEL.delete, askFirst: { label: 'Confirm delete for good', warning: 'This deletes the chat for good. It cannot be undone.' }, onSelect: () => void run(row, verb) }];
      const item: MenuEntry = { label: LABEL[verb], onSelect: () => { if (verb !== 'rename') return void run(row, verb); if (!onRename) return setRenaming(row.key); onRename(); setTimeout(() => setRenaming(row.key), MENU_CLOSED_MS); }, ...(verb === 'rename' && { ask: { title: 'Rename chat', value: row.typed ?? row.title, onDone: (typed: string) => rename(row, typed) } }) };
      return [item];
    }), ...unread];
  }, [available, run, rename]);

  const menuFor = useCallback((row: SideRow, archived: boolean, key: string, onRename?: () => void): MenuEntry[] => {
    const verbs = verbsFor(row, archived, onRename);
    const look = lookMenu(key, row.kind === 'main' ? undefined : chatIcon(row, key), () => setMarkTick(t => t + 1));
    return verbs.length ? [...verbs, { kind: 'separator' }, { kind: 'more', label: 'Change look', items: look }] : look;
  }, [verbsFor]);

  return { available, renaming, leaving, left, toasts, dismiss, menuFor, rename, run };
}
export type Manage = ReturnType<typeof useManage>;
