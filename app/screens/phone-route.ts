import { MAIN_ROW, rowId } from '../hub-client/sidebar.ts';
import { isSection, type Section } from './settings-sections.ts';

export type Tab = 'kage' | 'chats' | 'needs' | 'settings';
export type Page = { at: 'chat'; id: string } | { at: 'connectors' } | { at: 'settings'; section: Section };
export type Spot = { tab: Tab; stack: readonly Page[] };
export type Move = 'push' | 'pop' | 'none';
export type PhoneNow = { spot: Spot; move: Move };
type Past = { readonly state: unknown; pushState: (state: unknown, unused: string) => void; replaceState: (state: unknown, unused: string) => void; back: () => void };

const START: Spot = { tab: 'kage', stack: [] };
const TABS: Record<Tab, true> = { kage: true, chats: true, needs: true, settings: true };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isTab = (value: unknown): value is Tab => typeof value === 'string' && Object.hasOwn(TABS, value);
const isPage = (value: unknown): value is Page => isObject(value) && (value.at === 'connectors' || (value.at === 'settings' && isSection(value.section)) || (value.at === 'chat' && typeof value.id === 'string' && value.id !== ''));
const toEntry = (spot: Spot) => ({ kagePhone: spot });
const same = (a: Page | undefined, b: Page) => JSON.stringify(a) === JSON.stringify(b);

function fromEntry(state: unknown): Spot {
  const spot = isObject(state) ? state.kagePhone : undefined;
  if (!isObject(spot) || !isTab(spot.tab) || !Array.isArray(spot.stack) || !spot.stack.every(isPage)) return START;
  return { tab: spot.tab, stack: spot.stack };
}

function landing(past: Past, link: string | undefined): Spot {
  if (link === undefined) {
    const kept = fromEntry(past.state);
    past.replaceState(toEntry(kept), '');
    return kept;
  }
  if (link === rowId(MAIN_ROW)) {
    past.replaceState(toEntry(START), '');
    return START;
  }
  const list: Spot = { tab: 'chats', stack: [] }, chat: Spot = { tab: 'chats', stack: [{ at: 'chat', id: link }] };
  past.replaceState(toEntry(list), '');
  past.pushState(toEntry(chat), '');
  return chat;
}

function history(past: Past, link: string | undefined) {
  let now: PhoneNow = { spot: landing(past, link), move: 'none' }, coming = 0;
  const watchers = new Set<(now: PhoneNow) => void>(), waiting: (() => void)[] = [];
  const show = (spot: Spot, move: Move) => {
    now = { spot, move };
    for (const heard of watchers) heard(now);
  };
  return {
    now: () => now,
    show,
    back() { coming++; past.back(); },
    later(act: () => void) { if (coming) waiting.push(act); else act(); },
    asked: () => coming > 0,
    arrived() {
      if (coming && (coming -= 1) === 0) for (const act of waiting.splice(0)) act();
    },
    watch(heard: (now: PhoneNow) => void) {
      watchers.add(heard);
      heard(now);
      return () => { watchers.delete(heard); };
    },
  };
}

export function createPhoneRoutes(past: Past, link?: string) {
  const walk = history(past, link), sheets: (() => void)[] = [];
  let leaving = false;
  const spot = () => walk.now().spot;

  function write(next: Spot, move: Move, how: 'push' | 'replace') {
    if (how === 'push') past.pushState(toEntry(next), '');
    else past.replaceState(toEntry(next), '');
    walk.show(next, move);
  }
  const tab = (to: Tab) => walk.later(() => { if (to !== spot().tab) write({ tab: to, stack: [] }, 'none', 'replace'); });
  const push = (page: Page) => walk.later(() => {
    if (same(spot().stack.at(-1), page)) return;
    const how = sheets.splice(0).length ? 'replace' : 'push';
    write({ tab: spot().tab, stack: [...spot().stack, page] }, 'push', how);
  });
  const swap = (page: Page) => walk.later(() => {
    if (spot().stack.length) write({ tab: spot().tab, stack: [...spot().stack.slice(0, -1), page] }, 'none', 'replace');
  });
  function back() {
    if (!spot().stack.length || leaving) return;
    leaving = true;
    walk.back();
  }
  function popped(state: unknown) {
    const ours = leaving;
    leaving = false;
    if (!walk.asked()) sheets.pop()?.();
    walk.show(fromEntry(state), ours ? 'pop' : 'none');
    walk.arrived();
  }
  function sheet(close: () => void) {
    let gone = false;
    walk.later(() => {
      if (gone) return;
      past.pushState(toEntry(spot()), '');
      sheets.push(close);
    });
    return () => {
      gone = true;
      const at = sheets.indexOf(close);
      if (at < 0) return;
      sheets.splice(at, 1);
      walk.back();
    };
  }
  return { now: walk.now, watch: walk.watch, tab, push, swap, back, popped, sheet };
}

export type PhoneRoutes = ReturnType<typeof createPhoneRoutes>;
