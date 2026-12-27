import { accentFor } from '../accent.ts';
import type { IconName } from '../icons.ts';
import type { ListRowData } from '../ListRow.tsx';
import type { ListFixture } from './fixtures.ts';

const iconFor = (place: string): IconName => (/In #/.test(place) ? 'channel' : /Pull/.test(place) ? 'code' : /Runs/.test(place) ? 'sched' : 'words');

export function toRow(row: ListFixture): ListRowData {
  return { id: row.id, title: row.title, time: row.time, icon: iconFor(row.place), accent: accentFor(row.title), place: row.place, ...(row.unread && { unread: true }), ...(row.needs && { needs: true }), ...(row.working && { working: true }) };
}
