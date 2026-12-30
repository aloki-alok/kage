import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import type { Accent } from './accent.ts';
import { AccentTile, KageAvatar } from './Avatar.tsx';
import { Button } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { firstCards } from './decision-open.ts';
import { focusCard, useOpenCard } from './useOpenCard.ts';
import { useFoldAway } from './useFoldAway.ts';
import { usePhone } from './phone.ts';
import { takes, watchAnswers } from './still-press.ts';
import styles from './Decision.module.css';

export type DecisionAnswer = { label: string; tone?: 'default' | 'outline' | 'destructive' };
type OwnAnswer = { hint: string; text: string; onText: (text: string) => void; onSend: (text: string) => void };
export type Decision = {
  id: string; question: string; from: string; age?: string | undefined; icon: IconName; accent: Accent;
  note?: string | undefined; detail?: ReactNode; answers: readonly DecisionAnswer[]; buttons?: boolean | undefined; ownWords?: OwnAnswer | undefined; where?: string | undefined;
  busy?: string | undefined; problem?: string | undefined; onAnswer: (label: string) => void; onOpen?: (() => void) | undefined; onDismiss?: (() => void) | undefined;
};
type Lost = { id: string; question: string; text: string; onCopy: () => Promise<boolean>; onDrop: () => void };
type Guard = { acting: () => void; counts: (event: MouseEvent<HTMLButtonElement>) => boolean };

const answerOf = (label: string) => ({ 'data-answer': label });

function OwnWords({ words: { hint, text, onText, onSend }, busy, acting, counts }: { words: OwnAnswer; busy: boolean } & Guard) {
  const field = useRef<HTMLInputElement>(null);
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    field.current?.focus();
    acting();
    onSend(text.trim());
  };
  return (
    <form className={styles.own} onSubmit={send}>
      <input ref={field} value={text} readOnly={busy} placeholder={hint} aria-label={hint} maxLength={2000} enterKeyHint="send" onChange={event => onText(event.target.value)} />
      {text.trim() && <button type="submit" {...answerOf('send')} aria-disabled={busy || undefined} aria-label="Send this answer" title="Send this answer" onClick={event => { if (busy || !counts(event)) event.preventDefault(); }}><Icon name="up" size={16} /></button>}
    </form>
  );
}

function Answers({ d, acting, counts }: { d: Decision } & Guard) {
  const waiting = d.busy !== undefined;
  const answer = (label: string) => { acting(); d.onAnswer(label); };
  if (d.buttons) return <div className={styles.buttons}>{d.answers.map((a, i) => <Button key={a.label} tone={a.tone ?? (i === 0 ? 'default' : 'outline')} size="sm" busy={d.busy === a.label} disabled={waiting && d.busy !== a.label} {...answerOf(a.label)} onClick={event => { if (counts(event)) answer(a.label); }}>{a.label}</Button>)}</div>;
  return (
    <div className={styles.choices}>
      {d.answers.map(a => <button key={a.label} type="button" {...answerOf(a.label)} className={styles.choice} disabled={waiting && d.busy !== a.label} aria-disabled={d.busy === a.label || undefined} aria-busy={d.busy === a.label || undefined} onClick={event => { if (!waiting && counts(event)) answer(a.label); }}><span>{a.label}</span>{d.busy === a.label && <i>Sending</i>}</button>)}
      {d.ownWords && <OwnWords words={d.ownWords} busy={waiting} acting={acting} counts={counts} />}
    </div>
  );
}

const hasFoot = (d: Decision) => Boolean(d.problem || d.note || d.where || d.onOpen || d.onDismiss);

function Foot({ d, acting, counts }: { d: Decision } & Guard) {
  return (
    <div className={styles.foot}>
      <span>{d.problem ? <em className={styles.problem} role="alert">{d.problem}</em> : d.note}</span>
      {d.where && <a href={d.where} target="_blank" rel="noreferrer">Open where asked</a>}
      {d.onOpen && <button type="button" onClick={d.onOpen}>Open chat</button>}
      {d.onDismiss && <button type="button" {...answerOf('dismiss')} disabled={d.busy !== undefined} onClick={event => { if (!counts(event)) return; acting(); d.onDismiss?.(); }}>Done elsewhere</button>}
    </div>
  );
}

function Open({ d, id, acting, counts }: { d: Decision; id: string } & Guard) {
  return (
    <div className={styles.body} id={id}>
      {d.detail && <div className={styles.detail} data-shown>{d.detail}</div>}
      <Answers d={d} acting={acting} counts={counts} />
      {hasFoot(d) && <Foot d={d} acting={acting} counts={counts} />}
    </div>
  );
}

export function Brief({ about, now, pick }: { about: string; now: string; pick: string }) {
  return <div className={styles.brief}><p>{about}</p><p>{now}</p><p className={styles.pick}><b>I’d do this:</b> {pick}</p></div>;
}

function LostWords({ lost, counts }: { lost: Lost; counts: Guard['counts'] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.lost} data-lost={lost.id}>
      <p data-shown role="status">“{lost.question}” is no longer waiting. It may have been answered somewhere else.</p>
      <p className={styles.kept}>{lost.text}</p>
      <div className={styles.foot}>
        <span />
        <button type="button" onClick={() => void lost.onCopy().then(setCopied)}>{copied ? 'Copied' : 'Copy your text'}</button>
        <button type="button" {...answerOf('drop')} onClick={event => { if (counts(event)) lost.onDrop(); }}>Drop it</button>
      </div>
    </div>
  );
}

type StackProps = { decisions: readonly Decision[]; done?: readonly { id: string; text: string; onUndo?: () => void }[]; lost?: readonly Lost[]; replacing?: boolean };

export function DecisionStack({ decisions, done = [], lost = [], replacing = false }: StackProps) {
  const before = useRef<string[]>([]), [all, setAll] = useState(false), { shown, more } = firstCards(decisions, before.current, all);
  before.current = shown.map(d => d.id);
  const box = useRef<HTMLElement>(null), phone = usePhone(), held = useFoldAway(shown, phone, box);
  const { open, pick, acting } = useOpenCard(held.map(h => h.item), replacing, box), group = useId(), alone = held.length === 1;
  const [refused, setRefused] = useState(false);
  const asking = held.length + lost.length > 0;
  useEffect(() => (asking ? watchAnswers() : undefined), [asking]);
  const counts = (event: MouseEvent<HTMLButtonElement>) => { const ok = takes(event.currentTarget, event); setRefused(!ok); return ok; };
  const showAll = () => { const next = decisions.find(d => !shown.includes(d)); setAll(true); requestAnimationFrame(() => next && focusCard(box.current, next.id)); };
  if (!held.length && !done.length && !lost.length) return null;
  return (
    <section ref={box} className={styles.stack} aria-label="Waiting for you">
      <span className={styles.said} role="status">{refused ? 'That just moved. Tap again.' : ''}</span>
      {done.map(d => <p key={d.id} className={styles.done}><Icon name="done" size={16} /><span>{d.text}</span>{d.onUndo && <button type="button" className={styles.undo} onClick={d.onUndo}>Undo</button>}</p>)}
      {lost.map(l => <LostWords key={l.id} lost={l} counts={counts} />)}
      {held.map(({ item: d, leaving }) => {
        const on = d.id === open, body = `${group}-${d.id}`;
        const head = <>{d.icon === 'words' ? <KageAvatar size={32} /> : <AccentTile name={d.icon} size={32} />}<span className={styles.words}><b data-shown dir="auto">{d.question}</b><span><bdi>{d.from}</bdi>{d.age && <> <time>{d.age}</time></>}</span></span></>;
        return (
          <article key={d.id} className={styles.decision} data-card={d.id} tabIndex={-1} data-accent={d.accent} data-open={on || undefined} data-leaving={leaving || undefined} inert={leaving}>
            {alone && on ? <div className={styles.head}>{head}</div> : <button type="button" className={styles.head} aria-expanded={on} aria-controls={on ? body : undefined} onClick={() => pick(d.id)}>{head}</button>}
            {on && <Open d={d} id={body} acting={() => acting(d.id)} counts={counts} />}
          </article>
        );
      })}
      {more > 0 && <button type="button" className={styles.more} onClick={showAll}>Show {more} more</button>}
    </section>
  );
}
