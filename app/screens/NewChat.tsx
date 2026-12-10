import { useState } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Composer } from '../design/Composer.tsx';
import { useAttachments } from '../design/useAttachments.ts';
import { ATTACH_LATER } from './ChatScreen.tsx';
import { Banner } from '../design/Feedback.tsx';
import { Cast } from '../design/Cast.tsx';
import { DownState } from '../design/DownState.tsx';
import { act } from '../hub-client/chat.ts';
import styles from './App.module.css';

export function greeting(hour: number) {
  return hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

type NewChatProps = { side: SideParts; onStarted: (key: string, title: string) => void; signedOut?: { fix: string; checking: boolean; onRetry: () => void } };

export function NewChat({ side, onStarted, signedOut }: NewChatProps) {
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

  if (signedOut) {
    return (
      <Shell side={side} title="New chat">
        <DownState title="Claude Code isn't signed in" line={signedOut.fix} checking={signedOut.checking} onRetry={signedOut.onRetry} />
      </Shell>
    );
  }
  return (
    <Shell side={side} title="New chat">
      <div className={styles.welcome}>
        <div className={styles.mark}><Cast text="kage" size="glyph" /></div>
        <p className={styles.greeting}>{greeting(new Date().getHours())}</p>
        {problem && <Banner>{problem}</Banner>}
        <Composer attach={attach} value={draft} onChange={setDraft} onSend={() => void start()} busy={sending} placeholder="What should kage do?" focusOn="new" />
      </div>
    </Shell>
  );
}
