import { TALK_DEFAULTS, TALK_VOICES, type TalkVoice } from '../../src/core/app-contract.ts';
import { getJson } from './fetch.ts';
import { isUntouchedTuning, readOptions, type OptionRow } from './options.ts';
import { writeTo, type Wrote } from './write.ts';

export type Fact = { key: string; label: string; value: string; source: string };
const CHANNEL_NAMES = { app: 'This app', slack: 'Slack DM', whatsapp: 'WhatsApp' } as const;
export type Channel = keyof typeof CHANNEL_NAMES;
export const channelName = (channel: Channel): string => CHANNEL_NAMES[channel];
export const channelsFor = (now: Channel) => (['app', 'slack', ...(now === 'whatsapp' ? [now] : [])] as const).map(value => ({ value, label: channelName(value) }));
export type SettingsView = {
  ownerName?: string;
  homeUnset?: boolean;
  phone: string;
  channel: Channel;
  kageName: string;
  notifications: boolean;
  gmailWatch: boolean;
  signedIn: boolean | null;
  fresh: boolean;
  facts: Fact[];
  talk: { on: boolean; needsMac?: boolean; voice: TalkVoice; host: string; language: string; folder: string; model: string; perHour: number; keepWarm: number };
  away: { on: boolean; until?: number };
  calls: boolean;
  waiting: string[];
  options: OptionRow[];
};
export type SettingsPatch = Partial<{ name: string; phone: string; channel: Channel; notifications: boolean; kageName: string; gmailWatch: boolean; talkOn: boolean; talkVoice: TalkVoice; talkHost: string; talkLanguage: string; talkFolder: string; talkModel: string; talkPerHour: number; talkKeepWarm: number }>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const OWN_FIELDS = ['name', 'phone'];

function factOf(row: unknown): Fact[] {
  if (!isObject(row)) return [];
  const { key, label, value, source } = row;
  if (typeof key !== 'string' || OWN_FIELDS.includes(key) || typeof label !== 'string' || typeof value !== 'string') return [];
  return [{ key, label, value, source: typeof source === 'string' ? source : '' }];
}

function talkOf(raw: unknown): SettingsView['talk'] {
  const t = isObject(raw) ? raw : undefined;
  return { on: t !== undefined && t.on !== false, ...(t?.needsMac === true && { needsMac: true }), voice: TALK_VOICES.find(v => v === t?.voice) ?? 'mac', host: str(t?.host) ?? '', language: str(t?.language) ?? '', folder: str(t?.folder) ?? TALK_DEFAULTS.folder, model: str(t?.model) ?? TALK_DEFAULTS.model, perHour: num(t?.perHour) ?? TALK_DEFAULTS.perHour, keepWarm: num(t?.keepWarm) ?? TALK_DEFAULTS.keepWarm };
}

export function readSettings(body: unknown): SettingsView {
  const b = isObject(body) ? body : {};
  const owner = isObject(b.owner) ? b.owner : {};
  const claude = isObject(b.claude) ? b.claude : {};
  const name = str(owner.name);
  return {
    ...(name && { ownerName: name }),
    phone: str(owner.phone) ?? '',
    ...(owner.channel == null && { homeUnset: true }),
    channel: owner.channel === 'app' || owner.channel === 'whatsapp' ? owner.channel : 'slack',
    kageName: str(isObject(b.kage) ? b.kage.name : undefined) ?? 'kage',
    notifications: b.notifications !== false,
    gmailWatch: b.gmailWatch === true,
    signedIn: typeof claude.signedIn === 'boolean' ? claude.signedIn : null,
    fresh: b.fresh === true,
    talk: talkOf(b.talk),
    facts: Array.isArray(b.profile) ? b.profile.flatMap(factOf) : [],
    away: isObject(b.away) && b.away.on === true ? { on: true, ...(typeof b.away.until === 'number' ? { until: b.away.until } : {}) } : { on: false },
    calls: b.calls === true,
    waiting: Array.isArray(b.waiting) ? b.waiting.filter((x): x is string => typeof x === 'string') : [],
    options: readOptions(b.options).filter(o => !isUntouchedTuning(o)),
  };
}

export async function fetchSettings(): Promise<SettingsView | undefined> {
  const got = await getJson('/api/settings');
  return got.status === 200 ? readSettings(got.body) : undefined;
}

export const saveSetting = (patch: SettingsPatch): Promise<Wrote<{ body: unknown }>> => writeTo('/api/settings', patch);
export const forgetFact = (key: string): Promise<Wrote> => writeTo('/api/act/profile', { action: 'forget', key });

export const e164 = (typed: string) => typed.trim().replace(/[^\d+]/g, '');

const NEW_WORDS: Record<string, string> = { channel: 'the new place for questions', notifications: 'the new alert setting', gmailWatch: 'the new mail setting', name: 'your new name', phone: 'your new phone number', kageName: 'its new name' };

export function waitingLine(fields: readonly string[], who: string): string | undefined {
  const words = fields.map(f => (Object.hasOwn(NEW_WORDS, f) ? NEW_WORDS[f]! : `“${f}”`)), last = words.at(-1);
  if (!last) return undefined;
  return `${who} starts using ${words.length > 1 ? `${words.slice(0, -1).join(', ')} and ` : ''}${last} once it finishes its current work.`;
}
