import { Icon } from '../design/Icon.tsx';
import { clockTime } from '../hub-client/age-label.ts';
import styles from './Details.module.css';

export function NextCheck({ at, title, open }: { at: number; title?: string; open?: () => void }) {
  const date = new Date(at);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const day = date.toDateString() === today.toDateString() ? 'Today' : date.toDateString() === tomorrow.toDateString() ? 'Tomorrow' : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const time = clockTime(date);
  const content = <>
    <span className={styles.when}><span>Next check</span><time dateTime={date.toISOString()}>{day}, {time}</time>{open && <Icon name="next" />}</span>
  </>;
  return <div>{title && <h3 className={styles.upcoming}>{title}</h3>}
    {open ? <button type="button" className={styles.check} onClick={open}>{content}</button> : <div className={styles.check}>{content}</div>}
  </div>;
}
