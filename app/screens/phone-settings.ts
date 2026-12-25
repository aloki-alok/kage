import { shownName } from '../hub-client/kage-name.ts';
import type { SettingsView } from '../hub-client/settings.ts';
import { SECTIONS, type Section } from './settings-sections.ts';

export type ComputerRow = { id: string; label: string; value: string; trouble?: boolean };

const HERE: readonly Section[] = ['you', 'alerts', 'voice', 'connectors'];

export const phoneSections = (talkOn: boolean) => SECTIONS.filter(s => HERE.includes(s.id) && (talkOn || s.id !== 'voice'));

export const setOnComputer = (section: Section) => !HERE.includes(section);

export function computerRows(view: SettingsView, claude: { state: string; trouble: boolean }): ComputerRow[] {
  return [
    { id: 'claude', label: 'Claude Code', value: claude.state, ...(claude.trouble && { trouble: true }) },
    { id: 'owner', label: 'Your name', value: view.ownerName ?? 'Not set' },
    { id: 'phone', label: 'Your phone', value: view.phone || 'Not set' },
    { id: 'kage', label: "Kage's name", value: shownName(view.kageName) },
    { id: 'channel', label: 'Questions go to', value: view.channel === 'app' ? 'This app' : 'Slack DM' },
    { id: 'away', label: 'Away', value: view.away.on ? 'On' : 'Off' },
    ...(view.talk.on ? [] : [{ id: 'talk', label: 'Talk out loud', value: 'Off' }]),
  ];
}
