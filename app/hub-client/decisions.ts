import type { AppCard } from '../../src/core/app-contract.ts';
import { rowId, type SideRow } from './sidebar.ts';

export type Decision = { kind: 'card'; id: string; card: AppCard } | { kind: 'ask'; id: string; row: SideRow };

export function decisionQueue(needsInSidebarOrder: readonly SideRow[], cards: readonly AppCard[], answered: ReadonlySet<string>): Decision[] {
  const approvals = [...cards].sort((a, b) => a.at - b.at).map((card): Decision => ({ kind: 'card', id: `card:${card.id}`, card }));
  const asks = needsInSidebarOrder.map((row): Decision => ({ kind: 'ask', id: rowId(row), row }));
  return [...approvals, ...asks].filter(d => !answered.has(d.id));
}

export function pick(queue: readonly { id: string }[], wanted: string | undefined, lastIndex: number): number {
  const found = queue.findIndex(d => d.id === wanted);
  if (found >= 0) return found;
  return queue.length ? Math.min(Math.max(lastIndex, 0), queue.length - 1) : -1;
}

export function stillListed(answered: ReadonlySet<string>, listed: readonly string[]): ReadonlySet<string> {
  const kept = [...answered].filter(id => listed.includes(id));
  return kept.length === answered.size ? answered : new Set(kept);
}

export function nextAfter(queue: readonly { id: string }[], answeredId: string, index: number): string | undefined {
  const rest = queue.filter(d => d.id !== answeredId);
  return rest[Math.min(index, rest.length - 1)]?.id;
}

export function answerFor(question: string, words: string, openInThread: number): string {
  return openInThread > 1 ? `${words.trim()} (answering "${question}")` : words.trim();
}

export function sameThread(queue: readonly Decision[], decision: Decision): string[] {
  if (decision.kind !== 'ask') return [decision.id];
  return queue.filter(d => d.kind === 'ask' && d.row.key === decision.row.key).map(d => d.id);
}

export function afterAnswer(queue: readonly Decision[], decision: Decision): { closed: string[]; next?: string } {
  const closed = sameThread(queue, decision);
  const rest = queue.filter(d => d.id === decision.id || !closed.includes(d.id));
  return { closed, next: nextAfter(rest, decision.id, rest.findIndex(d => d.id === decision.id)) };
}
