import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import type { Accent } from './accent.ts';
import { AccentTile } from './Avatar.tsx';
import { Button } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { useOpenCard } from './useOpenCard.ts';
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

const answerOf = (question: string, label: string) => ({ 'data-answer': `${question}\n${label}` });

function OwnWords({ words: { hint, text, onText, onSend }, question, busy, acting, counts }: { words: OwnAnswer; question: string; busy: boolean } & Guard) {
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
      {text.trim() && <button type="submit" {...answerOf(question, 'send')} disabled={busy} aria-label="Send this answer" title="Send this answer" onClick={event => { if (!counts(event)) event.preventDefault(); }}><Icon name="up" size={16} /></button>}
    </form>
  );
}

function Answers({ d, acting, counts }: { d: Decision } & Guard) {
  const waiting = d.busy !== undefined;
  const answer = (label: string) => { acting(); d.onAnswer(label); };
  if (d.buttons) return <div className={styles.buttons}>{d.answers.map((a, i) => <Button key={a.label} tone={a.tone ?? (i === 0 ? 'default' : 'outline')} size="sm" busy={d.busy === a.label} disabled={waiting && d.busy !== a.label} {...answerOf(d.question, a.label)} onClick={event => { if (counts(event)) answer(a.label); }}>{a.label}</Button>)}</div>;
  return (
    <div className={styles.choices}>
      {d.answers.map(a => <button key={a.label} type="button" {...answerOf(d.question, a.label)} className={styles.choice} disabled={waiting} aria-busy={d.busy === a.label || undefined} onClick={event => { if (counts(event)) answer(a.label); }}><span>{a.label}</span>{d.busy === a.label && <i>Sending</i>}</button>)}
      {d.ownWords && <OwnWords words={d.ownWords} question={d.question} busy={waiting} acting={acting} counts={counts} />}
    </div>
  );
}

function Foot({ d, acting, counts, kept }: { d: Decision; kept: boolean } & Guard) {
  if (!kept && !(d.note || d.where || d.onOpen || d.onDismiss)) return null;
  return (
    <div className={styles.foot}>
      <span>{kept && d.problem ? <em className={styles.problem} role="alert">{d.problem}</em> : d.note}</span>
      {d.where && <a href={d.where} target="_blank" rel="noreferrer">Open where asked</a>}
      {d.onOpen && <button type="button" onClick={d.onOpen}>Open chat</button>}
      {d.onDismiss && <button type="button" {...answerOf(d.question, 'dismiss')} disabled={d.busy !== undefined} onClick={event => { if (!counts(event)) return; acting(); d.onDismiss?.(); }}>Dismiss</button>}
    </div>
  );
}

function Open({ d, id, acting, counts, phone }: { d: Decision; id: string; phone: boolean } & Guard) {
  return (
    <div className={styles.body} id={id}>
      {d.detail && <div className={styles.detail}>{d.detail}</div>}
      <Answers d={d} acting={acting} counts={counts} />
      {!phone && d.problem && <p className={styles.problem} role="alert">{d.problem}</p>}
      <Foot d={d} acting={acting} counts={counts} kept={phone} />
    </div>
  );
}

function LostWords({ lost, counts }: { lost: Lost; counts: Guard['counts'] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.lost}>
      <p role="status">“{lost.question}” is no longer waiting. It may have been answered somewhere else.</p>
      <p className={styles.kept}>{lost.text}</p>
      <div className={styles.foot}>
        <span />
        <button type="button" onClick={() => void lost.onCopy().then(setCopied)}>{copied ? 'Copied' : 'Copy your text'}</button>
        <button type="button" {...answerOf(lost.question, 'drop')} onClick={event => { if (counts(event)) lost.onDrop(); }}>Drop it</button>
      </div>
    </div>
  );
}

type StackProps = { decisions: readonly Decision[]; done?: readonly { id: string; text: string }[]; lost?: readonly Lost[]; replacing?: boolean };

export function DecisionStack({ decisions, done = [], lost = [], replacing = false }: StackProps) {
  const box = useRef<HTMLElement>(null), phone = usePhone(), held = useFoldAway(decisions, phone, box);
  const { open, pick, acting } = useOpenCard(held.map(h => h.item), replacing, box), group = useId(), alone = held.length === 1;
  const [refused, setRefused] = useState(false);
  const asking = held.length + lost.length > 0;
  useEffect(() => (asking ? watchAnswers() : undefined), [asking]);
  const counts = (event: MouseEvent<HTMLButtonElement>) => { const ok = takes(event.currentTarget, event); setRefused(!ok); return ok; };
  if (!held.length && !done.length && !lost.length) return null;
  return (
    <section ref={box} className={styles.stack} aria-label="Waiting for you">
      <span className={styles.said} role="status">{refused ? 'Not sent. Tap again.' : ''}</span>
      {done.map(d => <p key={d.id} className={styles.done}><Icon name="done" size={16} /><span>{d.text}</span></p>)}
      {lost.map(l => <LostWords key={l.id} lost={l} counts={counts} />)}
      {held.map(({ item: d, leaving }) => {
        const on = phone || d.id === open, body = `${group}-${d.id}`;
        const head = <><AccentTile name={d.icon} size={32} /><span className={styles.words}><b>{d.question}</b><span>{d.from}{d.age && <> <time>{d.age}</time></>}</span></span></>;
        return (
          <article key={d.id} className={styles.decision} data-card={d.id} tabIndex={-1} data-accent={d.accent} data-open={on || undefined} data-leaving={leaving || undefined} inert={leaving}>
            {phone || (alone && on) ? <div className={styles.head}>{head}</div> : <button type="button" className={styles.head} aria-expanded={on} aria-controls={on ? body : undefined} onClick={() => pick(d.id)}>{head}</button>}
            {on && <Open d={d} id={body} acting={() => acting(d.id)} counts={counts} phone={phone} />}
          </article>
        );
      })}
    </section>
  );
}
