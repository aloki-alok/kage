import { useEffect, useRef, useState } from 'react';
import { newOrders, type AppOrder } from '../../src/core/app-contract.ts';
import { setCues } from '../host/cues.ts';
import { setPace } from '../host/pace.ts';
import { ALERT_PREVIEWS, readPref, writePref } from '../host/prefs.ts';
import { chooseTheme } from '../host/theme.ts';
import { setLook } from './chat-look.ts';
import type { Section } from './Settings.tsx';

const SEEN = 'kage.orders';
type Moves = { openPage: (page: 'connectors' | Section) => void; showList: (on: boolean) => void };

function follow(order: AppOrder, to: Moves) {
  switch (order.do) {
    case 'open':
      if (order.page) to.openPage(order.page);
      else if (order.key) (window as { kageOpenChat?: (key: string) => void }).kageOpenChat?.(order.key);
      return;
    case 'look': return setLook(order.key, order);
    case 'theme': return chooseTheme(order.value);
    case 'sounds': return setCues(order.value);
    case 'previews': return writePref(ALERT_PREVIEWS, order.value ? 'on' : undefined);
    case 'sidebar': return to.showList(order.value);
    case 'speed': return setPace(order.value);
    case 'unread': return writePref(`kage.seen.${order.key}`, '0');
  }
}

export function useOrders(orders: readonly AppOrder[] | undefined, moves: Moves) {
  const seen = useRef(Number(readPref(SEEN)) || 0), latest = useRef(moves);
  const [, redraw] = useState(0);
  useEffect(() => { latest.current = moves; });
  useEffect(() => {
    const fresh = newOrders(orders ?? [], seen.current, Date.now()), last = orders?.at(-1);
    if (last && last.id > seen.current) { seen.current = last.id; writePref(SEEN, String(last.id)); }
    if (!fresh.length) return;
    for (const order of fresh) follow(order, latest.current);
    redraw(n => n + 1);
  }, [orders]);
}
