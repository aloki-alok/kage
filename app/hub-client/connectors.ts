import { sinceLabel } from './age-label.ts';
import { isObject, str } from './chat.ts';
import { getJson } from './fetch.ts';
import { sourceOf } from './sidebar.ts';
import { writeTo } from './write.ts';

export type ConnectorState = 'trouble' | 'waiting' | 'off' | 'unset' | 'on';
export type Can = 'connect' | 'link' | 'disconnect' | 'install';
export type ConnectorView = { name: string; title: string; state: ConnectorState; failed: number; heard?: number; problem?: string; can?: Can; step?: string; keys?: { key: string; label: string }[]; create?: string };

const ORDER: ConnectorState[] = ['trouble', 'waiting', 'off', 'unset', 'on'];
const SAME: Record<string, string> = { meetings: 'meeting' };
const TITLES: Record<string, string> = { browser: 'Chrome', voice: 'Voice calls', mac: 'Screen', screen: 'Screen' };

export const titleOf = (name: string) => TITLES[name] ?? sourceOf(name);

const rowsOf = (answer: unknown): Record<string, unknown>[] =>
  isObject(answer) && Array.isArray(answer.rows) ? answer.rows.filter((r): r is Record<string, unknown> => isObject(r) && str(r.name)) : [];

function keyFieldsOf(raw: unknown): { key: string; label: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const fields = raw.filter((f): f is { key: string; label: string } => isObject(f) && str(f.key) && str(f.label)).map(f => ({ key: f.key, label: f.label }));
  return fields.length ? fields : undefined;
}

const NOT_LISTENING = /could not listen/, OFFLINE = /fetch failed|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENETUNREACH|ENETDOWN|socket hang up/;
const BRIDGE_DOWN = 'Kage lost its link to WhatsApp, so messages do not arrive.';
const SETTINGS_FAULT: Record<string, RegExp> = { email: /^mail poll failed\b/, sms: /^sms\b.*\bfailed\b/ };
const SETTINGS_WORDS: Record<string, string> = { email: 'Kage cannot read its mailbox. Check the email settings here.', sms: 'A text could not be handled. Check the SMS settings here.' };

function plainFailure(name: string, line: string): string {
  if (NOT_LISTENING.test(line)) return 'Another program uses the port this needs. Change Local port here, or close that program.';
  if (name !== 'whatsapp' && OFFLINE.test(line)) return `Kage could not connect to ${titleOf(name)}. Check the internet connection where Kage runs.`;
  return SETTINGS_FAULT[name]?.test(line) ? SETTINGS_WORDS[name]! : `Something failed with ${titleOf(name)}. Kage's log has the full error.`;
}

function viewOf(name: string, setup: Record<string, unknown> | undefined, health: Record<string, unknown> | undefined): ConnectorView {
  const failed = typeof health?.failedLastHour === 'number' ? health.failedLastHour : 0;
  const heard = str(health?.lastHeardAt) ? Date.parse(String(health?.lastHeardAt)) : NaN;
  const lastFailure = str(health?.lastFailure) ? String(health?.lastFailure) : undefined;
  const hubTrouble = setup?.state === 'trouble' && str(setup.reason) ? String(setup.reason) : undefined;
  const stopped = health?.on === false && !failed;
  const set = hubTrouble ? 'trouble' : setup?.state === 'waiting' ? 'waiting' : setup?.state === 'unset' ? 'unset' : setup?.state === 'off' || stopped ? 'off' : 'on';
  const down = health?.bridgeDown === true;
  const state: ConnectorState = set === 'on' && (down || failed > 0 || lastFailure) ? 'trouble' : set;
  const problem = state !== 'trouble' ? undefined : hubTrouble ?? (down && name === 'whatsapp' ? BRIDGE_DOWN : lastFailure ? plainFailure(name, lastFailure) : down ? `Kage lost its link to ${titleOf(name)}.` : undefined);
  return {
    name, title: titleOf(name), state, failed,
    ...(!Number.isNaN(heard) && { heard }),
    ...(problem && { problem }),
    ...(setup?.can === 'connect' || setup?.can === 'link' || setup?.can === 'disconnect' || setup?.can === 'install' ? { can: setup.can } : {}),
    ...(typeof setup?.create === 'string' && setup.create.startsWith('https://') && { create: setup.create }),
    ...(typeof setup?.step === 'string' && setup.step.trim() ? { step: setup.step } : {}),
    ...(keyFieldsOf(setup?.keys) ? { keys: keyFieldsOf(setup?.keys)! } : {}),
  };
}

export function readConnectors(setupAnswer: unknown, healthAnswer: unknown): ConnectorView[] {
  const setup = new Map(rowsOf(setupAnswer).map(r => [String(r.name), r]));
  const health = new Map(rowsOf(healthAnswer).map(r => [SAME[String(r.name)] ?? String(r.name), r]));
  const names = [...new Set([...setup.keys(), ...health.keys()])];
  return names.map(n => viewOf(n, setup.get(n), health.get(n)))
    .filter(v => !(v.name === 'google' && (v.state === 'unset' || v.state === 'off') && !v.can))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.title.localeCompare(b.title));
}

export async function fetchConnectors(): Promise<ConnectorView[] | undefined> {
  const [setup, health] = await Promise.all([getJson('/api/connectors'), getJson('/api/health')]);
  if (setup.status !== 200 || health.status !== 200) return undefined;
  return readConnectors(setup.body, health.body);
}

const CONNECT_LABELS: Record<string, string> = { slack: 'Add to Slack', github: 'Set up GitHub', google: 'Sign in with Google', email: 'Sign in with Google', calendar: 'Sign in with Google', whatsapp: 'Link with a QR code' };

const GOOGLE_SOON = "Coming soon. Gmail and Calendar arrive with Kage's own Google sign-in";

export type RowEnd = { button: { label: string; action: Can } } | { word: string };

const WORDS: Record<ConnectorState, string> = { trouble: 'Having trouble', waiting: 'Not live yet', off: 'Off', unset: 'Not set up', on: 'On' };

export function rowEnd(c: Pick<ConnectorView, 'name' | 'state' | 'can' | 'keys'>): RowEnd {
  if (c.can && !(c.name === 'slack' && c.can === 'connect')) return { button: { label: c.can === 'link' && c.state !== 'unset' ? 'Link again' : c.can === 'disconnect' ? 'Disconnect' : c.can === 'install' ? 'Install on GitHub' : connectLabel(c.name), action: c.can } };
  if (c.keys?.length) return { word: 'Not set up' };
  return { word: stateWord(c.name, c.state, WORDS[c.state]) };
}

export const connectLabel = (name: string) => CONNECT_LABELS[name] ?? 'Connect';

export async function connectConnector(connector: string, token?: string): Promise<{ ok: true; url: string } | { ok: false; why: string }> {
  const got = await writeTo('/api/act/connect', { connector, ...(token !== undefined && { token }) });
  if (!got.ok) return got;
  const url = isObject(got.body) && typeof got.body.url === 'string' ? got.body.url : undefined;
  const unsupported = isObject(got.body) && typeof got.body.unsupported === 'string' ? got.body.unsupported : undefined;
  return url ? { ok: true, url } : { ok: false, why: unsupported ?? 'Kage did not send a sign-in address. Try again.' };
}

const REACH: Record<string, { on: string; off: string }> = {
  slack: { on: 'Messages arrive. Kage answers in the same thread.', off: 'Messages do not arrive yet. Kage will answer in the same thread.' },
  whatsapp: { on: 'Messages arrive. Kage answers in the same chat.', off: 'Messages do not arrive yet. Kage will answer in the same chat.' },
  voice: { on: 'Calls arrive. Kage answers out loud.', off: 'Calls do not arrive. Kage would answer out loud.' },
  sms: { on: 'Messages arrive. Kage answers by text.', off: 'Messages do not arrive yet. Kage will answer by text.' },
  siri: { on: 'Requests arrive. Kage answers in Siri.', off: 'Requests do not arrive yet. Kage will answer in Siri.' },
};

const USES: Record<string, string> = {
  google: 'Reads mail and calendar. Never sends.',
  github: 'Reads pull requests and answers when tagged.',
  browser: 'Works in the pages you allow. Sends or posts on its own only when you asked. Asks first before it pays, deletes or does something else it cannot undo.',
  mac: 'Records your screen when you ask.',
  screen: 'Records your screen when you ask.',
  jev: 'Checks if posts from agents you listed need a reply.',
  meeting: 'Writes notes from your meeting transcripts.',
};

const GROUPS: { title: string; names: string[] }[] = [
  { title: 'Where people reach Kage', names: Object.keys(REACH) },
  { title: 'What Kage can use', names: ['google', 'github', 'browser', 'mac', 'screen'] },
];

const ON_WORDS: Record<string, string> = { google: 'Signed in', github: 'Signed in', browser: 'Allowed', mac: 'Allowed', screen: 'Allowed' };

export const stateWord = (name: string, state: ConnectorState, said: string) => (name === 'google' && (state === 'off' || state === 'unset') ? 'Coming soon' : state === 'on' && Object.hasOwn(ON_WORDS, name) ? ON_WORDS[name]! : said);

export function connectorNote(name: string, state: ConnectorState): string | undefined {
  if (name === 'google' && state !== 'on' && state !== 'waiting') return GOOGLE_SOON;
  if (Object.hasOwn(REACH, name)) return REACH[name]![state === 'on' ? 'on' : 'off'];
  return Object.hasOwn(USES, name) ? USES[name] : undefined;
}

export function connectorSections(list: ConnectorView[]): { title: string; rows: ConnectorView[] }[] {
  const named = new Set([...GROUPS.flatMap(g => g.names), 'email', 'calendar']);
  const sections = GROUPS.map(g => ({ title: g.title, rows: g.names.flatMap(n => list.filter(c => c.name === n)) }));
  sections.push({ title: 'More', rows: list.filter(c => !named.has(c.name)) });
  return sections.filter(s => s.rows.length);
}

export function connectorCount(list: ConnectorView[]) {
  const shown = connectorSections(list).flatMap(s => s.rows);
  return { on: shown.filter(c => c.state === 'on').length, all: shown.length };
}

const NEED_LABELS: Record<string, string> = {
  telnyxApiKey: 'your Telnyx API key',
  twilioAuthToken: 'your Twilio auth token',
  'connectors.sms.from': 'the number Kage texts from',
  'connectors.sms.publicUrl': 'its public web address',
  'connectors.sms.accountSid': 'your Twilio account SID',
  'connectors.sms.telnyxPublicKey': 'the Telnyx public key',
  'connectors.email.address': 'the address people write to',
  'connectors.email.queue': 'the mail queue address',
  'connectors.email.ownerEmail': 'your own email address',
};

const needLabel = (key: string) => NEED_LABELS[key] ?? (key.split('.').at(-1) ?? key).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

function wordsOnly(text: string): string {
  return text.replace(/\s*(run )?kage (connector|tunnel|doctor|setup)[^\n]*/gi, '').replace(/\s+/g, ' ').replace(/[\s:]+$/, '').trim();
}

const FIRST_STEPS: Record<string, string> = {
  slack: 'Create a Slack app, then paste what it gives you.',
  whatsapp: 'Needs Docker and a few typed commands. The guide has each step.',
  voice: 'Lets a phone agent talk to Kage. Make a token and open the public address, then paste both into your agent.',
  siri: 'Lets you ask Kage from Siri. Make a token and open the address, then add both to your Shortcut.',
  meeting: 'Lets a note taker send its notes. Make a token and open the address, then paste both there.',
};

const DOCS = 'https://github.com/aloki-alok/kage/blob/main/docs/';
const GUIDES: Record<string, string> = {
  whatsapp: `${DOCS}settings.md#set-up-whatsapp`,
  voice: `${DOCS}settings.md#voice-and-calls`,
  siri: `${DOCS}siri.md`,
  meeting: `${DOCS}settings.md#voice-and-calls`,
  sms: `${DOCS}settings.md#sms`,
  email: `${DOCS}settings.md#email`,
};
export const guideFor = (name: string): string | undefined => (Object.hasOwn(GUIDES, name) ? GUIDES[name] : undefined);
export const CALLS_GUIDE = `${DOCS}settings.md#voice-and-calls`;

export function recentLine(c: Pick<ConnectorView, 'state' | 'failed' | 'heard'>, now: number): string | undefined {
  const failed = c.state === 'trouble' && c.failed > 0 && `Failed ${c.failed === 1 ? 'once' : `${c.failed} times`} in the last hour.`;
  return [failed, c.heard !== undefined && `Last activity ${sinceLabel(c.heard, now)}.`].filter(Boolean).join(' ') || undefined;
}

export function stillConnecting(list: ConnectorView[], name: string): boolean {
  const state = list.find(c => c.name === name)?.state;
  return state !== 'on' && state !== 'waiting';
}

export function guidanceOf(c: Pick<ConnectorView, 'name' | 'state' | 'step' | 'problem' | 'create' | 'can'>): string | undefined {
  if (c.problem) return wordsOnly(c.problem);
  if (c.name === 'slack' && c.state === 'unset' && c.can === 'connect') return undefined;
  if (c.name === 'slack' && c.state === 'unset' && c.create) return 'Two short steps in Slack, and one paste here.';
  if (c.state === 'unset' && Object.hasOwn(FIRST_STEPS, c.name)) return FIRST_STEPS[c.name];
  const step = c.step?.trim();
  if (!step) return undefined;
  const needs = /^needs (.+): run kage connector on \w+ in a terminal to be asked/.exec(step);
  if (needs) {
    const labels = needs[1]!.split(/, | and /).map(s => needLabel(s.trim()));
    const list = labels.length > 1 ? `${labels.slice(0, -1).join(', ')}, and ${labels.at(-1)}` : labels[0];
    return `Needs ${list}.`;
  }
  if (/^run kage connector on \w+ to turn it back on$/.test(step)) return 'It is off. Turn it back on when you are ready.';
  if (step === 'run kage connector on github') return 'Create the GitHub app once. Kage opens GitHub for you and saves its keys itself.';
  if (step === 'run kage connector on browser') return 'Pair the Chrome extension once. Kage prepares it for you.';
  return /kage (connector|tunnel|doctor|setup)\b/.test(step) ? wordsOnly(step) : step;
}

export async function disconnectConnector(connector: string): Promise<{ ok: true } | { ok: false; why: string }> {
  const got = await writeTo('/api/act/disconnect', { connector });
  return got.ok ? { ok: true } : got;
}

const LOSES: Record<string, string> = {
  github: 'Kage deletes the keys of its GitHub app, so tags on GitHub stop reaching it. To connect again you set up a new app. The old app stays on GitHub until you delete it there.',
  google: 'Kage forgets this sign-in, so it can no longer read your mail or calendar, and work that reads them stops. The grant stays in your Google account until you remove it at myaccount.google.com/permissions.',
  browser: 'Kage forgets this pairing, so it can no longer use your Chrome. The extension stays in Chrome until you remove it there.',
};

export const disconnectAsk = (c: Pick<ConnectorView, 'name' | 'title'>) => ({ title: `Disconnect ${c.title}?`, lose: LOSES[c.name] ?? `Work that uses ${c.title} stops until you connect it again.` });
