import { getJson } from './fetch.ts';
import { writeTo, type Wrote } from './write.ts';

export type Fact = { key: string; label: string; value: string; source: string };
export type Channel = 'app' | 'slack';
export type TalkSpeed = 'fast' | 'smart';
export type TalkVoice = 'mac' | 'aiden' | 'ryan';
export type SettingsView = {
  ownerName?: string;
  homeUnset?: boolean;
  phone: string;
  channel: Channel;
  kageName: string;
  notifications: boolean;
  gmailWatch: boolean;
  signedIn: boolean | null;
  facts: Fact[];
  talk: { on: boolean; voice: TalkVoice; host: string; speed: TalkSpeed };
  away: { on: boolean; until?: number };
  waiting: string[];
};
export type SettingsPatch = Partial<{ name: string; phone: string; channel: Channel; notifications: boolean; kageName: string; gmailWatch: boolean; talkOn: boolean; talkVoice: TalkVoice; talkHost: string; talkSpeed: TalkSpeed }>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
const OWN_FIELDS = ['name', 'phone'];

function factOf(row: unknown): Fact[] {
  if (!isObject(row)) return [];
  const { key, label, value, source } = row;
  if (typeof key !== 'string' || OWN_FIELDS.includes(key) || typeof label !== 'string' || typeof value !== 'string') return [];
  return [{ key, label, value, source: typeof source === 'string' ? source : '' }];
}

function talkOf(raw: unknown): SettingsView['talk'] {
  const t = isObject(raw) ? raw : undefined;
  return { on: t !== undefined && t.on !== false, voice: t?.voice === 'aiden' || t?.voice === 'ryan' ? t.voice : 'mac', host: str(t?.host) ?? '', speed: t?.speed === 'smart' ? 'smart' : 'fast' };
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
    channel: owner.channel === 'app' ? 'app' : 'slack',
    kageName: str(isObject(b.kage) ? b.kage.name : undefined) ?? 'kage',
    notifications: b.notifications !== false,
    gmailWatch: b.gmailWatch === true,
    signedIn: typeof claude.signedIn === 'boolean' ? claude.signedIn : null,
    talk: talkOf(b.talk),
    facts: Array.isArray(b.profile) ? b.profile.flatMap(factOf) : [],
    away: isObject(b.away) && b.away.on === true ? { on: true, ...(typeof b.away.until === 'number' ? { until: b.away.until } : {}) } : { on: false },
    waiting: Array.isArray(b.waiting) ? b.waiting.filter((x): x is string => typeof x === 'string') : [],
  };
}

export async function fetchSettings(): Promise<SettingsView | undefined> {
  const got = await getJson('/api/settings');
  return got.status === 200 ? readSettings(got.body) : undefined;
}

export const saveSetting = (patch: SettingsPatch): Promise<Wrote<{ body: unknown }>> => writeTo('/api/settings', patch);
export const forgetFact = (key: string): Promise<Wrote> => writeTo('/api/act/profile', { action: 'forget', key });

export const e164 = (typed: string) => typed.trim().replace(/[^\d+]/g, '');
