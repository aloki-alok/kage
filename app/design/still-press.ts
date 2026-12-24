import { CHAIN_MS, ownScrolls } from './own-scroll.ts';
import { keyed, pressed, released, see, seenAs, type Place, type Seen } from './still.ts';

const ANSWER = '[data-answer]', PAGE = '[data-room]', SIGN_MS = 1200, QUIET_FRAMES = 12;
const MAY_MOVE = ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel', 'animationstart', 'animationend', 'load', 'focusin', 'focusout', 'input', 'toggle', 'pointerover', 'pointerout'];
const own = ownScrolls();
let seen = new WeakMap<Element, Seen>(), foreign = -Infinity, scrolledAt = -Infinity;
let down: { on: Element | null; seen: Seen | undefined } | undefined;
let typed: { on: Element; repeat: boolean } | undefined;
let watchers = 0, frame = 0, quiet = 0, changes: MutationObserver | undefined;

function clipped(button: HTMLElement, x: number, y: number) {
  const page = button.closest(PAGE)?.getBoundingClientRect();
  return x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || (page !== undefined && (y < page.top || y >= page.bottom));
}

function placeOf(button: HTMLElement): Place | undefined {
  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
  if (!clipped(button, x, y) && !button.contains(document.elementFromPoint(x, y))) return undefined;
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
  const now = performance.now(), theirs = own.last() > foreign && now - own.last() < CHAIN_MS;
  const before = seen.get(button), next = see(before, placeOf(button), wordsOf(button), now, scrolledOf(button), theirs);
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

function forget() {
  seen = new WeakMap();
  wake();
}

function onScroll(event: Event) {
  scrolledAt = event.timeStamp;
  if (!own.scrolled(event.timeStamp)) foreign = event.timeStamp;
  wake();
}

const onWheel = (event: Event) => own.wheelOrKey(event.timeStamp);
const onTouch = (event: Event) => { const t = event instanceof TouchEvent ? event.touches[0] : undefined; if (t) own.touch(t.clientX, t.clientY); };
const onDrag = (event: Event) => { const t = event instanceof TouchEvent ? event.touches[0] : undefined; if (t) own.drag(t.clientX, t.clientY, event.timeStamp); };
const onLift = (event: Event) => own.lift(event.timeStamp);
const onRelease = () => own.hold(false);

const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
const TAKES_KEYS = 'input, textarea, select, button, [contenteditable]';

function onScrollKey(event: Event) {
  if (!(event instanceof KeyboardEvent) || !SCROLL_KEYS.includes(event.key)) return;
  if (event.target instanceof Element && event.target.matches(TAKES_KEYS)) return;
  own.wheelOrKey(event.timeStamp);
}

function onPress(event: Event) {
  if (!(event instanceof PointerEvent) || event.pointerType === 'touch') return;
  own.interrupt();
  const on = event.target;
  if (on instanceof HTMLElement && on.scrollHeight > on.clientHeight && event.offsetX >= on.clientWidth) own.hold(true);
}

function onShift() {
  own.interrupt();
  wake();
}

function onChange(records: MutationRecord[]) {
  const inPage = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(PAGE);
  if (records.some(r => r.type !== 'attributes' && inPage(r.target))) own.contentChanged(performance.now());
  wake();
}

const OWN_INPUT: readonly [string, (event: Event) => void][] = [['scroll', onScroll], ['wheel', onWheel], ['touchstart', onTouch], ['touchmove', onDrag], ['touchend', onLift], ['touchcancel', onLift], ['pointerdown', onPress], ['pointerup', onRelease], ['pointercancel', onRelease], ['keydown', onScrollKey], ['focusin', onShift]];

function listen(on: boolean) {
  const set = (target: EventTarget | null | undefined, type: string, heard: (event: Event) => void) => target?.[on ? 'addEventListener' : 'removeEventListener'](type, heard, { capture: true, passive: true });
  for (const type of MAY_MOVE) set(document, type, wake);
  for (const [type, heard] of OWN_INPUT) set(document, type, heard);
  set(window, 'resize', wake);
  set(visualViewport, 'resize', onShift);
  set(visualViewport, 'scroll', wake);
  set(document.fonts, 'loadingdone', wake);
  set(document, 'visibilitychange', forget);
}

function start() {
  changes = new MutationObserver(onChange);
  changes.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  listen(true);
}

function stop() {
  changes?.disconnect();
  listen(false);
  cancelAnimationFrame(frame);
  frame = 0;
}

export function movedByApp() {
  own.contentChanged(performance.now());
  wake();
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
