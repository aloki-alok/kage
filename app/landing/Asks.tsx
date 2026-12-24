import { useState } from 'react';
import { DecisionStack, type Decision } from '../design/Decision.tsx';
import { Title } from './Title.tsx';
import styles from './landing.module.css';

type Card = Omit<Decision, 'onAnswer'>;

const CARDS: readonly Card[] = [
  { id: 'refund', question: 'Refund $1,240 to order 88213?', from: 'Kage', icon: 'channel', accent: 'violet', buttons: true, detail: 'The money leaves today and can’t be called back.', answers: [{ label: 'Refund it' }, { label: 'Don’t', tone: 'outline' }] },
  { id: 'mail', question: 'Send the price change to 412 customers?', from: 'Kage', icon: 'mail', accent: 'blue', buttons: true, detail: 'An email can’t be unsent.', answers: [{ label: 'Send it' }, { label: 'Show me first', tone: 'outline' }] },
  { id: 'drop', question: 'Delete the old orders table?', from: 'Kage', icon: 'words', accent: 'ember', buttons: true, detail: 'The last backup is from 02:00 today.', answers: [{ label: 'Delete it', tone: 'destructive' }, { label: 'Keep it', tone: 'outline' }] },
];

export function Asks() {
  const [said, setSaid] = useState<Record<string, string>>({});
  return (
    <section className={styles.scene} data-sky="gold">
      <div className={styles.words}>
        <Title>It stops and asks when it matters</Title>
        <p>Refunds, deletes, deploys and other risky steps wait for your yes. A teammate can ask Kage for work, but only you can approve a risky step.</p>
      </div>
      <div className={styles.asks}>
        {CARDS.map((card, i) => (
          <div key={card.id} className={styles.askCard} data-cast={24 + i * 20} data-round="18">
            <DecisionStack decisions={said[card.id] ? [] : [{ ...card, onAnswer: label => setSaid(now => ({ ...now, [card.id]: label })) }]} done={said[card.id] ? [{ id: card.id, text: `${card.question} You said: ${said[card.id]}` }] : []} />
          </div>
        ))}
      </div>
    </section>
  );
}
