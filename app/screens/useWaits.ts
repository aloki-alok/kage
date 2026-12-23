import { useEffect, useRef, useState } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { advanceTo, busyLabel, doneWords, leavesChat, lostDrafts, requestOf, type Choice } from '../hub-client/answer-place.ts';
import { act } from '../hub-client/chat.ts';
import { rowId, waitRow, waitsOf, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import { useAnswerDrafts } from './answer-drafts.ts';

const DONE_SHOWN = 2;
const shown = new Map<string, { question: string; chat: string }>();

export type Tried = { busy?: string; problem?: string };
type Here = { sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; row: SideRow; chat: string; pendingSent: boolean; onAdvance: (row: SideRow) => void; onAnswered: (id: string) => void };

function useAdvanced(here: string) {
  const [advanced, setAdvanced] = useState<string>();
  useEffect(() => setAdvanced(to => (to === here ? to : undefined)), [here]);
  return [advanced === here, setAdvanced] as const;
}

export function useWaits({ sidebar, asks, cards, row, chat, pendingSent, onAdvance, onAnswered }: Here) {
  const [answered, setAnswered] = useState<Record<string, { label: string; chat: string }>>({});
  const [tried, setTried] = useState<Record<string, Tried>>({});
  const drafts = useAnswerDrafts(), here = rowId(row);
  const [replacing, setAdvanced] = useAdvanced(here);
  const all = waitsOf(sidebar, asks, cards), left = all.filter(w => !answered[w.id]);
  const inChat = (w: Wait) => w.key === chat || (w.row !== undefined && rowId(w.row) === here);
  const mine = row.kind === 'main' ? left : left.filter(inChat);
  const latest = useRef({ left, inChat, here });
  latest.current = { left, inChat, here };
  for (const w of mine) shown.set(w.id, { question: w.headline, chat: here });
  const present = new Set([...all.map(w => w.id), ...Object.keys(answered), ...Object.keys(tried).filter(id => tried[id]?.busy !== undefined)]);

  async function onAct(w: Wait, choice: Choice) {
    setTried(t => ({ ...t, [w.id]: { busy: busyLabel(choice) } }));
    const { action, fields } = requestOf(w, choice);
    const r = await act(action, fields);
    setTried(t => ({ ...t, [w.id]: r.ok ? {} : { problem: r.why } }));
    if (!r.ok) return;
    setAnswered(a => ({ ...a, [w.id]: { label: doneWords(w, choice, r), chat } }));
    drafts.write(w.id, '');
    if (w.card) onAnswered(w.card.id);
    const now = latest.current;
    if (row.kind === 'main' || r.held || !leavesChat(w, choice) || now.here !== here) return;
    const next = waitRow(advanceTo(now.left, w.id, now.inChat));
    if (!next) return;
    setAdvanced(rowId(next));
    onAdvance(next);
  }

  const questions = mine.filter(w => w.kind === 'question');
  const done = Object.entries(answered).filter(([, d]) => d.chat === chat).map(([id, d]) => ({ id, label: d.label })).slice(-DONE_SHOWN);
  const full = pendingSent && questions.length ? mine.filter(w => w.kind === 'card') : mine;
  return { mine, questions, stack: { full, done, tried, drafts, onAct, replacing, lost: lostDrafts(shown, here, present, drafts.of) } };
}
