import { ChatCircle, CheckCircle, Clock, GitPullRequest, Hash } from '@phosphor-icons/react';
import type { ListRowData } from '../ListRow.tsx';
import type { ListFixture, RowKind } from './fixtures.ts';

const ICONS: Record<RowKind, { icon: typeof ChatCircle; name: string }> = {
  chat: { icon: ChatCircle, name: 'App chat' },
  slack: { icon: Hash, name: 'Slack thread' },
  github: { icon: GitPullRequest, name: 'GitHub' },
  check: { icon: CheckCircle, name: 'Check' },
  schedule: { icon: Clock, name: 'Scheduled job' },
};

export function toRow(row: ListFixture): ListRowData {
  const { icon: Icon, name } = ICONS[row.kind];
  return { id: row.id, icon: <Icon size={18} />, kind: name, title: row.title, time: row.time, place: row.place, ...(row.unread && { unread: true }), ...(row.needs && { needs: true }) };
}
