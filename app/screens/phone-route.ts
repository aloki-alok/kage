import { MAIN_ROW, rowId } from '../hub-client/sidebar.ts';
import { settingsPlace, type SettingsPlace } from './settings-sections.ts';

export type Tab = 'kage' | 'chats' | 'needs' | 'settings';
export type Page = { at: 'chat'; id: string } | SettingsPlace;
export type Spot = { tab: Tab; stack: readonly Page[] };
export type Move = 'push' | 'pop' | 'none';
export type PhoneNow = { spot: Spot; move: Move };
type Past = { readonly state: unknown; pushState: (state: unknown, unused: string) => void; replaceState: (state: unknown, unused: string) => void; back: () => void; go: (delta: number) => void };
type Platform = { swipes: boolean };

const START: Spot = { tab: 'kage', stack: [] };
const TABS: Record<Tab, true> = { kage: true, chats: true, needs: true, settings: true };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isTab = (value: unknown): value is Tab => typeof value === 'string' && Object.hasOwn(TABS, value);
const pageOf = (saved: unknown): Page | undefined => !isObject(saved) ? undefined : saved.at === 'chat' && typeof saved.id === 'string' && saved.id !== '' ? { at: 'chat', id: saved.id } : settingsPlace(saved);
const toEntry = (spot: Spot) => ({ kagePhone: spot });
const toSheetEntry = (spot: Spot, depth: number) => ({ ...toEntry(spot), kageSheet: depth });
const sheetDepth = (state: unknown) => (isObject(state) && typeof state.kageSheet === 'number' ? state.kageSheet : 0);
const leftBySheet = (state: unknown) => sheetDepth(state) > 0;
const same = (a: Page | undefined, b: Page) => JSON.stringify(a) === JSON.stringify(b);

function fromEntry(state: unknown): Spot {
  const spot = isObject(state) ? state.kagePhone : undefined;
  if (!isObject(spot) || !isTab(spot.tab) || !Array.isArray(spot.stack)) return START;
  const stack = spot.stack.map(pageOf).filter(page => page !== undefined);
  return stack.length === spot.stack.length ? { tab: spot.tab, stack } : START;
}

function landing(past: Past, link: string | undefined): Spot {
  if (link === undefined) {
    const kept = fromEntry(past.state);
    if (leftBySheet(past.state)) return kept;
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
  let stale = link === undefined && leftBySheet(past.state);
  let now: PhoneNow = { spot: landing(past, link), move: 'none' }, coming = stale ? 1 : 0;
  const watchers = new Set<(now: PhoneNow) => void>(), waiting: (() => void)[] = [];
  const show = (spot: Spot, move: Move) => {
    now = { spot, move };
    for (const heard of watchers) heard(now);
  };
  const back = (steps = 1) => {
    coming++;
    if (steps === 1) past.back();
    else past.go(-steps);
  };
  return {
    now: () => now,
    show,
    start() {
      if (!stale) return;
      stale = false;
      past.back();
    },
    back,
    later(act: () => void) { if (coming) waiting.push(act); else act(); },
    next(act: () => void) { if (coming) waiting.unshift(act); else act(); },
    asked: () => coming > 0,
    arrived() {
      if (!coming) return;
      coming -= 1;
      while (!coming) {
        const act = waiting.shift();
        if (!act) return;
        act();
      }
    },
    watch(heard: (now: PhoneNow) => void) {
      watchers.add(heard);
      heard(now);
      return () => { watchers.delete(heard); };
    },
  };
}

export function createPhoneRoutes(past: Past, link?: string, { swipes }: Platform = { swipes: true }) {
  const walk = history(past, link), sheets: (() => void)[] = [];
  let leaving: 'asked' | 'going' | undefined;
  const spot = () => walk.now().spot;

  function write(next: Spot, move: Move, how: 'push' | 'replace') {
    if (how === 'push') past.pushState(toEntry(next), '');
    else past.replaceState(toEntry(next), '');
    walk.show(next, move);
  }
  function unwind(pages: number, then: () => void) {
    const open = sheets.splice(0);
    for (const close of open) close();
    const steps = open.length + pages;
    if (steps) walk.back(steps);
    walk.next(then);
  }
  const tab = (to: Tab) => walk.later(() => unwind(to === spot().tab ? 0 : spot().stack.length, () => {
    if (to !== spot().tab) write({ tab: to, stack: [] }, 'none', 'replace');
  }));
  const push = (page: Page) => walk.later(() => unwind(0, () => {
    if (!same(spot().stack.at(-1), page)) write({ tab: spot().tab, stack: [...spot().stack, page] }, 'push', 'push');
  }));
  const swap = (page: Page) => walk.later(() => {
    if (spot().stack.length) write({ tab: spot().tab, stack: [...spot().stack.slice(0, -1), page] }, 'none', 'replace');
  });
  function back() {
    if (!spot().stack.length || leaving) return;
    leaving = 'asked';
    walk.later(() => { leaving = 'going'; walk.back(); });
  }
  function popped(state: unknown) {
    if (!walk.asked() && sheetDepth(state) > sheets.length) return walk.back();
    const ours = leaving === 'going', next = fromEntry(state);
    if (ours) leaving = undefined;
    const shorter = !walk.asked() && next.stack.length < spot().stack.length;
    if (!walk.asked()) sheets.pop()?.();
    walk.show(next, ours || (shorter && !swipes) ? 'pop' : 'none');
    walk.arrived();
  }
  function sheet(close: () => void) {
    let gone = false;
    walk.later(() => {
      if (gone) return;
      sheets.push(close);
      past.pushState(toSheetEntry(spot(), sheets.length), '');
    });
    return () => {
      gone = true;
      const at = sheets.indexOf(close);
      if (at < 0) return;
      sheets.splice(at, 1);
      walk.back();
    };
  }
  return { now: walk.now, watch: walk.watch, start: walk.start, tab, push, swap, back, popped, sheet };
}

export type PhoneRoutes = ReturnType<typeof createPhoneRoutes>;
