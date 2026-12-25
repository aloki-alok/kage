import { chatKeyOf, rowId, type RowMark, type SideRow, type Sidebar } from './sidebar.ts';

export type AwayItem = { id: string; row: SideRow; title: string; state: 'Done' | 'Failed'; at: number };

const AWAY = 3 * 3_600_000;
const BUSY: readonly RowMark[] = ['work', 'needs', 'queued', 'held'];

export function awaySince(lastHere: number | undefined, kept: number | undefined, now: number): number | undefined {
  return kept ?? (lastHere !== undefined && now - lastHere >= AWAY ? lastHere : undefined);
}

function outcome(row: SideRow): { state: AwayItem['state']; at: number } | undefined {
  if (row.info?.kind === 'job') {
    const { lastOk = 0, lastBad = 0 } = row.info;
    return lastBad > lastOk ? { state: 'Failed', at: lastBad } : { state: 'Done', at: lastOk };
  }
  if (row.info?.kind === 'kagelet') return row.info.needs ? undefined : { state: 'Done', at: row.info.reported ?? 0 };
  if (BUSY.includes(row.mark)) return undefined;
  return row.mark === 'failed' ? { state: 'Failed', at: row.at ?? 0 } : { state: 'Done', at: row.replyAt ?? 0 };
}

export function awayItems(sidebar: Sidebar, waiting: readonly string[], since: number, seen: (key: string) => number): AwayItem[] {
  const rows = [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets];
  return rows.flatMap(row => {
    const what = outcome(row), key = chatKeyOf(row, sidebar.known);
    if (!what || what.at < since || what.at <= seen(key) || [key, row.key, ...(row.opens ?? [])].some(k => waiting.includes(k))) return [];
    return [{ id: rowId(row), row, title: row.title, ...what }];
  }).sort((a, b) => Number(b.state === 'Failed') - Number(a.state === 'Failed') || b.at - a.at);
}
