import { MAIN_CHAT } from '../../src/core/app-contract.ts';
import { accentFor, isAccent, type Accent } from '../design/accent.ts';
import { isChatIcon, type ChatIcon } from '../design/chat-icons.ts';
import type { MenuEntry } from '../design/Menu.tsx';
import type { IconName } from '../design/icons.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { kindOf, type RowKind } from '../hub-client/one-list.ts';
import type { SideRow } from '../hub-client/sidebar.ts';

const ICONS: Record<RowKind, IconName> = { chat: 'words', slack: 'channel', github: 'code', mail: 'mail', message: 'dm', call: 'call', check: 'watch', schedule: 'sched', automation: 'bolt' };
const PREF = 'kage.accent.';
const ICON_PREF = 'kage.icon.';

export function chatIcon(row: SideRow, key = row.key): IconName {
  const picked = readPref(`${ICON_PREF}${key}`), kind = kindOf(row);
  if (isChatIcon(picked)) return picked;
  return kind === 'slack' && !row.place?.startsWith('#') ? 'dm' : ICONS[kind];
}

export function accentOf(key: string): Accent {
  const picked = readPref(`${PREF}${key}`);
  return isAccent(picked) ? picked : key === MAIN_CHAT ? 'ember' : accentFor(key);
}

const isPicked = (key: string) => Boolean(readPref(`${PREF}${key}`) ?? readPref(`${ICON_PREF}${key}`));

export function setLook(key: string, look: { color?: Accent | 'auto'; icon?: ChatIcon | 'auto' }): void {
  if (look.color) writePref(`${PREF}${key}`, look.color === 'auto' ? undefined : look.color);
  if (look.icon) writePref(`${ICON_PREF}${key}`, look.icon === 'auto' ? undefined : look.icon);
}

export function lookMenu(key: string, icon: IconName | undefined, changed: () => void): MenuEntry[] {
  const accent = accentOf(key), then = (save: () => void) => { save(); changed(); };
  return [
    { kind: 'label', text: 'Color' }, { kind: 'colors', label: 'Color', value: accent, onPick: next => then(() => setLook(key, { color: next })) },
    ...(icon ? [{ kind: 'label', text: 'Icon' }, { kind: 'icons', label: 'Icon', value: icon, accent, onPick: next => then(() => setLook(key, { icon: next })) }] satisfies MenuEntry[] : []),
    ...(isPicked(key) ? [{ label: 'Back to the automatic look', onSelect: () => then(() => setLook(key, { color: 'auto', icon: 'auto' })) }] : []),
  ];
}
