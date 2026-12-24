import { useState } from 'react';
import { Markdown } from '../design/Chat.tsx';
import { ListRow, type ListRowData } from '../design/ListRow.tsx';
import { StepsLine } from '../design/Steps.tsx';
import { KageTurn, OwnerTurn } from '../design/Thread.tsx';
import { Title } from './Title.tsx';
import styles from './landing.module.css';

type Door = { row: ListRowData; ask: string; did: string; answer: string };

const DOORS: readonly Door[] = [
  { row: { id: 'slack', icon: 'channel', accent: 'violet', title: 'Why did signups drop on Tuesday?', time: '11:52', place: 'Slack, in #growth' }, ask: '@kage why did signups drop on Tuesday?', did: 'Read the signup log and 2 pull requests', answer: 'The phone field became required at 10:40 on Tuesday. Most people who left stopped at that field. The change is one line, and I can make it optional again.' },
  { row: { id: 'whatsapp', icon: 'dm', accent: 'green', title: 'Send me the slides from yesterday', time: '12:04', place: 'WhatsApp' }, ask: 'Send me the slides from yesterday', did: 'Found 1 file on this Mac', answer: 'Here is `roadmap-review.pdf`, 14 pages. It is the copy you saved at 18:20.' },
  { row: { id: 'mail', icon: 'mail', accent: 'blue', title: 'The June invoice has the wrong address', time: '12:15', place: 'Email' }, ask: 'Can you fix the address on the June invoice and send it back?', did: 'Changed 1 invoice', answer: 'The new invoice is ready with the Lisbon address. I will reply with it once you approve the email.' },
  { row: { id: 'github', icon: 'code', accent: 'teal', title: 'Review the retry change', time: '12:31', place: 'GitHub, in a pull request' }, ask: '@kage review this', did: 'Read 6 files and ran the tests', answer: 'One problem: the third retry waits 0 seconds, because the list of waits has 2 entries. The rest is fine.' },
  { row: { id: 'meet', icon: 'meet', accent: 'honey', title: 'Join the planning call and take notes', time: '13:00', place: 'Google Meet' }, ask: 'Join this call and take notes', did: 'Listened for 28 minutes', answer: 'Two decisions and three tasks. The launch moves to the 14th, and the pricing page needs an owner.' },
];

export function Doors() {
  const [open, setOpen] = useState('slack');
  const door = DOORS.find(d => d.row.id === open) ?? DOORS[0]!;
  return (
    <section className={styles.scene} data-sky="noon">
      <div className={styles.words}>
        <Title>Ask from wherever you already are</Title>
        <p>Kage answers in the place you asked. Every task also lands in one list in the app.</p>
      </div>
      <div className={styles.doors}>
        <ul className={styles.pinned} aria-label="Places you can ask from">
          {DOORS.map(d => <li key={d.row.id} data-cast={d.row.id === open ? 46 : 16} data-round="16" data-open={d.row.id === open || undefined}><ListRow row={d.row} current={d.row.id === open} onSelect={() => setOpen(d.row.id)} /></li>)}
        </ul>
        <div className={styles.sheet} data-cast="34" data-round="18" aria-live="polite">
          <div key={door.row.id} className={styles.swap}>
            <OwnerTurn>{door.ask}</OwnerTurn>
            <KageTurn><StepsLine summary={door.did} steps={[]} /><Markdown text={door.answer} /></KageTurn>
          </div>
        </div>
      </div>
    </section>
  );
}
