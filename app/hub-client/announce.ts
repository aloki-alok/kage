import type { ChatItem } from './chat.ts';

export type Heard = { chat: string | undefined; last: string | undefined; loaded: boolean };

export const heardIn = (chat: string | undefined, items: readonly ChatItem[], loaded: boolean): Heard => ({ chat, last: items.at(-1)?.key, loaded });

export function repliedSince(before: Heard, chat: string | undefined, items: readonly ChatItem[]): boolean {
  if (!before.loaded || before.chat !== chat) return false;
  const last = items.findIndex(i => i.key === before.last);
  if (last < 0 && before.last !== undefined) return false;
  return items.slice(last + 1).some(i => i.kind === 'reply' || i.kind === 'note');
}

export const sayAgain = (was: string, text: string) => (was === text ? `${text}\u00a0` : text);
