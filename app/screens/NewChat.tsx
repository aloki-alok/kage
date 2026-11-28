import { useState, type ReactNode } from 'react';
import { Shell } from '../design/Shell.tsx';
import { Composer } from '../design/Composer.tsx';
import { Banner, EmptyState } from '../design/Feedback.tsx';
import { act } from '../hub-client/chat.ts';
import styles from './App.module.css';

export function NewChat({ nav, tools, onStarted }: { nav: ReactNode; tools: ReactNode; onStarted: (key: string, title: string) => void }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function start() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setProblem(undefined);
    const r = await act('start', { text });
    setSending(false);
    if (!r.ok) return setProblem(r.why);
    if (!r.key) return setProblem('Kage started the chat but did not say where it is. Look for it on the left.');
    onStarted(r.key, text.split('\n')[0]!.slice(0, 60));
  }

  return (
    <Shell nav={nav} title="New chat" sub="Mac" tools={tools}
      composer={<Composer value={draft} onChange={setDraft} onSend={() => void start()} busy={sending} placeholder="Ask Kage anything" />}>
      {problem && <div className={styles.banner}><Banner>{problem}</Banner></div>}
      <EmptyState glyph="hi" lead="Start a chat">Ask Kage anything. This chat stays on your Mac, and Kage answers here.</EmptyState>
    </Shell>
  );
}
