import { useEffect, useRef } from 'react';
import { rowId, type SideRow, type Sidebar, rowWithKey } from '../hub-client/sidebar.ts';
import type { Page, PhoneRoutes } from './phone-route.ts';
import { findRow } from './useChatSessions.ts';

export function usePhoneChats(routes: PhoneRoutes, stack: readonly Page[], sidebar: Sidebar | undefined, complete: boolean) {
  const opened = useRef(new Map<string, SideRow>());
  const rowFor = (id: string) => (sidebar ? findRow(sidebar, id) ?? rowWithKey(sidebar, id.slice(id.indexOf(':') + 1)) : undefined) ?? opened.current.get(id);
  const page = (row: SideRow): Page => {
    opened.current.set(rowId(row), row);
    return { at: 'chat', id: rowId(row) };
  };
  const top = stack.at(-1);
  const lost = complete && top?.at === 'chat' && !rowFor(top.id);
  useEffect(() => { if (lost) routes.back(); }, [lost, routes]);
  return { rowFor, open: (row: SideRow) => routes.push(page(row)), swap: (row: SideRow) => routes.swap(page(row)) };
}
