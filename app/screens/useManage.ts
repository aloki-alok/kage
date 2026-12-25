import { useCallback, useEffect, useState } from 'react';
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
  const { toasts, tell, dismiss } = useToasts();
  const [confirmingDelete, setConfirmingDelete] = useState<string>();
  const [, setMarkTick] = useState(0);
  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = setTimeout(() => setConfirmingDelete(undefined), 6000);
    return () => clearTimeout(timer);
  }, [confirmingDelete]);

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
    const said = DONE_VERB[verb];
    if (said) tell({ id: `${row.key}-${Date.now()}`, text: `${said} ${row.title}.`, ...(verb === 'archive' && { action: { label: 'Undo', onClick: () => { setLeaving(set => { const next = new Set(set); next.delete(row.key); return next; }); void manage(row, 'restore'); } } }) });
    if (hide) setTimeout(() => setLeaving(set => { const next = new Set(set); next.delete(row.key); return next; }), 4000);
  }, [tell]);

  const rename = useCallback((row: SideRow, typed = '') => {
    setRenaming(undefined);
    const title = newTitle(typed, row.typed ?? row.title);
    if (title) void run(row, 'rename', title);
  }, [run]);

  const verbsFor = useCallback((row: SideRow, archived: boolean): MenuEntry[] => {
    if (!available) return [];
    const offered = manageVerbs(row, archived), verbs = throughDoor ? phoneVerbs(offered) : offered;
    const unread: MenuEntry[] = row.kind === 'chat' && !archived ? [{ label: 'Mark as unread', onSelect: () => { writePref(`kage.seen.${row.key}`, '0'); setMarkTick(t => t + 1); } }] : [];
    return [...verbs.flatMap((verb): MenuEntry[] => {
      if (verb === 'delete') {
        const confirming = confirmingDelete === row.key;
        const item: MenuEntry = { label: confirming ? 'Confirm delete for good' : LABEL.delete, ...(!confirming && { stays: true as const }), onSelect: () => { if (confirming) { setConfirmingDelete(undefined); void run(row, verb); } else setConfirmingDelete(row.key); } };
        return confirming ? [{ kind: 'separator' }, { kind: 'note', text: 'This deletes the chat for good. It cannot be undone.' }, item] : [{ kind: 'separator' }, item];
      }
      const item: MenuEntry = { label: LABEL[verb], onSelect: () => { setConfirmingDelete(undefined); return verb === 'rename' ? setRenaming(row.key) : void run(row, verb); }, ...(verb === 'rename' && { ask: { title: 'Rename chat', value: row.typed ?? row.title, onDone: (typed: string) => rename(row, typed) } }) };
      return [item];
    }), ...unread];
  }, [available, confirmingDelete, run, rename]);

  const menuFor = useCallback((row: SideRow, archived: boolean, key: string): MenuEntry[] => {
    const verbs = verbsFor(row, archived);
    const look = lookMenu(key, row.kind === 'main' ? undefined : chatIcon(row, key), () => setMarkTick(t => t + 1));
    return verbs.length ? [...verbs, { kind: 'separator' }, { kind: 'more', label: 'Change look', items: look }] : look;
  }, [verbsFor]);

  return { available, renaming, leaving, toasts, dismiss, menuFor, rename, run };
}
export type Manage = ReturnType<typeof useManage>;
