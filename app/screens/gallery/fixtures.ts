import { optionRows } from '../../../src/core/app-contract.ts';
import { TALK_DEFAULTS, type ChatEntry } from '../../../src/core/app-contract.ts';
import type { ConnectorView } from '../../hub-client/connectors.ts';
import type { Runner } from '../../hub-client/health.ts';
import type { SettingsView } from '../../hub-client/settings.ts';
import { MAIN_ROW, type JobInfo, type KageletBrief, type SideRow, type Sidebar } from '../../hub-client/sidebar.ts';
import type { SettingsState } from '../useSettings.ts';

const MIN = 60_000, HOUR = 60 * MIN;
const now = Date.now();
const nothing = async () => undefined;

export const name60 = 'Alexandria Montgomery-Okonkwo, platform and billing on-call';
export const title60 = 'Check why the nightly invoice export skipped three customers';

export function settingsState(view: SettingsView, loaded = { loaded: true, loadFailed: false }): SettingsState {
  return { view, ...loaded, saving: false, savedNote: undefined, why: undefined, change: async () => true, forget: nothing, retry: nothing };
}

const galleryOptions = optionRows({ config: { version: 1, connectors: { sms: { from: '+14155550100', perHour: 12 }, browser: { block: ['bank.example.com', '1password.com'] } } }, secrets: { voiceToken: 'x', slack: { bot: 'x', user: 'x', app: 'x' } } });

export const fullSettings: SettingsView = {
  ownerName: name60,
  phone: '+1 555',
  channel: 'app',
  kageName: 'kage',
  notifications: true,
  gmailWatch: true,
  talk: { on: true, voice: 'aiden', host: 'my-pc', language: '', ...TALK_DEFAULTS },
  signedIn: true,
  fresh: false,
  facts: [
    { key: 'team', label: 'Team', value: 'Platform, billing and the on-call rotation for the dialer in US East', source: 'From a Slack thread in #eng-platform' },
    { key: 'tz', label: 'Time zone', value: 'Europe/Lisbon', source: 'From your calendar' },
    { key: 'style', label: 'How you like replies', value: 'Short, with the fix first', source: 'From a chat on this Mac' },
  ],
  away: { on: true, until: now + 26 * HOUR },
  calls: false,
  waiting: ['channel', 'kageName'],
  options: galleryOptions,
};

export const newSettings: SettingsView = { phone: '', calls: false, homeUnset: true, channel: 'slack', kageName: 'kage', notifications: false, gmailWatch: false, talk: { on: true, voice: 'mac', host: '', language: '', ...TALK_DEFAULTS }, signedIn: null, fresh: true, facts: [], away: { on: false }, waiting: [], options: [] };

export const failingRunner: Runner = { state: 'failing', via: 'sdk', since: now - 3 * HOUR, at: now - 4 * MIN, cause: 'signed-out', fix: 'Claude Code is signed out. Open Settings, then Kage, and press Sign in to Claude. Then send the message again.' };
export const uncheckedRunner: Runner = { state: 'unchecked', via: 'sdk' };

export const connectorList: ConnectorView[] = [
  { name: 'slack', title: 'Slack', state: 'on', failed: 0, heard: now - 2 * MIN, can: 'disconnect' },
  { name: 'whatsapp', title: 'WhatsApp', state: 'trouble', failed: 14, heard: now - 5 * HOUR, problem: 'The linked phone has been offline for 5 hours, so messages stop at WhatsApp.', can: 'link' },
  { name: 'voice', title: 'Voice calls', state: 'unset', failed: 0, keys: [{ key: 'telnyxApiKey', label: 'Telnyx API key for calls to and from your support line' }] },
  { name: 'sms', title: 'SMS', state: 'off', failed: 0, can: 'connect' },
  { name: 'google', title: 'Google', state: 'on', failed: 0, heard: now - 40 * MIN },
  { name: 'github', title: 'GitHub', state: 'unset', failed: 0, can: 'connect' },
  { name: 'browser', title: 'Chrome', state: 'on', failed: 0, can: 'disconnect' },
  { name: 'linear', title: 'Linear workspace for the platform, billing and dialer teams', state: 'trouble', failed: 3, problem: 'Linear refused the token: it was revoked on Monday.', can: 'connect' },
];

const row = (r: Partial<SideRow> & Pick<SideRow, 'key' | 'title'>): SideRow => ({ kind: 'chat', mark: 'idle', meta: '', connector: 'mac', ...r });

const job: JobInfo = { kind: 'job', id: 'j1', place: 'Slack #eng-platform, in the incidents thread for the US East dialer', when: 'Every weekday at 9:00', next: now + 18 * HOUR, model: 'claude-sonnet-5-5', trigger: 'When a P0 opens in PagerDuty', blocked: ['Bash(git push)', 'mcp__stripe__create_refund'], prompt: 'List every open incident, who owns it and what changed since yesterday. Post it in #eng-platform and tag the owner of anything older than two days.', paused: false };

const kagelet: KageletBrief = { kind: 'kagelet', name: 'invoice-watch', state: 'broken', error: 'its file names a tool that no longer exists: mcp__billing__export_v1', cron: '0 6 * * *', tools: ['Read', 'Grep', 'mcp__billing__export', 'mcp__slack__post'], costToday: 0.42, avg7: 1.37, summary: 'Three customers had no region and were left out of the export on Tuesday.', needs: 'Approve the fix to default an empty region to the billing country', why: 'You asked for it after the export skipped customers in November.', model: 'claude-haiku-5-5' };

export const chatRow = row({ key: 'c1', title: title60, place: 'Chat on this Mac', at: now - 50 * MIN, preview: 'I opened a pull request that defaults an empty region to the billing country.' });
export const jobRow = row({ kind: 'job', key: 'j1', title: 'Morning digest of open incidents for the platform and billing team', mark: 'sched', info: job, connector: 'slack' });
export const kageletRow = row({ kind: 'kagelet', key: 'k1', title: 'invoice-watch', mark: 'failed', info: kagelet });

export const sidebar: Sidebar = {
  pinned: MAIN_ROW,
  needs: [row({ kind: 'needs', key: 's1', title: 'Can someone look at the staging deploy? It has been red since the migration', mark: 'needs', place: '#eng-platform', at: now - 20 * MIN, connector: 'slack' })],
  chats: [{ title: 'Mac', rows: [chatRow, row({ key: 'c2', title: 'Draft the Q1 hiring plan from the notes', at: now - 26 * HOUR })] }, { title: 'Slack', rows: [row({ key: 's1', title: 'Refund for order 88213 came back twice', connector: 'slack', place: '#support', at: now - 2 * MIN })] }],
  known: [],
  jobs: [jobRow],
  kagelets: [kageletRow],
  connectors: [row({ kind: 'connector', key: 'whatsapp', title: 'WhatsApp', mark: 'failed', meta: 'trouble', connector: 'whatsapp' })],
  archived: [],
  handled: [],
};

export const chatEntries: ChatEntry[] = [
  { kind: 'asked', at: now - 55 * MIN, text: title60 },
  { kind: 'step', at: now - 54 * MIN, id: 'a', tool: 'Read', title: 'Read src/billing/export.ts', detail: '' },
  { kind: 'result', at: now - 54 * MIN, of: 'a', text: 'ok', failed: false, images: 0 },
  { kind: 'step', at: now - 53 * MIN, id: 'b', tool: 'Bash', title: 'Ran npm test -- billing/export.test.ts', detail: '' },
  { kind: 'result', at: now - 53 * MIN, of: 'b', text: 'not ok 3 - export skips customers with a null region', failed: true, images: 0 },
  { kind: 'step', at: now - 52 * MIN, id: 'c', tool: 'Edit', title: 'Edited src/billing/export.ts', detail: '' },
  { kind: 'result', at: now - 52 * MIN, of: 'c', text: 'ok', failed: false, images: 0 },
  { kind: 'reply', at: now - 50 * MIN, text: 'The export drops every customer whose region is empty. I opened https://github.com/acme/billing/pull/412 to default it to the billing country.' },
  { kind: 'sent', at: now - 50 * MIN, id: 'f1', name: 'invoice-export-skipped-customers-2026-12-15-region-null.csv' },
];

export const qr = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><rect width="21" height="21" fill="#fff"/>${Array.from({ length: 441 }, (_, i) => ((i * 7919) % 13 < 6 ? `<rect x="${i % 21}" y="${Math.floor(i / 21)}" width="1" height="1"/>` : '')).join('')}</svg>`)}`;
