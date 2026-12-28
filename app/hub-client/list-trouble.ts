import type { Health } from './health.ts';
import { wentWrong } from './words.ts';

export type Troubles = Readonly<Record<string, string>>;
const CONNECTION = 'connection';

export const withTrouble = (was: Troubles, why: string, from: string = CONNECTION): Troubles => (was[from] === why ? was : { ...was, [from]: why });

export function withAnswer(was: Troubles, from: string): Troubles {
  if (!(from in was) && !(CONNECTION in was)) return was;
  return Object.fromEntries(Object.entries(was).filter(([name]) => name !== from && name !== CONNECTION));
}

export const firstTrouble = (troubles: Troubles): string | undefined => Object.values(troubles)[0];

export function listShows({ complete, heard, problem }: { complete: boolean; heard: boolean; problem: string | undefined }): 'ready' | 'failed' | 'loading' {
  if (complete) return 'ready';
  if (!problem) return 'loading';
  return heard ? 'ready' : 'failed';
}

function pauseEnd(until: number, now: number) {
  const time = new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const today = new Date(until).toDateString() === new Date(now).toDateString();
  return today ? time : `${new Date(until).toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

export function chatNotice({ health, trouble, now, name }: { health: Health | undefined; trouble: string | undefined; now: number; name: string }): string | undefined {
  if (health?.kind === 'ready' && health.pausedUntil && health.pausedUntil > now) return `Claude is overloaded or at its usage limit until ${pauseEnd(health.pausedUntil, now)}. ${name} picks up waiting work then. Send anything new after that.`;
  if (health?.kind === 'failed') return `${wentWrong(health.status)} What you see here may be out of date.`;
  return trouble && `${name} could not refresh this, so it may be out of date. It keeps trying.`;
}
