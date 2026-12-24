import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';
import { AttachChips, AttachMenu, pasteFiles, useDropFiles } from './AttachTray.tsx';
import type { Attachments } from './useAttachments.ts';
import styles from './Composer.module.css';

type ComposerProps = {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onTalk?: (() => void) | undefined;
  attach?: Attachments;
  hint?: string;
  working?: boolean;
  busy?: boolean;
  offline?: string;
  focusOn?: string;
  offer?: { text: string; onAccept: () => void } | undefined;
};

const tallest = 168;

export function Composer({ value, placeholder, onChange, onSend, onStop, onTalk, attach, hint, working = false, busy = false, offline, focusOn, offer }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (focusOn !== undefined) field.current?.focus(); }, [focusOn]);
  const filled = value.trim().length > 0 || (attach?.files.length ?? 0) > 0;
  const offered = filled || busy || offline ? undefined : offer;
  const canSend = !offline && !busy && filled;
  const dragging = useDropFiles(attach, Boolean(offline) || busy);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, tallest)}px`;
  }, [value]);

  function sendOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSend();
    else if (offered && !event.repeat) offered.onAccept();
  }

  return (
    <div className={styles.box} data-offline={offline ? true : undefined} data-drop={dragging || undefined}>
      {dragging && <div className={styles.drop} aria-hidden="true">Drop to attach</div>}
      {attach && <AttachChips attach={attach} />}
      <div className={styles.compose}>
      {attach && <AttachMenu attach={attach} offline={Boolean(offline)} />}
      <textarea
        ref={field}
        data-composer={true}
        className={styles.field}
        rows={1}
        value={value}
        placeholder={offered?.text ?? placeholder}
        data-offered={offered ? true : undefined}
        aria-label={placeholder}
        aria-description={offered ? `Enter sends: ${offered.text}` : hint ?? 'Enter sends. Shift+Enter adds a line.'}
        aria-disabled={offline ? true : undefined}
        onChange={event => onChange(event.target.value)}
        onKeyDown={sendOnEnter}
        onPaste={pasteFiles(attach)}
      />
      <div className={styles.row}>
        {working && onStop && <button type="button" className={styles.stop} onClick={onStop} aria-label="Stop work" aria-keyshortcuts="Meta+." title="Stop work (⌘.)"><Icon name="stop" size={14} />Stop</button>}
        {offered ? <button type="button" className={styles.offer} onClick={offered.onAccept} aria-label={`Send: ${offered.text}`}>Return<Icon name="up" size={16} /></button> :
        onTalk && !filled && !offline ? <button type="button" className={styles.talk} onClick={onTalk} aria-label="Call Kage" title="Call Kage"><Icon name="call" size={18} /></button> :
        <button type="button" className={styles.send} onClick={onSend} disabled={!canSend} data-hidden={!filled || Boolean(offline) || undefined} aria-label="Send" title="Send (Enter)" aria-busy={busy || undefined}><Icon name="up" size={16} /></button>}
      </div>
      </div>
    </div>
  );
}
