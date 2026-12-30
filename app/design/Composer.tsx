import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Icon } from './Icon.tsx';
import { useName } from './named.ts';
import { AttachChips, AttachMenu, pasteFiles, useDropFiles } from './AttachTray.tsx';
import { onTouch } from './phone.ts';
import { sendsOnEnter } from './composer-keys.ts';
import { unlessBusy } from './guard.ts';
import type { Attachments } from './useAttachments.ts';
import styles from './Composer.module.css';

type ComposerProps = {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  stopping?: boolean;
  onTalk?: (() => void) | undefined;
  attach?: Attachments;
  hint?: string;
  working?: boolean;
  busy?: boolean;
  offline?: string;
  focusOn?: string;
  offer?: { text: string; onAccept: (key: { held: boolean }) => void } | undefined;
};

const tallest = 168;

function keepTyping(event: PointerEvent) {
  if (event.pointerType === 'touch' && event.target instanceof Element && event.target.closest('button')) event.preventDefault();
}

function useFitHeight(field: RefObject<HTMLTextAreaElement | null>, value: string, words: string | undefined) {
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    let width = 0;
    const fit = () => {
      width = el.clientWidth;
      if (words) el.value = words;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, tallest)}px`;
      if (words) el.value = '';
    };
    fit();
    const watch = new ResizeObserver(() => { if (el.clientWidth !== width) fit(); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [field, value, words]);
}

export function Composer({ value, placeholder, onChange, onSend, onStop, stopping = false, onTalk, attach, hint, working = false, busy = false, offline, focusOn, offer }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null), call = `Call ${useName()}`;
  useEffect(() => { if (focusOn !== undefined && !onTouch()) field.current?.focus(); }, [focusOn]);
  const filled = value.trim().length > 0 || (attach?.files.length ?? 0) > 0;
  const offered = value || filled || busy || offline ? undefined : offer;
  const canSend = !offline && !busy && filled;
  const dragging = useDropFiles(attach, Boolean(offline));

  useFitHeight(field, value, offered?.text);

  function sendOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!sendsOnEnter({ key: event.key, shiftKey: event.shiftKey, composing: event.nativeEvent.isComposing }, onTouch())) return;
    event.preventDefault();
    if (canSend) onSend();
    else offered?.onAccept({ held: event.repeat });
  }

  return (
    <div className={styles.box} data-box data-offline={offline ? true : undefined} data-drop={dragging || undefined} onPointerDown={keepTyping}>
      {dragging && <div className={styles.drop} aria-hidden="true">Drop to attach</div>}
      {attach && <AttachChips attach={attach} />}
      <div className={styles.compose}>
      {attach && <AttachMenu attach={attach} offline={Boolean(offline)} />}
      <textarea
        ref={field}
        data-composer={true}
        dir="auto"
        className={styles.field}
        rows={1}
        value={value}
        placeholder={offered?.text ?? placeholder}
        data-offered={offered ? true : undefined}
        aria-label={placeholder}
        aria-description={offered ? (onTouch() ? undefined : `Enter sends: ${offered.text}`) : onTouch() ? hint?.replace(' Enter sends.', '') : hint ?? 'Enter sends. Shift+Enter adds a line.'}
        enterKeyHint={onTouch() ? 'enter' : 'send'}
        aria-disabled={offline ? true : undefined}
        onChange={event => onChange(event.target.value)}
        onKeyDown={sendOnEnter}
        onPaste={pasteFiles(attach)}
      />
      <div className={styles.row}>
        {working && onStop && <button type="button" className={styles.stop} onClick={unlessBusy(stopping, onStop)} aria-label={stopping ? 'Stopping work' : 'Stop work'} aria-busy={stopping || undefined} aria-disabled={stopping || undefined} aria-keyshortcuts="Meta+." title="Stop work (⌘.)"><Icon name="stop" size={14} />{stopping ? 'Stopping' : 'Stop'}</button>}
        {offered ? <button type="button" className={styles.offer} onClick={() => offered.onAccept({ held: false })} aria-label={`Return, send: ${offered.text}`}>Return<Icon name="up" size={16} /></button> :
        onTalk && !filled && !offline ? <button type="button" className={styles.talk} onClick={onTalk} aria-label={call} title={call}><Icon name="voice" size={20} /></button> :
        <button type="button" className={styles.send} onClick={unlessBusy(busy, onSend)} disabled={!canSend && !busy} aria-disabled={busy || undefined} data-hidden={!filled || Boolean(offline) || undefined} aria-label="Send" title={onTouch() ? 'Send' : 'Send (Enter)'} aria-busy={busy || undefined}><Icon name="up" size={16} /></button>}
      </div>
      </div>
    </div>
  );
}
