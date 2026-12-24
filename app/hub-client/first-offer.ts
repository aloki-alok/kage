import type { ComputerFacts } from '../../src/core/app-contract.ts';
import { isObject } from './chat.ts';
import { getJson } from './fetch.ts';

export type FirstOffer = { line: string; note: string; task?: string };

const GB = 1e9;
const LITTLE_SPACE = 25 * GB;
const LITTLE_SHARE = 0.1;
const LONG_WITHOUT_RESTART = 14;

function lowDisk({ freeBytes, totalBytes }: ComputerFacts): number | undefined {
  if (freeBytes === undefined || !totalBytes) return undefined;
  const share = freeBytes / totalBytes;
  return share < LITTLE_SHARE || (freeBytes < LITTLE_SPACE && share < 0.5) ? freeBytes : undefined;
}

export function firstOffer(facts: ComputerFacts = {}): FirstOffer {
  const free = lowDisk(facts);
  if (free !== undefined) {
    const left = free < GB ? 'less than 1 GB' : `${Math.floor(free / GB)} GB`;
    return { line: `You have ${left} left on this computer.`, note: 'I can find what is taking the space.', task: 'Find what is filling my disk. Delete nothing.' };
  }
  if ((facts.upDays ?? 0) >= LONG_WITHOUT_RESTART) {
    return { line: `You last restarted this computer ${facts.upDays} days ago.`, note: 'I can check what has been running since then.', task: 'Find what is slowing this computer down. Change nothing.' };
  }
  return { line: 'What do you keep putting off?', note: 'Give me one small job and I will start now.' };
}

const READ_MS = 1000;

export const offerTaken = ({ shownAt, now, held }: { shownAt: number | undefined; now: number; held: boolean }) => !held && shownAt !== undefined && now - shownAt >= READ_MS;

const size = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined);

export function readFacts(status: number, body: unknown): ComputerFacts {
  if (status !== 200 || !isObject(body)) return {};
  const freeBytes = size(body.freeBytes), totalBytes = size(body.totalBytes), upDays = size(body.upDays);
  return { ...(freeBytes !== undefined && { freeBytes }), ...(totalBytes !== undefined && { totalBytes }), ...(upDays !== undefined && { upDays }) };
}

export async function fetchFacts(): Promise<ComputerFacts> {
  const got = await getJson('/api/facts');
  return got.status === 'closed' ? {} : readFacts(got.status, got.body);
}
