import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { advanceTo, leavesChat, lostDrafts, waitsHere, type Choice } from '../hub-client/answer-place.ts';
import { act } from '../hub-client/chat.ts';
import { holdReloadWhile } from '../hub-client/live.ts';
import { onReached } from '../hub-client/reached.ts';
import { rowId, waitRow, waitsOf, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import { watchLeaving } from '../host/leaving.ts';
import { readPref } from '../host/prefs.ts';
import { useAnswerDrafts, writeAnswerDraft } from './answer-drafts.ts';
import { createAnswers } from './answers.ts';

const answers = createAnswers({ act, dismissed: id => writeAnswerDraft(id, '') });
holdReloadWhile(answers.holding);
onReached(answers.reached);
watchLeaving(answers.flush);
const draftOf = (id: string) => readPref(`kage.answer.${id}`) ?? '';

type Here = { sidebar: Sidebar; asks: readonly SideRow[]; cards: AppCard[]; row: SideRow; chat: string; pendingSent: boolean; onAdvance: (row: SideRow) => void; phone?: boolean; list?: string };

export function useAnswered(sidebar: Sidebar | undefined, listed: AppCard[] | undefined) {
  useSyncExternalStore(answers.watch, answers.snapshot);
  useEffect(() => {
    if (sidebar && listed) answers.settle(new Set(waitsOf(sidebar, sidebar.needs, listed).map(w => w.id)), draftOf);
  }, [sidebar?.needs, listed]);
  const waits = answers.open(sidebar ? waitsOf(sidebar, sidebar.needs, listed ?? []) : []);
  const kept = new Set<unknown>(waits.map(w => w.need ?? w.card));
  return { waits, asks: (sidebar?.needs ?? []).filter(n => kept.has(n)), cards: (listed ?? []).filter(c => kept.has(c)) };
}

function useAdvanced(here: string) {
  const [advanced, setAdvanced] = useState<string>();
  useEffect(() => setAdvanced(to => (to === here ? to : undefined)), [here]);
  return [advanced === here, setAdvanced] as const;
}

export function useWaits({ sidebar, asks, cards, row, chat, pendingSent, onAdvance, phone = false, list }: Here) {
  const entries = useSyncExternalStore(answers.watch, answers.snapshot);
  const drafts = useAnswerDrafts(), here = rowId(row);
  const [replacing, setAdvanced] = useAdvanced(here);
  const all = waitsOf(sidebar, asks, cards), left = answers.open(all);
  const inChat = (w: Wait) => w.key === chat || (w.row !== undefined && rowId(w.row) === here);
  const mine = waitsHere(left, { main: row.kind === 'main', phone, inChat });
  const latest = useRef({ left, inChat, here });
  latest.current = { left, inChat, here };
  answers.see(mine, list ?? here);
  const present = new Set([...all.map(w => w.id), ...[...entries].flatMap(([id, e]) => (e.state === 'refused' ? [] : [id]))]);

  async function onAct(w: Wait, choice: Choice) {
    const r = await answers.send(w, choice, chat);
    if (!r?.ok || choice.by === 'dismiss') return;
    drafts.write(w.id, '');
    const now = latest.current;
    if (row.kind === 'main' || r.held || !leavesChat(w, choice) || now.here !== here) return;
    const next = waitRow(advanceTo(now.left, w.id, now.inChat));
    if (!next) return;
    setAdvanced(rowId(next));
    onAdvance(next);
  }

  const questions = mine.filter(w => w.kind === 'question');
  const full = pendingSent && questions.length ? mine.filter(w => w.kind === 'card') : mine;
  return { mine, questions, stack: { full, done: answers.done(chat), tried: answers.tried(), drafts, onAct, replacing, undo: answers.undo, lost: lostDrafts(answers.shown(), list ?? here, present, drafts.of) } };
}
