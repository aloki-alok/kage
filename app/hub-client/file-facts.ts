import type { FileFacts } from '../../src/core/app-contract.ts';

export type Facts = Record<string, FileFacts>;

const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const side = (v: unknown): v is number => count(v) && v > 0;

function readOne(raw: unknown): FileFacts | undefined {
  if (typeof raw !== 'object' || raw === null || !('size' in raw) || !count(raw.size)) return undefined;
  const width = 'width' in raw ? raw.width : undefined, height = 'height' in raw ? raw.height : undefined;
  return side(width) && side(height) ? { size: raw.size, width, height } : { size: raw.size };
}

export function readFacts(raw: unknown): Facts {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).flatMap(([ref, facts]) => { const one = readOne(facts); return one ? [[ref, one]] : []; }));
}

export function joinFacts(a: Facts | undefined, b: Facts | undefined): Facts | undefined {
  return a || b ? { ...a, ...b } : undefined;
}

export const withFacts = (facts: Facts | undefined): { files?: Facts } => (facts && Object.keys(facts).length ? { files: facts } : {});
