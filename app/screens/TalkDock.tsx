import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TalkBar } from '../design/TalkBar.tsx';
import { TalkDocked, TalkFloat } from '../design/TalkSpot.tsx';
import { isCorner, type Corner } from '../design/float-snap.ts';
import { onMac, talkKey } from '../host/keys.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { accentOf } from './chat-look.ts';
import type { Talk } from './useTalk.ts';
import styles from './App.module.css';

type Dock = { name: string; mark?: string | undefined; phone: boolean; chat?: string | undefined; archived: readonly string[]; mustEnd: boolean; onBack: (key: string) => void; options: ReactNode };
type Shown = { view: NonNullable<Talk['view']>; key: string; place: string };

function useTalkKeys({ view, mute, end }: Talk) {
  const on = Boolean(view), muted = view?.muted;
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      const what = talkKey(event, onMac(navigator));
      if (!what) return;
      event.preventDefault();
      if (what === 'hangup') end(); else mute(!muted);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [on, muted, mute, end]);
}

function thenType(act: () => void) {
  const byKeyboard = document.activeElement?.matches('[data-talk-float] :focus-visible, [data-talk-bar] :focus-visible');
  act();
  if (byKeyboard) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-composer]')?.focus());
}

function typeHere() {
  const field = document.querySelector<HTMLElement>('[data-composer]'), box = field?.closest<HTMLElement>('[data-box]');
  if (!field || !box) return;
  box.dataset.typing = '';
  field.addEventListener('blur', () => delete box.dataset.typing, { once: true });
  field.focus();
}

const CORNER_PREF = 'kage.talkCorner';
const LEAVE_MS = 260;

function useLinger(talk: Talk): Shown & { leaving: boolean } | undefined {
  const last = useRef<Shown>(undefined), [, settle] = useState(0), gone = !talk.view;
  if (talk.view && talk.key !== undefined) last.current = { view: talk.view, key: talk.key, place: talk.place };
  useEffect(() => {
    if (!gone || !last.current) return;
    const timer = setTimeout(() => { last.current = undefined; settle(n => n + 1); }, LEAVE_MS);
    return () => clearTimeout(timer);
  }, [gone]);
  return last.current && { ...last.current, leaving: gone };
}

export function useTalkDock(talk: Talk, { name, mark, phone, chat, archived, mustEnd, onBack, options }: Dock): { docked: ReactNode; floating: ReactNode } {
  const { end, endFor } = talk, gone = talk.key !== undefined && archived.includes(talk.key), [whole, setWhole] = useState(false), spot = useRef<DOMRect>(undefined), shown = useLinger(talk);
  const [corner, setCorner] = useState<Corner>(() => { const saved = readPref(CORNER_PREF); return isCorner(saved) ? saved : 'bottom-right'; });
  useTalkKeys(talk);
  useEffect(() => { if (mustEnd) end(); }, [mustEnd, end]);
  useEffect(() => { if (gone) endFor('The call ended, because its chat was archived.'); }, [gone, endFor]);
  useEffect(() => { if (!shown) spot.current = undefined; }, [shown]);
  const why = talk.why && <div className={styles.statusbar} role="alert">{talk.why}</div>;
  if (!shown) return { docked: why, floating: undefined };
  const here = shown.key === chat, accent = accentOf(shown.key);
  const bar = (
    <TalkBar {...shown.view} name={phone ? name : name.toLowerCase()} mark={mark ?? name.toLowerCase()} compact={phone} onType={here && phone ? typeHere : undefined} level={talk.level} leaving={shown.leaving} onMute={talk.mute} onEnd={() => thenType(end)} whole={whole} onWhole={setWhole}
      options={options} {...(!here && { place: shown.place, onBack: () => thenType(() => onBack(shown.key)) })} />
  );
  if (here) return { docked: <>{why}<TalkDocked accent={accent} last={spot}>{bar}</TalkDocked></>, floating: undefined };
  return { docked: why, floating: <TalkFloat accent={accent} last={spot} corner={corner} onCorner={next => { setCorner(next); writePref(CORNER_PREF, next); }}>{bar}</TalkFloat> };
}
