import { keyed, pressed, released, see, type Place, type Seen } from './still.ts';

const ANSWER = '[data-answer]', SIGN_MS = 1200;
const seen = new WeakMap<Element, Seen>();
let down: { on: Element | null; seen: Seen | undefined } | undefined;
let typed: { on: Element; repeat: boolean } | undefined;
let watchers = 0, frame = 0;

function placeOf(button: HTMLElement): Place | undefined {
  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
  if (!button.contains(document.elementFromPoint(x, y))) return undefined;
  return { x: x - (visualViewport?.offsetLeft ?? 0), y: y - (visualViewport?.offsetTop ?? 0), w: button.offsetWidth, h: button.offsetHeight };
}

const wordsOf = (button: HTMLElement) => button.dataset.answer ?? '';

function look(button: HTMLElement) {
  const next = see(seen.get(button), placeOf(button), wordsOf(button), performance.now());
  if (next) seen.set(button, next);
  else seen.delete(button);
  return next;
}

function tick() {
  document.querySelectorAll<HTMLElement>(ANSWER).forEach(look);
  frame = requestAnimationFrame(tick);
}

export function watchAnswers() {
  if (watchers++ === 0) frame = requestAnimationFrame(tick);
  return () => { if (--watchers === 0) cancelAnimationFrame(frame); };
}

function onDown(event: PointerEvent) {
  typed = undefined;
  const on = event.target instanceof Element ? event.target.closest<HTMLElement>(ANSWER) : null;
  down = { on, seen: on ? pressed(look(on), event.timeStamp) : undefined };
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
