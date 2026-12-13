import { Button } from '../design/Button.tsx';
import { AskCard } from '../design/AskCard.tsx';
import { ageLabel, rowId, type SideRow, type Wait } from '../hub-client/sidebar.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import styles from './App.module.css';

export function FullWait({ w, row, state, onInbox, onAnsweredCard, draft, onPick, answerable }: { w: Wait; row: SideRow; state?: { busy?: 'send' | 'skip'; problem?: string }; onInbox: (w: Wait, action: 'send' | 'skip') => void; onAnsweredCard: (id: string) => void; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (w.kind === 'card' && w.card) {
    const place = w.card.place ? (w.row && rowId(w.row) !== rowId(row) ? `${w.row.title} · ${w.card.place}` : w.card.place) : w.row && rowId(w.row) !== rowId(row) ? w.row.title : undefined;
    return <ApprovalCard card={w.card} place={place} onAnswered={onAnsweredCard} />;
  }
  const sending = state?.busy === 'send', skipping = state?.busy === 'skip';
  return (
    <AskCard
      tag="Kage asked you"
      age={w.at ? ageLabel(w.at, Date.now()) : undefined}
      question={w.headline}
      why={state?.problem}
      actions={w.draft
        ? <><Button tone="quiet" size="small" busy={skipping} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'skip')}>Done elsewhere</Button><Button tone="primary" size="small" busy={sending} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'send')}>Send draft</Button></>
        : <Button tone="quiet" size="small" busy={skipping} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'skip')}>Done elsewhere</Button>}
    >
      <QuestionBody w={w} draft={draft} onPick={onPick} answerable={answerable} />
    </AskCard>
  );
}

function QuestionBody({ w, draft, onPick, answerable }: { w: Wait; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (w.draft) return <div><div className={styles.draftBox}>{w.draft}</div>{w.like && <p className={styles.draftLike}>Like your reply: “{w.like}”</p>}</div>;
  if (!w.options) return <p className={styles.draftLike}>Type your answer in the box below. Kage reads it in this thread.</p>;
  if (!answerable) return <div className={styles.options}>{w.options.map(o => <span key={o} className={styles.optionText}>{o}</span>)}<p className={styles.draftLike}>Open the thread to pick one.</p></div>;
  return (
    <div className={styles.options} role="radiogroup" aria-label="Suggested answers">
      {w.options.map(o => <label key={o} className={styles.option}><input type="radio" name={w.id} checked={draft === o} onChange={() => onPick(o)} />{o}</label>)}
      <p className={styles.draftLike}>Pick one, or type your own below.</p>
    </div>
  );
}
