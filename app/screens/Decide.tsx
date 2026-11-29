import { useEffect, useState, type ReactNode } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { AskCard } from '../design/AskCard.tsx';
import { Button } from '../design/Button.tsx';
import { Composer } from '../design/Composer.tsx';
import { Banner } from '../design/Feedback.tsx';
import { Party } from '../design/Party.tsx';
import { Shell } from '../design/Shell.tsx';
import { act } from '../hub-client/chat.ts';
import { answerFor, decisionQueue, nextAfter, pick, sameThread, stillListed, type Decision } from '../hub-client/decisions.ts';
import { rowId, type SideRow, type Sidebar } from '../hub-client/sidebar.ts';
import { ApprovalCard } from './ApprovalCard.tsx';
import styles from './App.module.css';

export function useDecisions(sidebar: Sidebar | undefined, cards: readonly AppCard[]) {
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<{ id?: string; index: number }>({ index: 0 });
  const needs = sidebar?.needs ?? [];
  const listed = [...cards.map(c => `card:${c.id}`), ...needs.map(rowId)];
  const listedKey = listed.join('\n');
  useEffect(() => setAnswered(before => stillListed(before, listedKey.split('\n'))), [listedKey]);

  const queue = decisionQueue(needs, cards, answered);
  const index = pick(queue, at.id, at.index);
  return {
    queue, index, current: queue[index],
    goTo: (id?: string) => setAt({ id: id ?? queue[0]?.id, index: 0 }),
    go(step: number) {
      if (queue.length < 2) return;
      const next = (index + step + queue.length) % queue.length;
      setAt({ id: queue[next]!.id, index: next });
    },
    done(decision: Decision) {
      const closed = sameThread(queue, decision);
      setAnswered(before => new Set([...before, ...closed]));
      setAt({ id: nextAfter(queue.filter(d => d.id === decision.id || !closed.includes(d.id)), decision.id, index), index });
    },
  };
}

export type Decisions = ReturnType<typeof useDecisions>;

const SETTLE_MS = 500;

function useSettled(id: string | undefined) {
  const [settled, setSettled] = useState<string>();
  useEffect(() => {
    setSettled(undefined);
    const timer = setTimeout(() => setSettled(id), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return id !== undefined && settled === id;
}

function useMoveKeys(go: (step: number) => void) {
  useEffect(() => {
    const steps: Record<string, number> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 };
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      const step = steps[e.key];
      if (!step || e.metaKey || e.ctrlKey || e.altKey || typing) return;
      e.preventDefault();
      go(step);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
}

type AskProps = { decision: Extract<Decision, { kind: 'ask' }>; sending?: string; onAnswer: (text: string) => void; onSkip?: () => void; onOpen: () => void };

function Ask({ decision, sending, onAnswer, onSkip, onOpen }: AskProps) {
  const busy = sending !== undefined;
  const tag = [decision.row.sub, decision.row.meta && `waiting ${decision.row.meta}`].filter(Boolean).join(' · ');
  return (
    <AskCard tag={tag || 'Kage asked you'} question={decision.row.title} actions={<>
      <Button tone="quiet" onClick={onOpen}>Open chat</Button>
      {onSkip && <Button tone="quiet" onClick={onSkip} disabled={busy}>Skip</Button>}
      <Button onClick={() => onAnswer('No')} busy={sending === 'No'} disabled={busy}>No</Button>
      <Button tone="primary" onClick={() => onAnswer('Yes')} busy={sending === 'Yes'} disabled={busy}>Yes</Button>
    </>} />
  );
}

type DecideProps = {
  nav: ReactNode; navFoot: ReactNode; decisions: Decisions;
  placeOf: (key: string) => string | undefined; onCardAnswered: (id: string) => void; onOpenChat: (row: SideRow) => void;
};

export function Decide({ nav, navFoot, decisions, placeOf, onCardAnswered, onOpenChat }: DecideProps) {
  const { queue, index, current, go, done } = decisions;
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [sending, setSending] = useState<string>();
  const settled = useSettled(current?.id);
  const draft = current ? drafts[current.id] ?? '' : '';
  const [problem, setProblem] = useState<string>();
  useMoveKeys(step => { go(step); setProblem(undefined); });

  async function answer(text: string) {
    if (current?.kind !== 'ask' || !settled || sending !== undefined || !text.trim()) return;
    setSending(text);
    setProblem(undefined);
    const r = await act('tell', { key: current.row.key, text: answerFor(current.row.title, text, sameThread(queue, current).length) });
    setSending(undefined);
    if (!r.ok) return setProblem(r.why);
    setDrafts(({ [current.id]: _sent, ...rest }) => rest);
    done(current);
  }

  const ask = current?.kind === 'ask' ? current : undefined;
  return (
    <Shell nav={nav} navFoot={navFoot} title="Needs you" sub={current && `${index + 1} of ${queue.length}`}
      composer={ask && <Composer value={draft} onChange={text => current && setDrafts(d => ({ ...d, [current.id]: text }))} onSend={() => void answer(draft)} busy={sending !== undefined} placeholder="Or answer in your own words" />}>
      {problem && <div className={styles.banner}><Banner>{problem}</Banner></div>}
      {!current && <Party word="done">Nothing waits on you.</Party>}
      <fieldset className={styles.decision} disabled={!settled}>
      {current?.kind === 'card' && <ApprovalCard key={current.id} card={current.card} place={placeOf(current.card.key)} onAnswered={id => { onCardAnswered(id); done(current); }} />}
      {ask && <Ask key={ask.id} decision={ask} sending={sending} onAnswer={text => void answer(text)} onSkip={queue.length > 1 ? () => go(1) : undefined} onOpen={() => onOpenChat(ask.row)} />}
      </fieldset>
    </Shell>
  );
}
