import { useId } from 'react';
import { Icon } from '../design/Icon.tsx';
import { clockTime } from '../hub-client/age-label.ts';
import styles from './Details.module.css';

export function NextCheck({ at, title, open }: { at: number; title?: string; open?: () => void }) {
  const date = new Date(at);
  const id = useId();
  const fraction = (date.getHours() + date.getMinutes() / 60) / 24;
  const x = 10 + 270 * fraction;
  const y = 48 - 112 * fraction * (1 - fraction);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const day = date.toDateString() === today.toDateString() ? 'Today' : date.toDateString() === tomorrow.toDateString() ? 'Tomorrow' : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const time = clockTime(date);
  const content = <>
    <svg viewBox="0 0 290 112" className={styles.horizon} aria-hidden="true">
      <defs><radialGradient id={id}><stop stopColor="#ffcb77" stopOpacity=".62"/><stop offset="1" stopColor="#ffcd85" stopOpacity="0"/></radialGradient></defs>
      <path d="M10 48Q145 -8 280 48" fill="none" stroke="#fff" strokeDasharray="1 5" strokeLinecap="round" opacity=".55" strokeWidth="1.6"/>
      <g transform={`translate(${x} ${y})`}><circle r="57" fill={`url(#${id})`}/><circle r="10" fill="#ffac48"/><circle r="7.5" fill="#ffe0a1"/></g>
      <path fill="#515d71" d="M0 76Q24 68 43 76T87 78Q114 62 136 74T201 71Q246 45 290 60V112H0Z"/>
      <path fill="#3f495f" d="M0 62Q32 55 65 74T143 85T216 84Q249 86 290 68V112H0Z"/>
      <path fill="#30394c" d="M0 80Q34 65 82 86T177 93T247 82T290 71V112H0Z"/>
    </svg>
    <span className={styles.when}><span>Next check</span><time dateTime={date.toISOString()}>{day}, {time}</time>{open && <Icon name="next" />}</span>
  </>;
  return <div>{title && <h3 className={styles.upcoming}>{title}</h3>}
    {open ? <button type="button" className={styles.check} onClick={open}>{content}</button> : <div className={styles.check}>{content}</div>}
  </div>;
}
