import { Button } from '../design/Button.tsx';
import { isSlackThreadKey } from '../../src/core/app-contract.ts';
import { ageLabel, rowId, type SideRow, type Wait } from '../hub-client/sidebar.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { waitTile } from './rowTile.tsx';
import styles from './App.module.css';

export function FullWait({ w, row, state, onInbox, onAnsweredCard, onOpen, draft, onPick, answerable }: { w: Wait; row: SideRow; state?: { busy?: 'send' | 'skip'; problem?: string }; onInbox: (w: Wait, action: 'send' | 'skip') => void; onAnsweredCard: (id: string) => void; onOpen?: (row: SideRow) => void; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (w.kind === 'card' && w.card) {
    const place = w.card.place ? (w.row && rowId(w.row) !== rowId(row) ? `${w.row.title} · ${w.card.place}` : w.card.place) : w.row && rowId(w.row) !== rowId(row) ? w.row.title : undefined;
    return <ApprovalCard card={w.card} place={place} onAnswered={onAnsweredCard} />;
  }
  const sending = state?.busy === 'send', skipping = state?.busy === 'skip';
  const sub = w.draft
    ? `Draft: ${w.draft}${w.like ? ` · Like your reply: “${w.like}”` : ''}`
    : [w.place ?? '', w.at ? ageLabel(w.at, Date.now()) : ''].filter(Boolean).join(' · ');
  return (
    <div className={styles.askRow}>
      <div className={styles.askMain}>
        {waitTile(w, styles.bang)}
        <div className={styles.askText}>
          <b title={w.headline}>{w.headline}</b>
          {sub && <span>{sub}</span>}
        </div>
        <div className={styles.askActions}>
          <Button tone="quiet" size="small" busy={skipping} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'skip')}>Done elsewhere</Button>
          {w.draft && <Button tone="primary" size="small" busy={sending} disabled={state?.busy !== undefined} onClick={() => onInbox(w, 'send')}>Send draft</Button>}
          {!answerable && w.row && onOpen && <Button tone="plain" size="small" onClick={() => onOpen(w.row!)}>Open thread</Button>}
        </div>
      </div>
      {!w.draft && w.options && <OptionsBlock w={w} draft={draft} onPick={onPick} answerable={answerable} />}
      {answerable && isSlackThreadKey(w.key) ? <p className={styles.draftLike}>Chat privately below. The question stays open until you mark it done or send a draft.</p> : !w.draft && !w.options && answerable && <p className={styles.draftLike}>Type your answer in the box below. Kage reads it in this thread.</p>}
      {state?.problem && <p className={styles.askProblem} role="alert">{state.problem}</p>}
    </div>
  );
}

function OptionsBlock({ w, draft, onPick, answerable }: { w: Wait; draft: string; onPick: (text: string) => void; answerable: boolean }) {
  if (!answerable) return <div className={styles.options}>{w.options!.map(o => <span key={o} className={styles.optionText}>{o}</span>)}<p className={styles.draftLike}>Open the thread to pick one.</p></div>;
  return (
    <div className={styles.options} role="radiogroup" aria-label="Suggested answers">
      {w.options!.map(o => <label key={o} className={styles.option}><input type="radio" name={w.id} checked={draft === o} onChange={() => onPick(o)} />{o}</label>)}
      <p className={styles.draftLike}>Pick one, or type your own below.</p>
    </div>
  );
}
