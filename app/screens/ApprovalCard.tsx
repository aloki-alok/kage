import { useState } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { AskCard } from '../design/AskCard.tsx';
import { Button } from '../design/Button.tsx';
import { CodeBlock } from '../design/Chat.tsx';
import { act } from '../hub-client/chat.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import { cardQuestion } from '../hub-client/sidebar.ts';

type Answer = 'allow' | 'always' | 'deny';

export function ApprovalCard({ card, place, onAnswered }: { card: AppCard; place?: string; onAnswered: (id: string) => void }) {
  const [busy, setBusy] = useState<Answer>();
  const [problem, setProblem] = useState<string>();
  async function answer(how: Answer) {
    setBusy(how);
    setProblem(undefined);
    const r = await act('verdict', { id: card.id, behavior: how === 'deny' ? 'deny' : 'allow', always: how === 'always' });
    setBusy(undefined);
    if (r.ok) onAnswered(card.id);
    else setProblem(r.why);
  }
  const button = (how: Answer, label: string, tone: 'primary' | 'plain' = 'plain') =>
    <Button tone={tone} busy={busy === how} disabled={busy !== undefined} onClick={() => void answer(how)}>{label}</Button>;
  return (
    <AskCard
      tag={place ? `From ${place}` : 'Needs you'}
      age={ageLabel(card.at, Date.now())}
      question={cardQuestion(card)}
      why={problem}
      actions={<>{button('deny', 'Deny')}{card.always && button('always', 'Always')}{button('allow', 'Allow', 'primary')}</>}
    >
      <CodeBlock code={card.preview} />
    </AskCard>
  );
}
