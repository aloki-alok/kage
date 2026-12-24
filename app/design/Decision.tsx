import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Accent } from './accent.ts';
import { AccentTile } from './Avatar.tsx';
import { Button } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { useOpenCard } from './useOpenCard.ts';
import { useFoldAway } from './useFoldAway.ts';
import { usePhone } from './phone.ts';
import styles from './Decision.module.css';

export type DecisionAnswer = { label: string; tone?: 'default' | 'outline' | 'destructive' };
type OwnAnswer = { hint: string; text: string; onText: (text: string) => void; onSend: (text: string) => void };
export type Decision = {
  id: string; question: string; from: string; age?: string | undefined; icon: IconName; accent: Accent;
  note?: string | undefined; detail?: ReactNode; answers: readonly DecisionAnswer[]; buttons?: boolean | undefined; ownWords?: OwnAnswer | undefined; where?: string | undefined;
  busy?: string | undefined; problem?: string | undefined; onAnswer: (label: string) => void; onOpen?: (() => void) | undefined; onDismiss?: (() => void) | undefined;
};
type Lost = { id: string; question: string; text: string; onCopy: () => Promise<boolean>; onDrop: () => void };
type Guard = { acting: () => void; armed: (byPointer: boolean) => boolean };

function OwnWords({ words: { hint, text, onText, onSend }, busy, acting }: { words: OwnAnswer; busy: boolean; acting: () => void }) {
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
      {text.trim() && <button type="submit" disabled={busy} aria-label="Send this answer" title="Send this answer"><Icon name="up" size={16} /></button>}
    </form>
  );
}

function Answers({ d, acting, armed }: { d: Decision } & Guard) {
  const waiting = d.busy !== undefined;
  const answer = (label: string) => { acting(); d.onAnswer(label); };
  if (d.buttons) return <div className={styles.buttons}>{d.answers.map((a, i) => <Button key={a.label} tone={a.tone ?? (i === 0 ? 'default' : 'outline')} size="sm" busy={d.busy === a.label} disabled={waiting && d.busy !== a.label} onClick={event => { if (armed(event.detail > 0)) answer(a.label); }}>{a.label}</Button>)}</div>;
  return (
    <div className={styles.choices}>
      {d.answers.map(a => <button key={a.label} type="button" className={styles.choice} disabled={waiting} aria-busy={d.busy === a.label || undefined} onClick={event => { if (armed(event.detail > 0)) answer(a.label); }}><span>{a.label}</span>{d.busy === a.label && <i>Sending</i>}</button>)}
      {d.ownWords && <OwnWords words={d.ownWords} busy={waiting} acting={acting} />}
    </div>
  );
}

function Open({ d, id, acting, armed }: { d: Decision; id: string } & Guard) {
  return (
    <div className={styles.body} id={id}>
      {d.detail && <div className={styles.detail}>{d.detail}</div>}
      <Answers d={d} acting={acting} armed={armed} />
      {d.problem && <p className={styles.problem} role="alert">{d.problem}</p>}
      {(d.note || d.where || d.onOpen || d.onDismiss) && (
        <div className={styles.foot}>
          <span>{d.note}</span>
          {d.where && <a href={d.where} target="_blank" rel="noreferrer">Open where asked</a>}
          {d.onOpen && <button type="button" onClick={d.onOpen}>Open chat</button>}
          {d.onDismiss && <button type="button" disabled={d.busy !== undefined} onClick={() => { acting(); d.onDismiss?.(); }}>Dismiss</button>}
        </div>
      )}
    </div>
  );
}

function LostWords({ lost }: { lost: Lost }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.lost}>
      <p role="status">“{lost.question}” is no longer waiting. It may have been answered somewhere else.</p>
      <p className={styles.kept}>{lost.text}</p>
      <div className={styles.foot}>
        <span />
        <button type="button" onClick={() => void lost.onCopy().then(setCopied)}>{copied ? 'Copied' : 'Copy your text'}</button>
        <button type="button" onClick={lost.onDrop}>Drop it</button>
      </div>
    </div>
  );
}

type StackProps = { decisions: readonly Decision[]; done?: readonly { id: string; text: string }[]; lost?: readonly Lost[]; replacing?: boolean };

export function DecisionStack({ decisions, done = [], lost = [], replacing = false }: StackProps) {
  const box = useRef<HTMLElement>(null), phone = usePhone(), held = useFoldAway(decisions, phone, box);
  const { open, pick, acting, armed } = useOpenCard(held.map(h => h.item), replacing, box), group = useId(), alone = held.length === 1;
  if (!held.length && !done.length && !lost.length) return null;
  return (
    <section ref={box} className={styles.stack} aria-label="Waiting for you">
      {done.map(d => <p key={d.id} className={styles.done}><Icon name="done" size={16} /><span>{d.text}</span></p>)}
      {lost.map(l => <LostWords key={l.id} lost={l} />)}
      {held.map(({ item: d, leaving }) => {
        const on = phone || d.id === open, body = `${group}-${d.id}`;
        const head = <><AccentTile name={d.icon} size={32} /><span className={styles.words}><b>{d.question}</b><span>{d.from}{d.age && <> <time>{d.age}</time></>}</span></span></>;
        return (
          <article key={d.id} className={styles.decision} data-card={d.id} tabIndex={-1} data-accent={d.accent} data-open={on || undefined} data-leaving={leaving || undefined} inert={leaving}>
            {phone || (alone && on) ? <div className={styles.head}>{head}</div> : <button type="button" className={styles.head} aria-expanded={on} aria-controls={on ? body : undefined} onClick={() => pick(d.id)}>{head}</button>}
            {on && <Open d={d} id={body} acting={() => acting(d.id)} armed={armed} />}
          </article>
        );
      })}
    </section>
  );
}
