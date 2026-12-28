import type { Sidebar, SideRow } from '../hub-client/sidebar.ts';

type Cards = { full: { length: number }; done: { length: number }; lost: { length: number } };
type Chat<T> = { loaded: boolean; items: number; cards: Cards; sending: boolean; text: T };

export const hasCards = ({ full, done, lost }: Cards) => full.length > 0 || done.length > 0 || lost.length > 0;

export const quietLine = <T,>({ loaded, items, cards, sending, text }: Chat<T>) => (loaded && !items && !sending && !hasCards(cards) ? text : undefined);

const REST_MS = 30 * 60_000;
type Rest = { loaded: boolean; last: number; seen: number; now: number; busy: boolean };

export const atRest = ({ loaded, last, seen, now, busy }: Rest) => loaded && !busy && last <= seen && now - last >= REST_MS;

type Standing = { sidebar: Sidebar; runnerFix: string | undefined; notice: string | undefined };

export const homeHeldBy = ({ sidebar, runnerFix, notice }: Standing) => Boolean(runnerFix || notice)
  || sidebar.chats.some(g => g.rows.some(r => r.mark === 'queued' || r.mark === 'held'))
  || [...sidebar.jobs, ...sidebar.kagelets].some(r => r.mark === 'failed');

export const jobNow = (sidebar: Sidebar): SideRow | undefined => sidebar.chats.flatMap(g => g.rows).filter(r => r.kind === 'chat' && r.mark === 'work').sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
