import { ListRow, type ListRowData } from '../design/ListRow.tsx';
import { RunsStrip } from '../design/RunsStrip.tsx';
import { Title } from './Title.tsx';
import styles from './landing.module.css';

type Watch = { row: ListRowData; runs: string };
const none = () => undefined;

const WATCHES: readonly Watch[] = [
  { row: { id: 'backup', icon: 'sched', accent: 'indigo', title: 'Check that the backup finished', time: '02:00', place: 'Runs every night at 2:00' }, runs: 'ooooooooooooooooooooooo' },
  { row: { id: 'errors', icon: 'watch', accent: 'ember', title: 'Watch checkout for new errors', time: '03:10', place: 'Found one at 03:10 and opened a fix', needs: true }, runs: 'ooooooooooooooooooooxoo' },
  { row: { id: 'digest', icon: 'sched', accent: 'honey', title: 'Write the morning digest', time: '07:30', place: 'Runs every weekday at 7:30' }, runs: 'oooooooxoooooooooooooo' },
];

export function Night() {
  return (
    <section className={styles.scene} data-sky="night">
      <div className={styles.words}>
        <Title>It keeps watch while you sleep</Title>
        <p>Tell Kage what to look after and how often. Claude wakes up only when something changes, so a quiet night uses none of your plan.</p>
      </div>
      <ul className={styles.watches} aria-label="Watches that ran last night">
        {WATCHES.map((w, i) => <li key={w.row.id} data-cast={20 + i * 14} data-round="18"><ListRow row={w.row} onSelect={none} /><RunsStrip runs={w.runs} size="large" /></li>)}
      </ul>
    </section>
  );
}
