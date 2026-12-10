import type { AppCard } from '../../src/core/app-contract.ts';
import type { Note, NoteKind } from './chat.ts';
import type { Runner } from './health.ts';
import { rowId, type SideRow, type Sidebar } from './sidebar.ts';

export type Alert = { title: string; body: string };

const said = (row: SideRow) => (row.sub ? `${row.title} · ${row.sub}` : row.title);
const chatsOf = (s: Sidebar) => s.chats.flatMap(g => g.rows);

export function alertsBetween(before: Sidebar | undefined, after: Sidebar): Alert[] {
  if (!before) return [];
  const asked = new Set(before.needs.map(rowId));
  const newAsks = after.needs.filter(r => !asked.has(rowId(r)));
  const askingNow = new Set(after.needs.map(r => r.key));
  const wasWorking = new Set(chatsOf(before).filter(r => r.mark === 'work').map(rowId));
  const finished = chatsOf(after).filter(r => wasWorking.has(rowId(r)) && r.mark !== 'work' && !askingNow.has(r.key));
  return [
    ...newAsks.map(r => ({ title: 'Kage needs you', body: said(r) })),
    ...finished.map(r => ({ title: 'Kage finished', body: said(r) })),
  ];
}

export const badgeCount = (sidebar: Sidebar | undefined, cards: number, runner?: Runner) => (sidebar?.needs.length ?? 0) + cards + (runner?.state === 'failing' ? 1 : 0);

export function runnerAlert(before: Runner | undefined, after: Runner): Alert | undefined {
  if (!before || before.state === 'failing' || before.state === 'unknown' || after.state !== 'failing') return undefined;
  return { title: 'Kage cannot run Claude Code', body: after.fix };
}

export type OwnerAlert =
  | { kind: 'decision'; id: string; at: number; key: string; tool: string; preview: string }
  | { kind: 'question'; id: string; row: SideRow }
  | { kind: 'runner'; id: 'runner'; at: number; since: number; fix: string; detail?: string }
  | { kind: Exclude<NoteKind, 'notice'>; id: string; at: number; text: string };

type Stream = { cards: readonly AppCard[]; needs: readonly SideRow[]; runner: Runner; notes: readonly Note[] };

export function ownerAlerts({ cards, needs, runner, notes }: Stream): OwnerAlert[] {
  const waiting: OwnerAlert[] = [
    ...cards.map(c => ({ kind: 'decision' as const, id: `card:${c.id}`, at: c.at, key: c.key, tool: c.tool, preview: c.preview })),
    ...needs.map(row => ({ kind: 'question' as const, id: rowId(row), row })),
    ...(runner.state === 'failing' ? [{ kind: 'runner' as const, id: 'runner' as const, at: runner.at, since: runner.since, fix: runner.fix, ...(runner.detail && { detail: runner.detail }) }] : []),
  ];
  const sameMoment = new Map<number, number>();
  const told = notes
    .filter((n): n is Note & { kind: Exclude<NoteKind, 'notice'> } => n.kind !== 'notice')
    .map(n => {
      const twin = sameMoment.get(n.at) ?? 0;
      sameMoment.set(n.at, twin + 1);
      return { kind: n.kind, id: twin ? `note-${n.at}-${twin}` : `note-${n.at}`, at: n.at, text: n.text };
    })
    .sort((a, b) => b.at - a.at);
  return [...waiting, ...told];
}

export type InboxTabs = { needs: OwnerAlert[]; activity: OwnerAlert[]; setup: OwnerAlert[] };

export function inboxTabs(alerts: readonly OwnerAlert[]): InboxTabs {
  const tabs: InboxTabs = { needs: [], activity: [], setup: [] };
  for (const a of alerts) {
    const tab = a.kind === 'decision' || a.kind === 'question' || a.kind === 'runner' ? 'needs' : a.kind === 'setup' ? 'setup' : 'activity';
    tabs[tab].push(a);
  }
  return tabs;
}
