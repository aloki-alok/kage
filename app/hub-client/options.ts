import type { OptionRow } from '../../src/core/app-contract.ts';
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
