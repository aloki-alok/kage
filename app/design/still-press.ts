import { keyed, pressed, released, see, seenAs, type Place, type Seen } from './still.ts';

const ANSWER = '[data-answer]', PAGE = '[data-room]', SIGN_MS = 1200, QUIET_FRAMES = 12;
const MAY_MOVE = ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'load', 'focusin', 'focusout', 'input', 'toggle', 'pointerover', 'pointerout'];
let seen = new WeakMap<Element, Seen>();
let down: { on: Element | null; seen: Seen | undefined } | undefined;
let typed: { on: Element; repeat: boolean } | undefined;
let watchers = 0, frame = 0, quiet = 0, scrolledAt = -Infinity, changes: MutationObserver | undefined;

function placeOf(button: HTMLElement): Place | undefined {
  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, page = button.closest(PAGE)?.getBoundingClientRect();
  const clipped = y < 0 || y >= innerHeight || (page !== undefined && (y < page.top || y >= page.bottom));
  if (!clipped && !button.contains(document.elementFromPoint(x, y))) return undefined;
  return { x: x - (visualViewport?.offsetLeft ?? 0), y: y - (visualViewport?.offsetTop ?? 0), w: button.offsetWidth, h: button.offsetHeight };
}

function scrolledOf(button: Element) {
  let x = 0, y = 0;
  for (let at = button.parentElement; at; at = at.parentElement) { x += at.scrollLeft; y += at.scrollTop; }
  return { x, y };
}

function wordsOf(button: HTMLElement) {
  const card = button.closest('[data-card], [data-lost]'), shown = card?.querySelectorAll('[data-shown]') ?? [];
  return seenAs(card?.getAttribute('data-card') ?? card?.getAttribute('data-lost') ?? '', button.dataset.answer ?? '', ...[...shown].map(part => part.textContent ?? ''));
}

function look(button: HTMLElement) {
  const before = seen.get(button), next = see(before, placeOf(button), wordsOf(button), performance.now(), scrolledOf(button));
  if (next) seen.set(button, next);
  else seen.delete(button);
  return { next, changed: next !== before };
}

const animating = () => document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);

function tick() {
  const changed = [...document.querySelectorAll<HTMLElement>(ANSWER)].filter(button => look(button).changed).length > 0;
  quiet = changed || animating() ? 0 : quiet + 1;
  frame = quiet < QUIET_FRAMES ? requestAnimationFrame(tick) : 0;
}

function wake() {
  quiet = 0;
  if (watchers > 0 && !frame) frame = requestAnimationFrame(tick);
}

export function startAgain() {
  seen = new WeakMap();
  wake();
}

function onScroll(event: Event) {
  scrolledAt = event.timeStamp;
  wake();
}

function listen(on: boolean) {
  const set = (target: EventTarget | null | undefined, type: string, heard: (event: Event) => void) => target?.[on ? 'addEventListener' : 'removeEventListener'](type, heard, true);
  for (const type of MAY_MOVE) set(document, type, wake);
  set(document, 'scroll', onScroll);
  set(window, 'resize', startAgain);
  set(visualViewport, 'resize', startAgain);
  set(visualViewport, 'scroll', wake);
  set(document.fonts, 'loadingdone', wake);
  set(document, 'visibilitychange', startAgain);
}

function start() {
  changes = new MutationObserver(wake);
  changes.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  listen(true);
}

function stop() {
  changes?.disconnect();
  listen(false);
  cancelAnimationFrame(frame);
  frame = 0;
}

export function watchAnswers() {
  if (watchers++ === 0) start();
  wake();
  return () => { if (--watchers === 0) stop(); };
}

function onDown(event: PointerEvent) {
  typed = undefined;
  const on = event.target instanceof Element ? event.target.closest<HTMLElement>(ANSWER) : null;
  down = { on, seen: on ? pressed(look(on).next, event.timeStamp, scrolledAt) : undefined };
  wake();
}

function onKey(event: KeyboardEvent) {
  if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element) typed = { on: event.target, repeat: event.repeat };
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
}

const cardOf = (element: Element | null | undefined) => element?.closest('[data-card]') ?? null;

function byPlace(button: HTMLElement, press: NonNullable<typeof down>, x: number, y: number) {
  return press.on === button && button.contains(document.elementFromPoint(x, y)) && released(press.seen, placeOf(button), wordsOf(button));
}

function byFocus(button: HTMLElement) {
  const key = typed?.on === document.activeElement ? { card: cardOf(typed.on), repeat: typed.repeat } : undefined;
  return keyed(key, cardOf(document.activeElement), cardOf(button));
}

function refuse(button: HTMLElement) {
  button.dataset.refused = '';
  setTimeout(() => delete button.dataset.refused, SIGN_MS);
}

export function takes(button: HTMLElement, click: { detail: number; clientX: number; clientY: number }) {
  const ok = click.detail > 0 && down ? byPlace(button, down, click.clientX, click.clientY) : byFocus(button);
  down = typed = undefined;
  if (!ok) refuse(button);
  return ok;
}
