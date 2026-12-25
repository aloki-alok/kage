import { Away } from '../design/Away.tsx';
import { readPref, writePref } from '../host/prefs.ts';
import { awayItems, type AwayItem } from '../hub-client/away.ts';
import { chatKeyOf, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { useAway } from './useAway.ts';

type Props = { sidebar: Sidebar; seen: (key: string) => number; onSelect: (row: SideRow) => void };

export function AwaySummary({ sidebar, seen, onSelect }: Props) {
  const { window, dismiss } = useAway();
  const items = window === undefined ? [] : awayItems(sidebar, sidebar.needs.map(r => r.key), window, seen);
  if (!items.length) return null;
  const open = ({ row, at }: AwayItem) => {
    const key = chatKeyOf(row, sidebar.known);
    writePref(`kage.seen.${key}`, String(Math.max(at, Number(readPref(`kage.seen.${key}`) ?? 0))));
    onSelect(row);
  };
  return <Away lines={items} onOpen={id => { const item = items.find(i => i.id === id); if (item) open(item); }} onDismiss={dismiss} />;
}
