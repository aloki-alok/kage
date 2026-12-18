import type { ListRowData } from '../ListRow.tsx';
import type { ListFixture } from './fixtures.ts';

export function toRow(row: ListFixture): ListRowData {
  return { id: row.id, title: row.title, time: row.time, place: row.place, ...(row.unread && { unread: true }), ...(row.needs && { needs: true }) };
}
