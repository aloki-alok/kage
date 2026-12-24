import type { ChatItem } from './chat.ts';

export const firstUnseen = (items: readonly ChatItem[], seenAt: number) =>
  seenAt ? items.find((item, i) => i > 0 && item.kind !== 'asked' && 'at' in item && item.at > seenAt)?.key : undefined;
