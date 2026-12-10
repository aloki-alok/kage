import { getJson } from './fetch.ts';
import { writeTo, type Wrote } from './write.ts';

export type Fact = { id: string; label: string; value: string; source: string };
export type SettingsView = {
  profile: { name: string; phone: string; phoneFrom?: string; color?: string };
  kageName: string;
  channel: 'app' | 'slack';
  facts: Fact[];
  model: string;
  sessions: number;
  idleMinutes: number;
  sandbox: 'false' | 'teammates' | 'true';
  telemetry: boolean;
};
export type SettingsPatch = Partial<{ name: string; phone: string; color: string; kageName: string; channel: 'app' | 'slack'; notifications: boolean; model: string; sessions: number; idleMinutes: number; sandbox: string; telemetry: boolean }>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const SANDBOX = ['false', 'teammates', 'true'] as const;

function factOf(row: unknown): Fact[] {
  if (!isObject(row) || typeof row.id !== 'string' || typeof row.label !== 'string' || typeof row.value !== 'string') return [];
  return [{ id: row.id, label: row.label, value: row.value, source: str(row.source) }];
}

export function readSettings(body: unknown): SettingsView {
  const b = isObject(body) ? body : {};
  const p = isObject(b.owner) ? b.owner : isObject(b.profile) ? b.profile : {};
  const sandbox = SANDBOX.find(s => s === String(b.sandbox)) ?? 'teammates';
  return {
    profile: { name: str(p.name), phone: str(p.phone), ...(str(p.phoneFrom) && { phoneFrom: str(p.phoneFrom) }), ...(str(p.color) && { color: str(p.color) }) },
    kageName: str(b.kageName, 'kage'),
    channel: p.channel === 'slack' ? 'slack' : 'app',
    facts: Array.isArray(b.facts) ? b.facts.flatMap(factOf) : [],
    model: str(b.model, 'default'),
    sessions: typeof b.sessions === 'number' ? b.sessions : 2,
    idleMinutes: typeof b.idleMinutes === 'number' ? b.idleMinutes : 30,
    sandbox,
    telemetry: b.telemetry === true,
  };
}

export async function fetchSettings(): Promise<SettingsView | undefined> {
  const got = await getJson('/api/settings');
  return got.status === 200 ? readSettings(got.body) : undefined;
}

export const saveSetting = (patch: SettingsPatch): Promise<Wrote> => writeTo('/api/settings', patch);
export const forgetFact = (id: string): Promise<Wrote> => writeTo('/api/settings', { forget: id });
