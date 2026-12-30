import { there } from './computer.ts';
import { rowId, sourceOf, type SideRow, type Sidebar } from './sidebar.ts';

export type RowKind = 'chat' | 'slack' | 'github' | 'mail' | 'message' | 'call' | 'check' | 'schedule' | 'automation';
export type OneRow = { id: string; row: SideRow; kind: RowKind; title: string; time: string; place: string; unread: boolean; needs: boolean; working: boolean; pinned: boolean };
export type OneList = { decisions: number; rows: OneRow[] };
type ListContext = { decisions: number; now: number; seen: (key: string) => number; selected?: string; phone?: boolean };

const CONNECTOR_KINDS: Record<string, RowKind> = { slack: 'slack', github: 'github', email: 'mail', whatsapp: 'message', sms: 'message', voice: 'call', meeting: 'call' };
const busy = (row: SideRow) => row.mark === 'work' || row.mark === 'queued' || row.mark === 'held';

export function kindOf(row: SideRow): RowKind {
  if (row.kind === 'job') return row.info?.kind === 'job' && row.info.trigger ? 'check' : 'schedule';
  if (row.kind === 'kagelet') return 'automation';
  return CONNECTOR_KINDS[row.connector ?? ''] ?? 'chat';
}

function jobPlace(row: SideRow): string {
  if (row.info?.kind !== 'job') return 'Scheduled job';
  if (row.info.paused) return 'Paused';
  if (row.mark === 'failed') return `Failed: ${row.info.when}`;
  if (row.info.when === 'awaiting an answer') return 'Awaiting an answer';
  return row.info.when ? `Runs ${row.info.when}` : 'Scheduled job';
}

function placeOf(row: SideRow, phone: boolean): string {
  if (phone) return row.kind === 'chat' ? row.preview ?? '' : '';
  if (row.kind === 'job') return jobPlace(row);
  if (row.kind === 'kagelet') return row.info?.kind === 'kagelet' && row.info.state !== 'runs' ? `Automation, ${row.info.state}` : 'Automation';
  const place = row.place ?? '';
  if (row.connector === 'mac') return `Chat on ${there('this Mac')}`;
  if (row.connector === 'slack') return place.startsWith('#') ? `In ${place}` : place || 'Slack';
  return place || sourceOf(row.connector ?? 'chat');
}

function timeOf(row: SideRow, phone: boolean): string {
  if (busy(row)) return 'Working';
  if (!phone || row.info?.kind !== 'job') return row.meta;
  return row.info.paused ? 'Paused' : row.mark === 'failed' ? 'Failed' : row.meta;
}

function activityOf(row: SideRow, now: number): number {
  if (busy(row)) return now;
  if (row.info?.kind === 'kagelet') return row.info.lastRun ?? 0;
  return row.at ?? 0;
}

const isNews = (row: SideRow, seen: number) => (row.replyAt || seen > 0 ? row.replyAt ?? row.at ?? 0 : row.at ?? 0) > seen;

export function oneList(sidebar: Sidebar, context: ListContext): OneList {
  const all = [...sidebar.chats.flatMap(g => g.rows), ...sidebar.jobs, ...sidebar.kagelets].filter(r => r.kind !== 'main' && r.kind !== 'needs');
  const byId = new Map<string, SideRow>();
  for (const row of all) if (!byId.has(rowId(row))) byId.set(rowId(row), row);
  const rows = [...byId.values()]
    .map(row => ({ row, at: activityOf(row, context.now) }))
    .sort((a, b) => Number(b.row.pinned === true) - Number(a.row.pinned === true) || b.at - a.at)
    .map(({ row }): OneRow => ({
      id: rowId(row), row, kind: kindOf(row), title: row.title, place: placeOf(row, context.phone === true),
      time: timeOf(row, context.phone === true),
      working: busy(row),
      needs: row.mark === 'needs',
      pinned: row.pinned === true,
      unread: row.kind === 'chat' && rowId(row) !== context.selected && isNews(row, context.seen(row.key)),
    }));
  return { decisions: context.decisions, rows };
}
