import { shownName } from '../hub-client/kage-name.ts';
import { optionWords } from '../hub-client/option-words.ts';
import type { SettingsView } from '../hub-client/settings.ts';
import { SECTIONS, type Section } from './settings-sections.ts';

export type ComputerRow = { id: string; label: string; value: string; trouble?: boolean };

const HERE: readonly Section[] = ['alerts', 'voice', 'look'];

export const phoneSections = (talkOn: boolean) => SECTIONS.filter(s => HERE.includes(s.id) && (talkOn || s.id !== 'voice'));

export const setOnComputer = (section: Section) => !HERE.includes(section);

const onOff = (on: boolean) => (on ? 'On' : 'Off');

export function computerRows(view: SettingsView, claude: { state: string; trouble: boolean }): ComputerRow[] {
  return [
    { id: 'claude', label: 'Claude Code', value: claude.state, ...(claude.trouble && { trouble: true }) },
    { id: 'owner', label: 'Your name', value: view.ownerName ?? 'Not set' },
    { id: 'phone', label: 'Your phone', value: view.phone || 'Not set' },
    { id: 'kage', label: "Your shadow's name", value: shownName(view.kageName, true) },
    { id: 'channel', label: 'Questions go to', value: view.channel === 'app' ? 'This app' : 'Slack DM' },
    { id: 'notifications', label: 'Notifications', value: onOff(view.notifications) },
    { id: 'mail', label: 'Mail that needs you', value: onOff(view.gmailWatch) },
    { id: 'away', label: 'Away', value: onOff(view.away.on) },
    { id: 'talk', label: 'Talk out loud', value: onOff(view.talk.on) },
    ...view.options.filter(option => option.saved || (option.kind !== 'secret' && option.kind !== 'made')).map(option => ({ id: `option:${option.key}`, label: option.label, value: optionWords(option) })),
    ...view.facts.map(fact => ({ id: `fact:${fact.key}`, label: fact.label, value: fact.value })),
  ];
}
