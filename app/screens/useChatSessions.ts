import { useEffect, useState } from 'react';
import { notificationChat } from '../host/alerts.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { rowId, waitRow, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';

export function findRow(sidebar: Sidebar, id: string | undefined): SideRow | undefined {
  if (!id) return undefined;
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets, sidebar.archived];
  return lists.flat().find(r => rowId(r) === id);
}

export const rowWithKey = (sidebar: Sidebar, key: string) => [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets, ...sidebar.archived].find(r => r.key === key || r.opens?.includes(key));

function freshRow(sidebar: Sidebar, row: SideRow): SideRow {
  const id = rowId(row);
  const lists = [[sidebar.pinned], sidebar.needs, ...sidebar.chats.map(g => g.rows), sidebar.jobs, sidebar.kagelets];
  return lists.flat().find(r => rowId(r) === id) ?? row;
}

export function useChatOpener(sidebar: Sidebar | undefined, waits: readonly Wait[], open: (row: SideRow) => void) {
  const [pending, setPending] = useState<string>();
  useEffect(() => {
    const host = window as { kageOpenChat?: (key: string) => void };
    let waiting = true;
    host.kageOpenChat = key => { waiting = false; setPending(key); };
    void notificationChat().then(key => { if (waiting && key) setPending(key); });
    return () => { waiting = false; delete host.kageOpenChat; };
  }, []);
  useEffect(() => {
    if (!sidebar || !pending) return;
    const target = waitRow(waits.find(w => w.key === pending)) ?? rowWithKey(sidebar, pending);
    if (!target) return;
    open(target);
    setPending(undefined);
    void notificationChat(pending);
  }, [sidebar, waits, open, pending]);
}

export function useChatSessions(sidebar: Sidebar | undefined, complete: boolean) {
  const [openRow, setOpenRow] = useState<SideRow & { opening?: true }>();
  const [openParam, setOpenParam] = useState(() => new URLSearchParams(location.search).get('open') ?? undefined), remembered = sidebar ? findRow(sidebar, openParam ?? readPref('kage.open')) : undefined;
  useEffect(() => {
    if (!openParam || !remembered || openRow) return;
    setOpenRow(remembered);
    writePref('kage.open', rowId(remembered));
    const url = new URL(location.href);
    url.searchParams.delete('open');
    history.replaceState(history.state, '', `${url.pathname}${url.search}`);
    setOpenParam(undefined);
  }, [openParam, remembered, openRow]);
  const liveRow = openRow && sidebar ? findRow(sidebar, rowId(openRow)) : undefined;
  const pendingChat = openRow?.opening;
  useEffect(() => {
    if (pendingChat && liveRow) setOpenRow(liveRow);
  }, [pendingChat, liveRow]);
  const row = sidebar && (liveRow ?? (openRow && (!complete || pendingChat) ? freshRow(sidebar, openRow) : remembered ?? sidebar.pinned));
  return { row, setOpenRow };
}
