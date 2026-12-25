import { useId } from 'react';
import { Icon } from './Icon.tsx';
import styles from './VoicePicker.module.css';

type VoiceCard<T extends string> = { value: T; label: string; about?: string };
type VoicePickerProps<T extends string> = { voices: readonly VoiceCard<T>[]; value: T; onChange: (value: T) => void; onHear: (value: T) => void; heard?: string | undefined; playing: boolean; disabled?: boolean | undefined };

export function VoicePicker<T extends string>({ voices, value, onChange, onHear, heard, playing, disabled }: VoicePickerProps<T>) {
  const group = useId();
  return (
    <fieldset className={styles.voices} disabled={disabled}>
      <legend className={styles.legend}>Voice</legend>
      {voices.map(v => {
        const mine = heard === v.value;
        return (
          <div key={v.value} className={styles.card}>
            <label className={styles.pick}>
              <input type="radio" name={group} value={v.value} checked={v.value === value} onChange={() => onChange(v.value)} />
              <b>{v.label}</b>
              {v.about && <span>{v.about}</span>}
            </label>
            <button type="button" className={styles.hear} aria-label={mine ? `Stop ${v.label}` : `Hear ${v.label}`} aria-busy={mine && !playing} onClick={() => onHear(v.value)}>
              {mine ? <Icon name="stop" size={14} /> : <Icon name="play" size={14} />}
            </button>
          </div>
        );
      })}
    </fieldset>
  );
}
