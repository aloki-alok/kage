import type { ChatGroup, SideRow } from './sidebar.ts';

export function recentThreads(groups: ChatGroup[]) {
  const priority = (row: SideRow) => Number(['work', 'queued', 'held'].includes(row.mark));
  return groups.filter(g => g.title !== 'Waiting').flatMap(g => g.rows).filter(r => r.kind === 'chat')
    .sort((a, b) => priority(b) - priority(a) || (b.at ?? 0) - (a.at ?? 0));
}
