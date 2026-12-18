import { rowId, waitTargetId, type ChatGroup, type SideRow, type Sidebar, type Wait } from './sidebar.ts';

export function recentThreads(groups: ChatGroup[]) {
  const priority = (row: SideRow) => Number(['work', 'queued', 'held'].includes(row.mark));
  return groups.filter(g => g.title !== 'Waiting').flatMap(g => g.rows).filter(r => r.kind === 'chat')
    .sort((a, b) => priority(b) - priority(a) || (b.at ?? 0) - (a.at ?? 0));
}

export function activeThreads(sidebar: Sidebar) {
  const chats = sidebar.chats.flatMap(g => g.rows).filter(r => r.kind === 'chat');
  return [...chats, ...sidebar.jobs, ...sidebar.kagelets].filter(r => r.mark === 'work' || r.mark === 'queued' || r.mark === 'held');
}

export function followUp(sidebar: Sidebar, waits: readonly Wait[], now: number) {
  const listed = new Set(waits.map(waitTargetId));
  const tasks = [...sidebar.jobs, ...sidebar.kagelets];
  const upcoming = tasks.filter(r => r.mark === 'sched' && (r.info?.next ?? 0) > now)
    .sort((a, b) => a.info!.next! - b.info!.next!)[0];
  const attention = tasks.filter(r => (r.mark === 'needs' || r.mark === 'failed') && !listed.has(rowId(r)));
  const working = activeThreads(sidebar).filter(r => r.mark === 'work' && !listed.has(rowId(r)));
  return { upcoming, attention, working };
}
