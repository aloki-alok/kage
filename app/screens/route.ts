import { MAIN_ROW, rowId } from '../hub-client/sidebar.ts';
import type { Section } from './Settings.tsx';

export type Place = { at: 'chat'; id: string } | { at: 'connectors' } | { at: 'settings'; section: Section };
export type Route = Place | { at: 'new' };
export type Shown = { here: Route; behind: Place };
type Past = { readonly state: unknown; pushState: (state: unknown, unused: string) => void; replaceState: (state: unknown, unused: string) => void; back: () => void };

const SECTIONS: Record<Section, true> = { you: true, kage: true, work: true, alerts: true, voice: true, phone: true, look: true };
export const MAIN: Place = { at: 'chat', id: rowId(MAIN_ROW) };

const isSection = (value: unknown): value is Section => typeof value === 'string' && Object.hasOwn(SECTIONS, value);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export const toEntry = (route: Route) => ({ kage: route });

export function fromEntry(state: unknown): Route {
  const route = isObject(state) ? state.kage : undefined;
  if (!isObject(route)) return MAIN;
  if (route.at === 'new' || route.at === 'connectors') return { at: route.at };
  if (route.at === 'settings' && isSection(route.section)) return { at: 'settings', section: route.section };
  return route.at === 'chat' && typeof route.id === 'string' && route.id ? { at: 'chat', id: route.id } : MAIN;
}

const same = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b);

export function createRoutes(past: Past) {
  let now: Shown = { here: MAIN, behind: MAIN }, leaving = false;
  const watchers = new Set<(now: Shown) => void>();
  past.replaceState(toEntry(MAIN), '');

  function show(here: Route) {
    now = { here, behind: here.at === 'new' ? now.behind : here };
    for (const heard of watchers) heard(now);
  }
  function replace(next: Route) {
    past.replaceState(toEntry(next), '');
    show(next);
  }
  function go(next: Route) {
    if (same(next, now.here)) return;
    if (now.here.at === 'new') return replace(next);
    past.pushState(toEntry(next), '');
    show(next);
  }
  function leave() {
    if (now.here.at !== 'new' || leaving) return;
    leaving = true;
    past.back();
  }
  function popped(state: unknown) {
    leaving = false;
    show(fromEntry(state));
    return now.here;
  }
  const watch = (heard: (now: Shown) => void) => {
    watchers.add(heard);
    heard(now);
    return () => { watchers.delete(heard); };
  };
  return { now: () => now, go, replace, leave, popped, watch };
}
