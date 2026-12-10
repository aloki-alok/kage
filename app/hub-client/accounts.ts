import { connectorNote, rowEnd, type ConnectorView, type RowEnd } from './connectors.ts';

export type Account = { id: string; connector: string; icon: string; title: string; note: string };

const note = (name: string) => connectorNote(name, 'off') ?? '';

export const REACH: Account[] = [
  { id: 'slack', connector: 'slack', icon: 'slack', title: 'Slack', note: note('slack') },
  { id: 'whatsapp', connector: 'whatsapp', icon: 'whatsapp', title: 'WhatsApp', note: note('whatsapp') },
  { id: 'voice', connector: 'voice', icon: 'call', title: 'Voice calls', note: note('voice') },
  { id: 'sms', connector: 'sms', icon: 'dm', title: 'SMS', note: note('sms') },
  { id: 'siri', connector: 'siri', icon: 'siri', title: 'Siri', note: note('siri') },
];

export const USE: Account[] = [
  { id: 'google', connector: 'google', icon: 'google', title: 'Google', note: note('google') },
  { id: 'github', connector: 'github', icon: 'github', title: 'GitHub', note: note('github') },
  { id: 'chrome', connector: 'browser', icon: 'chrome', title: 'Chrome', note: note('browser') },
  { id: 'screen', connector: 'screen', icon: 'mac', title: 'Screen', note: note('mac') },
];

export function accountEnds(list: ConnectorView[]): Record<string, RowEnd> {
  return Object.fromEntries([...REACH, ...USE].map(a => {
    const c = list.find(v => v.name === a.connector);
    return [a.id, rowEnd({ name: a.connector, state: c?.state ?? 'unset', ...(c?.can && { can: c.can }) })];
  }));
}
