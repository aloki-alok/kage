import { useState } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { isSlackThreadKey } from '../../src/core/app-contract.ts';
import { CodeBlock } from '../design/Chat.tsx';
import { DecisionCard, type DecisionAnswer } from '../design/Decision.tsx';
import { KageTurn } from '../design/Thread.tsx';
import { act } from '../hub-client/chat.ts';
import { ageLabel, cardQuestion, rowId, type SideRow, type Wait } from '../hub-client/sidebar.ts';

type InboxState = { busy?: 'send' | 'skip'; problem?: string };
type WaitProps = { w: Wait; row: SideRow; state?: InboxState | undefined; onInbox: (w: Wait, action: 'send' | 'skip') => void; onAnsweredCard: (id: string) => void; onOpen: (row: SideRow) => void; onPick: (text: string) => void; answerable: boolean };

const ALLOW = 'Allow once', ALWAYS = 'Always allow this', DENY = 'Deny';

function CardDecision({ card, place, onAnswered }: { card: AppCard; place?: string | undefined; onAnswered: (id: string) => void }) {
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  async function answer(label: string) {
    setBusy(label);
    setProblem(undefined);
    const r = await act('verdict', { id: card.id, behavior: label === DENY ? 'deny' : 'allow', always: label === ALWAYS });
    setBusy(undefined);
    if (r.ok) onAnswered(card.id);
    else setProblem(r.why);
  }
  const answers: DecisionAnswer[] = [{ label: ALLOW }, ...(card.always ? [{ label: ALWAYS, tone: 'outline' as const }] : []), { label: DENY, tone: 'outline' }];
  const why = `${card.kind ? `This is ${card.kind}.` : 'Kage needs your yes before it goes on.'} Asked ${place ? `in “${place}” ` : ''}${ageLabel(card.at, Date.now())} ago.`;
  return <DecisionCard question={cardQuestion(card)} why={why} answers={answers} busy={busy} problem={problem} onAnswer={label => void answer(label)}><CodeBlock code={card.preview} /></DecisionCard>;
}

function questionAnswers(w: Wait, answerable: boolean): DecisionAnswer[] {
  return [
    ...(w.draft ? [{ label: 'Send draft' }] : []),
    ...(!w.draft && answerable ? (w.options ?? []).map(label => ({ label, tone: 'outline' as const })) : []),
    { label: 'Done elsewhere', tone: 'outline' },
    ...(!answerable && w.row ? [{ label: 'Open thread', tone: 'outline' as const }] : []),
  ];
}

function questionNote(w: Wait, answerable: boolean): string | undefined {
  if (!answerable) return undefined;
  if (isSlackThreadKey(w.key)) return 'Chat privately below. The question stays open until you mark it done or send a draft.';
  return w.draft ? undefined : 'Or type your answer in the box below. Kage reads it in this thread.';
}

export function WaitCard({ w, row, state, onInbox, onAnsweredCard, onOpen, onPick, answerable }: WaitProps) {
  if (w.kind === 'card' && w.card) {
    const place = w.row && rowId(w.row) !== rowId(row) ? w.row.title : undefined;
    return <KageTurn><CardDecision card={w.card} place={place} onAnswered={onAnsweredCard} /></KageTurn>;
  }
  const why = w.draft ? `Draft: ${w.draft}${w.like ? `. Like your reply: “${w.like}”` : ''}` : [w.place, w.at ? `asked ${ageLabel(w.at, Date.now())} ago` : ''].filter(Boolean).join(', ');
  const busy = state?.busy === 'send' ? 'Send draft' : state?.busy === 'skip' ? 'Done elsewhere' : undefined;
  const onAnswer = (label: string) => {
    if (label === 'Send draft') onInbox(w, 'send');
    else if (label === 'Done elsewhere') onInbox(w, 'skip');
    else if (label === 'Open thread' && w.row) onOpen(w.row);
    else onPick(label);
  };
  return <KageTurn><DecisionCard question={w.headline} why={why || 'Kage is waiting on your answer.'} answers={questionAnswers(w, answerable)} busy={busy} problem={state?.problem} note={questionNote(w, answerable)} onAnswer={onAnswer} /></KageTurn>;
}
