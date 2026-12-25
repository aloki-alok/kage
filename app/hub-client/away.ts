import { chatKeyOf, rowId, type RowMark, type SideRow, type Sidebar } from './sidebar.ts';

export type AwayItem = { id: string; row: SideRow; title: string; state: 'Replied' | 'Ran' | 'Reported' | 'Failed' | 'Missed' | 'Step failed'; at: number };
export type AwayWindow = { from: number; to: number };

const AWAY = 3 * 3_600_000;
const TROUBLE: readonly AwayItem['state'][] = ['Failed', 'Missed', 'Step failed'];
const BUSY: readonly RowMark[] = ['work', 'needs', 'queued', 'held'];

export function awayWindow(lastHere: number | undefined, kept: AwayWindow | undefined, now: number): AwayWindow | undefined {
  return lastHere !== undefined && now - lastHere >= AWAY ? { from: lastHere, to: now } : kept;
}

const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'visibilitychange'];
const STAMP_EVERY = 60_000;

export function watchActivity(doc: EventTarget, stamp: () => void, now: () => number) {
  let last = now();
  stamp();
  const seen = () => {
    if (now() - last < STAMP_EVERY) return;
    last = now();
    stamp();
  };
  ACTIVITY.forEach(type => doc.addEventListener(type, seen, { passive: true }));
  return () => ACTIVITY.forEach(type => doc.removeEventListener(type, seen));
}

function outcome(row: SideRow): { state: AwayItem['state']; at: number } | undefined {
  if (row.info?.kind === 'job') {
    const { lastOk = 0, lastBad = 0, lastMissed } = row.info;
    return lastBad > lastOk ? { state: lastBad === lastMissed ? 'Missed' : 'Failed', at: lastBad } : { state: 'Ran', at: lastOk };
  }
  if (row.info?.kind === 'kagelet') {
    if (row.mark === 'failed') return { state: 'Failed', at: row.info.lastRun ?? 0 };
    return row.info.needs ? undefined : { state: 'Reported', at: row.info.reported ?? 0 };
  }
  if (BUSY.includes(row.mark)) return undefined;
  return row.mark === 'failed' ? { state: 'Step failed', at: row.at ?? 0 } : { state: 'Replied', at: row.replyAt ?? 0 };
}

export function awayItems(sidebar: Sidebar, waiting: readonly string[], { from, to }: AwayWindow, seen: (key: string) => number): AwayItem[] {
  const rows = [sidebar.pinned, ...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets];
  return rows.flatMap(row => {
    const what = outcome(row), key = chatKeyOf(row, sidebar.known);
    if (!what || what.at < from || what.at > to || what.at <= seen(key) || [key, row.key, ...(row.opens ?? [])].some(k => waiting.includes(k))) return [];
    return [{ id: rowId(row), row, title: row.title, ...what }];
  }).sort((a, b) => Number(TROUBLE.includes(b.state)) - Number(TROUBLE.includes(a.state)) || b.at - a.at);
}

