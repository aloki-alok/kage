import { useEffect, useReducer } from 'react';
import type { StepItem } from '../design/Steps.tsx';
import type { TalkPhase, TalkWords } from '../design/TalkBar.tsx';

export const ASK = 'Checkout has thrown 500s since the 14:05 deploy. Find out why and fix it.';
const FOUND = 'The deploy renamed `order.total` to `order.amount`, and 3 callers still read the old name. I fixed all 3 and the checkout tests pass.';

export const STEPS: readonly StepItem[] = [
  { id: 'diff', title: 'Read the 14:05 deploy', output: 'src/orders/order.ts\n-  total: number\n+  amount: number' },
  { id: 'find', title: 'Searched the code for "order.total"', output: 'src/checkout/pay.ts:41\nsrc/checkout/receipt.ts:18\nsrc/reports/daily.ts:77' },
  { id: 'fix', title: 'Changed 3 files on fix/order-amount' },
  { id: 'test', title: 'Ran npm test -- checkout', output: '48 tests passed' },
];
export const LIVE = ['Reading the 14:05 deploy', 'Searching the code', 'Changing 3 files', 'Running the checkout tests'] as const;

export type Answer = 'Merge it' | 'Not yet';
type State = { heard: number; step: number; words: number; asked: boolean; answer?: Answer };
type Beat = 'hear' | 'step' | 'word' | 'ask' | 'skip' | 'again' | Answer;
const ASK_WORDS = ASK.split(' '), FOUND_WORDS = FOUND.split(' ');
const START: State = { heard: 0, step: -1, words: 0, asked: false };

function next(task: State, beat: Beat): State {
  switch (beat) {
    case 'hear': return { ...task, heard: task.heard + 1 };
    case 'step': return { ...task, step: task.step + 1 };
    case 'word': return { ...task, words: task.words + 1 };
    case 'ask': return { ...task, asked: true };
    case 'again': return START;
    case 'skip': return { heard: ASK_WORDS.length, step: STEPS.length, words: FOUND_WORDS.length, asked: true };
    case 'Merge it': case 'Not yet': return { ...task, answer: beat };
  }
}

function upcoming(task: State): [Beat, number] | undefined {
  if (task.heard < ASK_WORDS.length) return ['hear', task.heard ? 210 : 1300];
  if (task.step < STEPS.length) return ['step', task.step < 0 ? 700 : 1300];
  if (task.words < FOUND_WORDS.length) return ['word', 45];
  return task.asked ? undefined : ['ask', 350];
}

function spoken(task: State): { phase: TalkPhase; words?: TalkWords } {
  const kage = (text: string) => ({ who: 'kage' as const, text });
  if (!task.heard) return { phase: 'listening' };
  if (task.step < 0) return { phase: 'hearing', words: { who: 'you', text: ASK_WORDS.slice(0, task.heard).join(' ') } };
  if (task.step < 2) return { phase: 'speaking', words: kage('On it. I am reading the deploy first.') };
  if (!task.asked) return { phase: 'speaking', words: kage('Found it. Three places still read the old name, so I am fixing them now.') };
  if (!task.answer) return { phase: 'speaking', words: kage('It is fixed and the tests pass. Shall I merge it?') };
  return { phase: 'speaking', words: kage(task.answer === 'Merge it' ? 'Merged. I will keep an eye on checkout.' : 'Okay, I will hold it until you say so.') };
}

export type Task = State & { found: string; talk: ReturnType<typeof spoken>; reply: (answer: Answer) => void; again: () => void };

export function useTask(): Task {
  const [task, tell] = useReducer(next, START);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { if (!task.asked) tell('skip'); return; }
    const beat = upcoming(task);
    if (!beat) return;
    const timer = setTimeout(() => tell(beat[0]), beat[1]);
    return () => clearTimeout(timer);
  }, [task]);
  return { ...task, found: FOUND_WORDS.slice(0, task.words).join(' '), talk: spoken(task), reply: tell, again: () => tell('again') };
}
