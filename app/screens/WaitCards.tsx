import type { AppCard } from '../../src/core/app-contract.ts';
import { CodeBlock } from '../design/Chat.tsx';
import { Brief, DecisionStack, type Decision, type DecisionAnswer } from '../design/Decision.tsx';
import { usePhone } from '../design/phone.ts';
import { KageTurn } from '../design/Thread.tsx';
import { copyText } from '../host/prefs.ts';
import { throughDoor } from '../hub-client/door.ts';
import { ageLabel } from '../hub-client/age-label.ts';
import { ALLOW, ALWAYS, DENY, SEND, answerPlace, askedIn, canAnswer, whereAsked } from '../hub-client/answer-place.ts';
import { rowId, waitRow, type SideRow, type Wait } from '../hub-client/sidebar.ts';
import { ACCENT, chatIcon } from './chat-look.ts';
import type { useWaits } from './useWaits.ts';
import styles from './App.module.css';

type Stack = ReturnType<typeof useWaits>['stack'];

function approval(card: AppCard, phone: boolean): Pick<Decision, 'answers' | 'buttons' | 'detail' | 'note'> {
  const answers: DecisionAnswer[] = [{ label: ALLOW }, ...(card.always && !throughDoor ? [{ label: ALWAYS }] : []), { label: DENY }];
  return { answers, buttons: true, detail: <CodeBlock code={card.preview} wrap />, note: card.kind ? `This is ${card.kind}.` : phone ? undefined : 'Kage waits for your yes.' };
}

function question(w: Wait, stack: Stack): Pick<Decision, 'answers' | 'detail' | 'note' | 'ownWords' | 'where'> {
  const open = canAnswer(w.key), brief = w.brief && <Brief {...w.brief} />;
  const draft = w.draft && <><p>{w.draft}</p>{w.like && <p>Like your reply: “{w.like}”</p>}</>;
  const ownWords = open ? { hint: w.options || w.draft ? 'Or write your own answer' : 'Write your answer', text: stack.drafts.of(w.id), onText: (text: string) => stack.drafts.write(w.id, text), onSend: (text: string) => void stack.onAct(w, { by: 'words', text }) } : undefined;
  return { answers: w.draft ? [{ label: SEND }] : open ? (w.options ?? []).map(label => ({ label })) : [], detail: (brief || draft) && <>{brief}{draft}</>, note: open ? answerPlace(w) : 'Answer this one where it was asked.', ownWords, where: whereAsked(w) };
}

function decisionOf(w: Wait, row: SideRow, stack: Stack, onOpen: (row: SideRow) => void, phone: boolean): Decision {
  const from = waitRow(w), away = from && rowId(from) !== rowId(row) ? from : undefined, age = ageLabel(w.at, Date.now());
  return {
    id: w.id, question: w.headline, from: (phone ? askedIn(w.headline, w.row?.title, w.place) : w.place ?? from?.title) ?? 'Kage', age: /^\d+[mh]$/.test(age) ? `${age} ago` : age, icon: from && from.kind !== 'main' ? chatIcon(from) : 'words', accent: ACCENT,
    ...(w.card ? approval(w.card, phone) : question(w, stack)), busy: stack.tried[w.id]?.busy, problem: stack.tried[w.id]?.problem,
    onAnswer: label => void stack.onAct(w, { by: 'button', label }), onOpen: away && (() => onOpen(away)), onDismiss: w.card ? undefined : () => void stack.onAct(w, { by: 'dismiss' }),
  };
}

export function Waits({ stack, row, onOpen }: { stack: Stack; row: SideRow; onOpen: (row: SideRow) => void }) {
  const { full, done, lost, drafts, replacing } = stack;
  const phone = usePhone();
  return (
    <>
      <div className={styles.srOnly} aria-live="polite">{done.map(d => <p key={d.id}>{d.label}</p>)}</div>
      <KageTurn>
        <DecisionStack key={rowId(row)} replacing={replacing} decisions={full.map(w => decisionOf(w, row, stack, onOpen, phone))} done={done.map(d => ({ id: d.id, text: d.label, ...(d.undo && { onUndo: () => stack.undo(d.id) }) }))}
          lost={lost.map(l => ({ ...l, onCopy: () => copyText(l.text), onDrop: () => drafts.write(l.id, '') }))} />
      </KageTurn>
    </>
  );
}
