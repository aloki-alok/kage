import type { ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import styles from './AskCard.module.css';

type AskCardProps = {
  tag: string;
  question: string;
  why?: string;
  actions: ReactNode;
  children?: ReactNode;
};

export function AskCard({ tag, question, why, actions, children }: AskCardProps) {
  return (
    <section className={styles.card} aria-label={question}>
      <div className={styles.head}>
        <span className={styles.tile}><Glyph name="needs" /></span>
        <div className={styles.text}>
          <div className={styles.question}>{question}</div>
          <div className={styles.source}>{tag}</div>
          {why && <div className={styles.why}>{why}</div>}
        </div>
      </div>
      {children && <div className={styles.detail}>{children}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}

export function AnsweredAsk({ text }: { text: string }) {
  return <div className={styles.answered}><span className={styles.tile}><Glyph name="done" /></span><span>{text}</span></div>;
}
