import { useRef, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Composer } from '../design/Composer.tsx';
import { useName } from '../design/named.ts';
import { KageAvatar } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { act } from '../hub-client/chat.ts';
import { NO_ANSWER } from '../hub-client/words.ts';
import { useDialogManners } from '../design/dialog-manners.ts';
import { BottomSheet } from '../design/BottomSheet.tsx';
import { usePhone } from '../design/phone.ts';
import styles from './NewChat.module.css';

export function NewChat({ show, close, started }: { show: boolean; close: () => void; started: (key: string, held?: boolean) => void }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sending = useRef(false);
  async function send() {
    if (!draft.trim() || sending.current) return;
    sending.current = true;
    setBusy(true);
    const uncertain = 'Check your chat list before trying again.';
    try {
      const result = await act('start', { text: draft.trim() }, AbortSignal.timeout(15000));
      if (!result.ok || !result.key) {
        setProblem(result.ok ? `No chat came back. ${uncertain}` : result.why === NO_ANSWER ? `No confirmation yet. ${uncertain}` : result.unreached ? `${result.why} ${uncertain}` : result.why);
        return;
      }
      setDraft('');
      started(result.key, result.held);
    } catch {
      setProblem(`Could not confirm the chat. ${uncertain}`);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return <NewChatView show={show} draft={draft} busy={busy} problem={problem} onDraft={text => { if (!busy) setDraft(text); setProblem(''); }} onSend={() => void send()} onOpenChange={next => { if (next || sending.current) return; setProblem(''); close(); }} />;
}

type ViewProps = { show: boolean; draft: string; busy: boolean; problem: string; onDraft: (text: string) => void; onSend: () => void; onOpenChange: (open: boolean) => void };

export function NewChatView(props: ViewProps) {
  const { show, draft, busy, problem, onDraft, onSend, onOpenChange } = props, name = useName();
  if (!usePhone()) return <NewChatDialog {...props} />;
  return (
    <BottomSheet open={show} onOpenChange={onOpenChange} title="New private chat" description="Replies stay in this app." tall>
      <div className={styles.sheet}>
        <KageAvatar size={42} />
        {problem && <p role="alert">{problem}</p>}
        <Composer placeholder={`Message ${name}…`} value={draft} onChange={onDraft} onSend={onSend} busy={busy} />
      </div>
    </BottomSheet>
  );
}

function NewChatDialog({ show, draft, busy, problem, onDraft, onSend, onOpenChange }: ViewProps) {
  const manners = useDialogManners(), name = useName();
  return (
    <Dialog.Root open={show} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.content} {...manners} onOpenAutoFocus={event => { manners.onOpenAutoFocus(); event.preventDefault(); document.querySelector<HTMLTextAreaElement>('[role="dialog"] [data-composer]')?.focus(); }}>
          <div className={styles.intro}>
            <KageAvatar size={42} />
            <Dialog.Title>New private chat</Dialog.Title>
            <Dialog.Description>Replies stay in this app.</Dialog.Description>
          </div>
          <Composer placeholder={`Message ${name}…`} value={draft} onChange={onDraft} onSend={onSend} busy={busy} />
          {problem && <p role="alert">{problem}</p>}
          <Dialog.Close asChild><Button tone="quiet" disabled={busy}>Cancel</Button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
