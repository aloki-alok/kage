import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './Button.tsx';
import { Spinner } from './Mark.tsx';
import styles from './Composer.module.css';

type ComposerProps = {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onAttach?: () => void;
  working?: boolean;
  busy?: boolean;
  offline?: string;
  focusOn?: string;
};

const tallest = 240;

export function Composer({ value, placeholder, onChange, onSend, onStop, onAttach, working = false, busy = false, offline, focusOn }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (focusOn !== undefined) field.current?.focus(); }, [focusOn]);
  const canSend = !offline && !busy && value.trim().length > 0;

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
  }

  return (
    <div className={styles.box} data-offline={offline ? true : undefined}>
      <textarea
        ref={field}
        className={styles.field}
        rows={1}
        value={value}
        placeholder={offline ?? placeholder}
        aria-label={placeholder}
        disabled={Boolean(offline)}
        onChange={event => onChange(event.target.value)}
        onKeyDown={sendOnEnter}
      />
      <div className={styles.row}>
        {onAttach && <IconButton label="Attach a file" onClick={onAttach} disabled={Boolean(offline)}><Icon name="plus" /></IconButton>}
        <span className={styles.hint}>↵ to send, ⇧↵ for a new line</span>
        {working && onStop
          ? <button type="button" className={styles.send} data-stop onClick={onStop} aria-label="Stop"><Icon name="stop" size={14} /></button>
          : <button type="button" className={styles.send} onClick={onSend} disabled={!canSend} aria-label="Send" aria-busy={busy || undefined}>{busy ? <Spinner cell={2} /> : <Icon name="send" size={14} />}</button>}
      </div>
    </div>
  );
}
