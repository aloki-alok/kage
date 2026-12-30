import type { Accent } from '../design/accent.ts';
import type { IconName } from '../design/icons.ts';
import { kindOf, type RowKind } from '../hub-client/one-list.ts';
import type { SideRow } from '../hub-client/sidebar.ts';

const ICONS: Record<RowKind, IconName> = { chat: 'words', slack: 'channel', github: 'code', mail: 'mail', message: 'dm', call: 'call', check: 'watch', schedule: 'sched', automation: 'bolt' };

export function chatIcon(row: SideRow): IconName {
  const kind = kindOf(row);
  return kind === 'slack' && !row.place?.startsWith('#') ? 'dm' : ICONS[kind];
}

export const ACCENT: Accent = 'ember';
