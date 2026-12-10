import { connectorNote } from './connectors.ts';

export type Account = { id: string; icon: string; title: string; note: string; action?: string; soon?: true };

const note = (name: string) => connectorNote(name, 'off') ?? '';

export const REACH: Account[] = [
  { id: 'slack', icon: 'slack', title: 'Slack', note: note('slack'), action: 'Add to Slack' },
  { id: 'whatsapp', icon: 'whatsapp', title: 'WhatsApp', note: note('whatsapp'), action: 'Link with a QR code' },
  { id: 'voice', icon: 'call', title: 'Voice calls', note: note('voice') },
  { id: 'sms', icon: 'dm', title: 'SMS', note: note('sms') },
  { id: 'siri', icon: 'siri', title: 'Siri', note: note('siri') },
];

export const USE: Account[] = [
  { id: 'google', icon: 'google', title: 'Google', note: note('google'), soon: true },
  { id: 'github', icon: 'github', title: 'GitHub', note: note('github'), action: 'Sign in' },
  { id: 'chrome', icon: 'chrome', title: 'Chrome', note: note('browser'), action: 'Add extension' },
  { id: 'screen', icon: 'mac', title: 'Screen', note: note('mac'), action: 'Allow' },
];

export const accountRows = () => [...REACH, ...USE];
