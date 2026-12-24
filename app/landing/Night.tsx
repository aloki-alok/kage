import { useState } from 'react';
import { ListRow, type ListRowData } from '../design/ListRow.tsx';
import { RunsStrip } from '../design/RunsStrip.tsx';
import { Title } from './Title.tsx';
import styles from './landing.module.css';

type Watch = { row: ListRowData; runs: string; last: string };

const WATCHES: readonly Watch[] = [
  { row: { id: 'backup', icon: 'sched', accent: 'indigo', title: 'Check that the backup finished', time: '02:00', place: 'Runs every night at 2:00' }, runs: 'ooooooooooooooooooooooo', last: 'The last backup finished at 02:00 and opens cleanly.' },
  { row: { id: 'errors', icon: 'watch', accent: 'ember', title: 'Watch checkout for new errors', time: '03:10', place: 'Found one at 03:10 and opened a fix', needs: true }, runs: 'ooooooooooooooooooooxoo', last: 'One new error since 03:10. The fix waits for your yes.' },
  { row: { id: 'digest', icon: 'sched', accent: 'honey', title: 'Write the morning digest', time: '07:30', place: 'Runs every weekday at 7:30' }, runs: 'oooooooxoooooooooooooo', last: 'Sent at 07:30, with four things from last night.' },
];

export function Night() {
  const [open, setOpen] = useState('errors');
  return (
    <section className={styles.scene} data-sky="night">
      <div className={styles.words}>
        <Title>It keeps watch while you sleep</Title>
        <p>Tell Kage what to look after and how often. It can use a plain check that wakes Claude only when something changes, so quiet nights cost little.</p>
      </div>
      <ul className={styles.watches} aria-label="Watches that ran last night">
        {WATCHES.map((w, i) => <li key={w.row.id} data-cast={20 + i * 14} data-round="18"><ListRow row={w.row} current={open === w.row.id} onSelect={() => setOpen(w.row.id)} /><RunsStrip runs={w.runs} size="large" /><p className={styles.last} data-shown={open === w.row.id}>{w.last}</p></li>)}
      </ul>
    </section>
  );
}
