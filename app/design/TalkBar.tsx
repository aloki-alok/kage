import { useEffect, useRef } from 'react';
import { Lightning, Microphone, MicrophoneSlash, SlidersHorizontal } from '@phosphor-icons/react';
import { Button, IconButton } from './Button.tsx';
import { Menu, type MenuEntry } from './Menu.tsx';
import styles from './TalkBar.module.css';

export type TalkPhase = 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'muted';

const LABELS: Record<TalkPhase, string> = {
  connecting: 'Connecting',
  listening: 'Listening',
  hearing: 'Hearing you',
  thinking: 'Thinking',
  speaking: 'Talking',
  muted: 'Muted. Kage can’t hear you.',
};

const SENTENCES = /(?<=[.!?]) /;

type TalkBarProps = {
  phase: TalkPhase; name: string; muted: boolean; who?: 'you' | 'kage' | undefined; words?: string | undefined; note?: string | undefined; trouble?: string | undefined; place?: string | undefined;
  mics: readonly { id: string; label: string }[]; mic?: string | undefined; level: () => number;
  onMute: (on: boolean) => void; onMic: (id: string) => void; onEnd: () => void; fast: boolean; onFast: (on: boolean) => void; sounds: boolean; onSounds: (on: boolean) => void; used?: number | undefined;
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

export function TalkBar({ phase, name, muted, who, words, note, trouble, place, mics, mic, level, onMute, onMic, onEnd, fast, onFast, sounds, onSounds, used }: TalkBarProps) {
  const shadow = useShadow(level);
  const lines = useRef<HTMLParagraphElement>(null);
  useEffect(() => { lines.current?.scrollTo({ top: lines.current.scrollHeight }); }, [words]);
  const options: MenuEntry[] = [
    ...(mics.length > 1 ? [{ kind: 'label', text: 'Microphone' }, ...mics.map(m => ({ label: m.label, checked: m.id === mic, onSelect: () => onMic(m.id) })), { kind: 'separator' }] satisfies MenuEntry[] : []),
    { label: sounds ? 'Turn sound effects off' : 'Turn sound effects on', onSelect: () => onSounds(!sounds) },
    { kind: 'note', text: `This talk has used ${(used ?? 0).toLocaleString('en-US')} tokens.` },
  ];
  return (
    <section className={styles.bar} data-phase={phase} aria-label={`Voice talk with ${name}`}>
      <span className={styles.word} aria-hidden>{name}<span ref={shadow} className={styles.shadow}>{name}</span></span>
      <div className={styles.state}>
        <p className={styles.phase} role="status"><span key={note ?? phase} className={styles.swap}>{note ?? LABELS[phase]}</span></p>
        {place && <p className={styles.place}>Your talk is in {place}</p>}
      </div>
      <div className={styles.tools}>
        <IconButton label="Fast replies" pressed={fast} onClick={() => onFast(!fast)}><span key={String(fast)} className={styles.pop}><Lightning size={18} weight={fast ? 'fill' : 'regular'} /></span></IconButton>
        <Menu trigger={<IconButton label="Talk options"><SlidersHorizontal size={18} /></IconButton>} items={options} />
        <IconButton label={muted ? 'Unmute' : 'Mute'} pressed={muted} disabled={phase === 'connecting'} onClick={() => onMute(!muted)}><span key={String(muted)} className={styles.pop}>{muted ? <MicrophoneSlash size={18} /> : <Microphone size={18} />}</span></IconButton>
        <Button onClick={onEnd}>End</Button>
      </div>
      {words && <p ref={lines} className={styles.words} data-who={who} tabIndex={0}><span className={styles.who}>{who === 'you' ? 'You: ' : `${name}: `}</span>{words.split(SENTENCES).map((s, i) => <span key={`${who}${i}`} className={styles.swap}>{s} </span>)}</p>}
      {trouble && <p className={styles.trouble} role="alert">{trouble}</p>}
    </section>
  );
}
