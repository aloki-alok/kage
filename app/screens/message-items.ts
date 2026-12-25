import type { MessageHit } from '../../src/core/app-contract.ts';
import { chatKeyOf, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { dayLabel } from '../hub-client/chat.ts';
import { ownWords, plainSlack } from '../hub-client/titles.ts';
import type { Found } from '../hub-client/search.ts';
import { emojify } from '../text/emoji.ts';
import { rowWithKey } from './useChatSessions.ts';

export function rowForHit(sidebar: Sidebar, key: string): SideRow & { opening?: true } {
  const listed = rowWithKey(sidebar, key);
  if (listed && chatKeyOf(listed, sidebar.known) === key) return listed;
  return { kind: 'chat', key, opening: true, title: listed?.title ?? 'Earlier chat', connector: listed?.connector ?? 'mac', mark: 'idle', meta: '' };
}

const today = (at: number) => new Date(at).toDateString() === new Date().toDateString();
const when = (at: number) => (today(at) ? new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : dayLabel(at));

export function messageItems(sidebar: Sidebar, hits: readonly MessageHit[], name: string, open: (row: SideRow, hit: MessageHit) => void) {
  return hits.map(hit => {
    const row = rowForHit(sidebar, hit.key);
    return { id: `message:${hit.id ?? `${hit.key}:${hit.at}:${hit.from}`}`, group: 'Messages', label: row.kind === 'main' ? name : row.title, hint: when(hit.at), detail: `${hit.who ?? (hit.from === 'you' ? 'You' : name)}: ${emojify(plainSlack(ownWords(hit.text)))}`, onSelect: () => open(row, hit) };
  });
}

export function searchNote(search: { pending: boolean; found: Found | undefined; retry: () => void }): { say: string; retry?: () => void } | undefined {
  const { pending, found, retry } = search;
  if (pending) return { say: 'Searching messages…' };
  if (found?.kind === 'failed') return { say: found.why, retry };
  if (found?.more) return { say: 'These are the newest matches. Add a word to narrow them.' };
  if (found?.partial) return { say: 'Some older messages were not searched.', retry };
  return undefined;
}
