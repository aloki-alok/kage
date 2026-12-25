import { MODELS, type OptionRow } from '../../src/core/app-contract.ts';
import { writeTo } from './write.ts';

export type { OptionRow };

const KINDS: readonly string[] = ['switch', 'number', 'text', 'choice', 'list', 'secret', 'made'] satisfies OptionRow['kind'][];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRow = (v: unknown): v is OptionRow => isObject(v) && typeof v.key === 'string' && typeof v.group === 'string' && typeof v.label === 'string' && typeof v.kind === 'string' && KINDS.includes(v.kind);

export const readOptions = (raw: unknown): OptionRow[] => (Array.isArray(raw) ? raw.filter(isRow) : []);

export const startingValue = (o: OptionRow): string => String(o.value ?? (o.kind === 'choice' ? o.fallback : undefined) ?? '');

export async function saveOption(key: string, value: string | boolean): Promise<{ ok: true; text: string; made?: string } | { ok: false; why: string }> {
  const got = await writeTo('/api/act/option-set', { key, value });
  if (!got.ok) return got;
  const body = isObject(got.body) ? got.body : {};
  return { ok: true, text: typeof body.text === 'string' ? body.text : 'Saved.', ...(typeof body.made === 'string' && { made: body.made }) };
}

const MONEY = /Usd$/;
const TECHNICAL = new Set(['harness.cwd', 'harness.leanSessions', 'harness.jobModel', 'harness.jobLaneDefault', 'report.redact', 'claudeToken', 'autoUpdate', 'slack.transport', 'connectors.email.region', 'connectors.voice.model', 'connectors.whatsapp.model', 'connectors.whatsapp.wahaUrl']);

export const isRare = (o: OptionRow) => (o.kind === 'number' ? !MONEY.test(o.key) : TECHNICAL.has(o.key));

const TUNING = /\.(port|hookPort|leanSessions|rotateTokens|jobLaneDefault|jobFreshEvery|incidentsPerHour|turnStallMinutes)$/;

export const isUntouchedTuning = (o: OptionRow) => TUNING.test(o.key) && (o.value === undefined || o.value === o.fallback);

const UNITS: readonly [RegExp, string][] = [[MONEY, '$ a day'], [/(Minutes|^harness\.idleMinutes)$/, 'min'], [/Seconds$/, 's'], [/Hours$/, 'hours'], [/(perHour|PerHour)$/, 'an hour'], [/perMinute$/, 'a minute'], [/PerDay$/, 'a day'], [/FreshEvery$/, 'runs'], [/Tokens$/, 'tokens']];

export const unitOf = (key: string) => UNITS.find(([ends]) => ends.test(key))?.[1];

const EMPTY: Record<string, string> = { 'harness.cwd': 'Home folder', 'harness.jobModel': 'Usual model', 'connectors.voice.model': 'Same as chats', 'connectors.github.accounts': 'Only yours', 'connectors.sms.accountSid': 'AC…', 'connectors.browser.block': 'bank.example.com', 'report.redact': 'One a line' };

const CHOICE_WORDS: Record<string, string> = { auto: 'Automatic', socket: 'Direct connection', http: 'Web address', telnyx: 'Telnyx', twilio: 'Twilio', teammates: 'Teammates only', true: 'Everyone', false: 'Nobody', haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };

export type Choice = { value: string; label: string };
const named = (value: string): Choice => ({ value, label: CHOICE_WORDS[value] ?? value });
const keeping = (choices: Choice[], saved: string) => (choices.some(c => c.value === saved) ? choices : [...choices, named(saved)]);

export const modelChoices = (saved: string) => keeping(MODELS.map(named), saved);

export function choicesOf(o: OptionRow): Choice[] | undefined {
  if (!o.choices) return undefined;
  const none = o.kind === 'text' ? [{ value: '', label: emptyMeans(o) }] : [];
  return keeping([...none, ...o.choices.map(named)], startingValue(o));
}

const KEEP_WARM = [2, 10, 60];
export const keepWarmChoices = (saved: number): Choice[] => [...new Set([...KEEP_WARM, saved])].sort((a, b) => a - b).map(min => ({ value: String(min), label: min === 60 ? '1 hour' : `${min} min` }));

export const emptyMeans = (o: OptionRow) => (MONEY.test(o.key) ? 'No limit' : EMPTY[o.key] ?? String(o.fallback ?? 'Not set'));
