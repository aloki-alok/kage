import { Away } from '../design/Away.tsx';
import { readPref, writePref } from '../host/prefs.ts';
import { awayItems, type AwayItem } from '../hub-client/away.ts';
import { chatKeyOf, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { useAway } from './useAway.ts';

type Props = { sidebar: Sidebar; decisions: number; seen: (key: string) => number; onSelect: (row: SideRow) => void };

const needLabel = (count: number) => (count === 1 ? '1 thing needs you' : `${count} things need you`);

export function AwaySummary({ sidebar, decisions, seen, onSelect }: Props) {
  const { since, dismiss } = useAway();
  const items = since === undefined ? [] : awayItems(sidebar, sidebar.needs.map(r => r.key), since, seen);
  if (!items.length) return null;
  const open = ({ row, at }: AwayItem) => {
    const key = chatKeyOf(row, sidebar.known);
    writePref(`kage.seen.${key}`, String(Math.max(at, Number(readPref(`kage.seen.${key}`) ?? 0))));
    onSelect(row);
  };
  return <Away lines={items} needs={decisions ? { label: needLabel(decisions), onOpen: () => onSelect(sidebar.needs[0] ?? sidebar.pinned) } : undefined} onOpen={id => { const item = items.find(i => i.id === id); if (item) open(item); }} onDismiss={dismiss} />;
}
