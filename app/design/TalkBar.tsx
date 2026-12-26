import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useName } from './named.ts';
import { Icon } from './Icon.tsx';
import { IconButton } from './Button.tsx';
import { Popover } from './Popover.tsx';
import { TalkWave } from './TalkWave.tsx';
import { talkLabel } from './talk-label.ts';
import styles from './TalkBar.module.css';

export type TalkPhase = 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'muted';

const SENTENCES = /(?<=[.!?]) /;

export type TalkWords = { who: 'you' | 'kage'; text: string };
type TalkBarProps = {
  phase: TalkPhase; name: string; mark: string; muted: boolean; since?: number | undefined; live?: number | undefined; lines: readonly TalkWords[]; note?: string | undefined; trouble?: string | undefined; place?: string | undefined; onBack?: () => void; leaving?: boolean;
  level: () => number; options: ReactNode; onMute: (on: boolean) => void; onEnd: () => void; whole: boolean; onWhole: (on: boolean) => void; compact?: boolean; onType?: (() => void) | undefined; onShrink?: (() => void) | undefined;
};

function useShadow(level: () => number) {
  const shadow = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let len = 0.35, frame = 0;
    const draw = () => {
      len += (0.35 + level() * 0.9 - len) * 0.22;
      shadow.current?.style.setProperty('--len', len.toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return shadow;
}

export function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1_000));
  return <span className={styles.clock} role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}

function useSmoothHeight() {
  const outer = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = outer.current, content = inner.current;
    if (!box || !content) return;
    const fit = () => { box.style.height = `${content.offsetHeight}px`; };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(content);
    return () => watch.disconnect();
  }, []);
  return { outer, inner };
}

function Words({ lines, name, whole }: { lines: readonly TalkWords[]; name: string; whole: boolean }) {
  const { outer, inner: box } = useSmoothHeight();
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [box, lines, whole]);
  const from = whole ? 0 : Math.max(0, lines.length - 1);
  return (
    <div ref={outer} className={styles.fold}><div ref={box} className={styles.words} data-whole={whole || undefined} tabIndex={0} role="log" aria-live="off" aria-label="What was said">
      {lines.slice(from).map((l, i) => (
        <p key={from + i} data-who={l.who}><span className={styles.who}>{l.who === 'you' ? 'You: ' : `${name}: `}</span>{l.text.split(SENTENCES).map((s, n) => <span key={n} className={styles.swap}>{s} </span>)}</p>
      ))}
    </div></div>
  );
}

function Reason({ note }: { note: string | undefined }) {
  const { outer, inner } = useSmoothHeight();
  return <div ref={outer} className={styles.fold}><div ref={inner} className={styles.reason} role="status">{note && <span key={note} className={styles.swap}>{note}</span>}</div></div>;
}

const keepTyping = (event: PointerEvent) => event.preventDefault();

export function TalkBar({ phase, name, mark: wordmark, muted, since, live, lines, note, trouble, place, onBack, leaving, level, options, onMute, onEnd, whole, onWhole, compact = false, onType, onShrink }: TalkBarProps) {
  const called = useName(), shadow = useShadow(level), bar = useRef<HTMLElement>(null), micOpen = since !== undefined, said = note ?? talkLabel(phase, micOpen, muted, called);
  const [more, setMore] = useState(false), shown = !compact || more;
  const mark = <>
    <span className={styles.word} aria-hidden>{wordmark}<span ref={shadow} className={styles.shadow}>{wordmark}</span></span>
    <TalkWave level={level} />
    {compact ? (live !== undefined ? <Clock since={live} /> : <span className={styles.waiting}>{talkLabel(phase, false, muted, called)}</span>) : since !== undefined && <Clock since={since} />}
    {onShrink && <span className={styles.shrink}><IconButton small label="Minimize the call" data-resize onClick={onShrink}><Icon name="down" size={16} /></IconButton></span>}
  </>;
  const state = (
    <div className={styles.state}>
      <p className={styles.phase} aria-live={note || phase === 'connecting' || phase === 'muted' ? 'polite' : 'off'}><span key={said} className={styles.swap}>{said}</span></p>
      {place && <button type="button" className={styles.place} title={`Go back to ${place}`} onClick={onBack}>In {place}</button>}
    </div>
  );
  const settings = <>
    <Popover label="Voice settings" above={bar} trigger={<IconButton label="Voice settings"><Icon name="options" size={18} /></IconButton>}>{options}</Popover>
    <IconButton label="Show the whole talk" pressed={whole} onClick={() => onWhole(!whole)}><Icon name="words" size={18} /></IconButton>
  </>;
  const call = <>
    <IconButton label={muted ? 'Unmute' : 'Mute'} pressed={muted} disabled={phase === 'connecting' && !micOpen} onClick={() => onMute(!muted)}><span key={String(muted)} className={styles.pop}>{muted ? <Icon name="micOff" size={18} /> : <Icon name="mic" size={18} />}</span></IconButton>
    <IconButton label="Hang up" tone="destructive" onClick={onEnd}><span className={styles.down}><Icon name="call" size={18} /></span></IconButton>
  </>;
  return (
    <section ref={bar} className={styles.bar} data-talk-bar data-compact={compact || undefined} data-phase={phase} data-leaving={leaving || undefined} inert={leaving} aria-label={`Voice talk with ${name}`}>
      {compact ? <button type="button" className={styles.lead} aria-expanded={more} aria-label={`Call with ${name}, ${said}`} onPointerDown={keepTyping} onClick={() => setMore(!more)}>{mark}</button> : <div className={styles.lead}>{mark}</div>}
      {compact ? <div className={styles.tools} onPointerDown={keepTyping}>{onType && <button type="button" className={styles.type} onClick={onType}>Type</button>}{call}</div> : <>{state}<div className={styles.tools}>{settings}{call}</div></>}
      {compact && !more && <Reason note={note} />}
      {compact && more && <div className={styles.more}>{state}{settings}</div>}
      {shown && lines.length > 0 && <Words lines={lines} name={name} whole={whole} />}
      {trouble && <p className={styles.trouble} role="alert">{trouble}</p>}
    </section>
  );
}
