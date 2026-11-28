import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './Button.tsx';
import styles from './Composer.module.css';

type ComposerProps = {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onAttach?: () => void;
  working?: boolean;
  offline?: string;
};

const tallest = 240;

export function Composer({ value, placeholder, onChange, onSend, onStop, onAttach, working = false, offline }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const canSend = !offline && value.trim().length > 0;

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, tallest)}px`;
  }, [value]);

  function sendOnCommandEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && canSend) {
      event.preventDefault();
      onSend();
    }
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
        onKeyDown={sendOnCommandEnter}
      />
      <div className={styles.row}>
        {onAttach && <IconButton label="Attach a file" onClick={onAttach} disabled={Boolean(offline)}><Icon name="plus" /></IconButton>}
        <span className={styles.hint}>⌘↵ to send</span>
        {working && onStop
          ? <button type="button" className={styles.send} data-stop onClick={onStop} aria-label="Stop"><Icon name="stop" size={14} /></button>
          : <button type="button" className={styles.send} onClick={onSend} disabled={!canSend} aria-label="Send"><Icon name="send" size={14} /></button>}
      </div>
    </div>
  );
}
