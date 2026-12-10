import { isObject, str } from './chat.ts';
import { getJson } from './fetch.ts';
import { sourceOf } from './sidebar.ts';
import { writeTo } from './write.ts';

export type ConnectorState = 'trouble' | 'off' | 'unset' | 'on';
export type ConnectorView = { name: string; title: string; state: ConnectorState; failed: number; heard?: number; problem?: string; via?: 'claude' | 'own'; hint?: string };

const CLAUDE_CONNECTORS_URL = 'https://claude.ai/settings/connectors';
export const OWN_GOOGLE_APP = 'Use my own Google app';

const ORDER: ConnectorState[] = ['trouble', 'off', 'unset', 'on'];
const SAME: Record<string, string> = { meetings: 'meeting' };

const rowsOf = (answer: unknown): Record<string, unknown>[] =>
  isObject(answer) && Array.isArray(answer.rows) ? answer.rows.filter((r): r is Record<string, unknown> => isObject(r) && str(r.name)) : [];

function viewOf(name: string, setup: Record<string, unknown> | undefined, health: Record<string, unknown> | undefined): ConnectorView {
  const failed = typeof health?.failedLastHour === 'number' ? health.failedLastHour : 0;
  const heard = str(health?.lastHeardAt) ? Date.parse(String(health?.lastHeardAt)) : NaN;
  const lastFailure = str(health?.lastFailure) ? String(health?.lastFailure) : undefined;
  const hubTrouble = setup?.state === 'trouble' && str(setup.reason) ? String(setup.reason) : undefined;
  const set = hubTrouble ? 'trouble' : setup?.state === 'unset' ? 'unset' : setup?.state === 'off' || health?.on === false ? 'off' : 'on';
  const down = health?.bridgeDown === true;
  const state: ConnectorState = set === 'on' && (down || failed > 0) ? 'trouble' : set;
  const problem = state !== 'trouble' ? undefined : hubTrouble ?? lastFailure ?? (down ? 'Its bridge is not answering' : undefined);
  return {
    name, title: sourceOf(name), state, failed,
    ...(!Number.isNaN(heard) && { heard }),
    ...(problem && { problem }),
    ...(setup?.via === 'claude' || setup?.via === 'own' ? { via: setup.via } : {}),
    ...(state === 'off' && (name === 'google' || name === 'calendar') && str(setup?.step) ? { hint: String(setup?.step) } : {}),
  };
}

export function readConnectors(setupAnswer: unknown, healthAnswer: unknown): ConnectorView[] {
  const setup = new Map(rowsOf(setupAnswer).map(r => [String(r.name), r]));
  const health = new Map(rowsOf(healthAnswer).map(r => [SAME[String(r.name)] ?? String(r.name), r]));
  const names = [...new Set([...setup.keys(), ...health.keys()])];
  return names.map(n => viewOf(n, setup.get(n), health.get(n)))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.title.localeCompare(b.title));
}

export async function fetchConnectors(): Promise<ConnectorView[] | undefined> {
  const [setup, health] = await Promise.all([getJson('/api/connectors'), getJson('/api/health')]);
  if (setup.status !== 200 || health.status !== 200) return undefined;
  return readConnectors(setup.body, health.body);
}

const CONNECT_LABELS: Record<string, string> = { slack: 'Add to Slack', github: 'Set up GitHub', google: 'Open Claude', email: 'Sign in with Google', calendar: 'Open Claude', whatsapp: 'Link with a QR code' };

export const connectLabel = (name: string) => CONNECT_LABELS[name] ?? 'Connect';

export async function connectConnector(connector: string, o: { own?: boolean } = {}): Promise<{ ok: true; url: string } | { ok: false; why: string }> {
  if ((connector === 'google' || connector === 'calendar') && !o.own) return { ok: true, url: CLAUDE_CONNECTORS_URL };
  const got = await writeTo('/api/act/connect', { connector });
  if (!got.ok) return got;
  const url = isObject(got.body) && typeof got.body.url === 'string' ? got.body.url : undefined;
  const unsupported = isObject(got.body) && typeof got.body.unsupported === 'string' ? got.body.unsupported : undefined;
  return url ? { ok: true, url } : { ok: false, why: unsupported ?? 'Kage did not send a sign-in address. Try again.' };
}

const GROUPS: { title: string; names: string[] }[] = [
  { title: 'Accounts', names: ['slack', 'github', 'google', 'email', 'calendar', 'whatsapp'] },
  { title: 'On this Mac', names: ['browser', 'mac', 'screen', 'siri'] },
  { title: 'Calls', names: ['voice', 'sms', 'meeting'] },
];

const NOTES: Record<string, string> = {
  slack: 'Answers where you or your team tag it.',
  github: 'Reviews pull requests and answers tags.',
  google: 'Reads your Gmail through your Claude account.',
  email: 'Reads and sends mail.',
  calendar: 'Optional. Reads your events through your Claude account.',
  whatsapp: 'Linked to your phone with a QR code.',
  browser: 'Reads the pages you allow. Every click needs your yes.',
  mac: 'Records your screen when you ask.',
  siri: 'Ask from your iPhone or Watch.',
  voice: 'Answers and places phone calls for you.',
};

export const connectorNote = (name: string): string | undefined => (Object.hasOwn(NOTES, name) ? NOTES[name] : undefined);

export function connectorSections(list: ConnectorView[]): { title: string; rows: ConnectorView[] }[] {
  const named = new Set(GROUPS.flatMap(g => g.names));
  const sections = GROUPS.map(g => ({ title: g.title, rows: g.names.flatMap(n => list.filter(c => c.name === n)) }));
  sections.push({ title: 'More', rows: list.filter(c => !named.has(c.name)) });
  return sections.filter(s => s.rows.length);
}
