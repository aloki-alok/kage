import { rowEnd, type ConnectorView, type RowEnd } from './connectors.ts';

export type Account = { id: string; connector: string; icon: string; title: string; note: string };

export const ACCOUNTS: Account[] = [
  { id: 'slack', connector: 'slack', icon: 'slack', title: 'Slack', note: 'Message it in Slack. It answers in the same thread.' },
  { id: 'whatsapp', connector: 'whatsapp', icon: 'whatsapp', title: 'WhatsApp', note: 'Message it on WhatsApp. It answers in the same chat.' },
];

export function accountEnds(list: ConnectorView[]): Record<string, RowEnd> {
  return Object.fromEntries(ACCOUNTS.map(a => {
    const c = list.find(v => v.name === a.connector);
    return [a.id, rowEnd({ name: a.connector, state: c?.state ?? 'unset', ...(c?.can && { can: c.can }) })];
  }));
}

const startable = (c: ConnectorView | undefined) => c?.can === 'connect' || c?.can === 'link';

export function offeredAccounts(list: ConnectorView[]): Account[] {
  const rows = ACCOUNTS.map(a => ({ a, c: list.find(v => v.name === a.connector) }));
  return rows.some(r => startable(r.c)) ? rows.filter(r => startable(r.c) || r.c?.state === 'on').map(r => r.a) : [];
}
