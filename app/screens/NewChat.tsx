import { useState } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Composer } from '../design/Composer.tsx';
import { useAttachments } from '../design/useAttachments.ts';
import { ATTACH_LATER } from './ChatScreen.tsx';
import { Banner } from '../design/Feedback.tsx';
import { Hero } from '../design/Hero.tsx';
import { Tallies, Tally } from '../design/Tally.tsx';
import { act } from '../hub-client/chat.ts';
import type { SideRow, Sidebar } from '../hub-client/sidebar.ts';
import { usd, useSpend } from './Details.tsx';
import styles from './App.module.css';

export function greeting(hour: number) {
  return hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

function TodayAtAGlance({ sidebar, approvals, onOpen, onDecide }: { sidebar: Sidebar; approvals: number; onOpen: (row: SideRow) => void; onDecide: () => void }) {
  const spend = useSpend();
  const working = sidebar.chats.flatMap(g => g.rows).filter(r => r.mark === 'work');
  const soon = [...sidebar.jobs, ...sidebar.kagelets].filter(r => r.info?.next !== undefined && r.info.next - Date.now() < 12 * 3_600_000);
  const needs = sidebar.needs.length + approvals;
  const openFirst = (rows: SideRow[]) => (rows[0] ? () => onOpen(rows[0]!) : undefined);
  return (
    <section className={styles.glance} aria-label="Today">
      <Tallies>
        <Tally index={0} value={needs} label="need you" tone={needs ? 'needs' : undefined} onOpen={needs ? onDecide : undefined} />
        <Tally index={1} value={working.length} label="working now" onOpen={openFirst(working)} />
        <Tally index={2} value={soon.length} label="run in the next 12 h" onOpen={openFirst(soon)} />
        {spend && <Tally index={3} value={spend.today} label="spent today" format={usd} />}
      </Tallies>
    </section>
  );
}

type NewChatProps = { side: SideParts; sidebar?: Sidebar; approvals: number; onOpen: (row: SideRow) => void; onDecide: () => void; onStarted: (key: string, title: string) => void };

export function NewChat({ side, sidebar, approvals, onOpen, onDecide, onStarted }: NewChatProps) {
  const [draft, setDraft] = useState('');
  const attach = useAttachments();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function start() {
    const text = draft.trim();
    if (sending) return;
    if (attach.files.length) return setProblem(ATTACH_LATER);
    if (!text) return;
    setSending(true);
    setProblem(undefined);
    const r = await act('start', { text });
    setSending(false);
    if (!r.ok) return setProblem(r.why);
    if (!r.key) return setProblem('Started. Open it from the list on the left.');
    onStarted(r.key, text.split('\n')[0]!.slice(0, 60));
  }

  return (
    <Shell side={side} title="New chat">
      <div className={styles.welcome}>
        <Hero word="kage" />
        <p className={styles.greeting}>{greeting(new Date().getHours())}</p>
        {problem && <Banner>{problem}</Banner>}
        <Composer attach={attach} value={draft} onChange={setDraft} onSend={() => void start()} busy={sending} placeholder="What should Kage do?" focusOn="new" />
        {sidebar && <TodayAtAGlance sidebar={sidebar} approvals={approvals} onOpen={onOpen} onDecide={onDecide} />}
      </div>
    </Shell>
  );
}
