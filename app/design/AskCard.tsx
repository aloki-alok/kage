import type { ReactNode } from 'react';
import { Mark } from './Mark.tsx';
import { Dep } from './Label.tsx';
import styles from './AskCard.module.css';

type AskCardProps = {
  tag: string;
  question: string;
  why?: string;
  actions: ReactNode;
  waiting?: number;
  children?: ReactNode;
};

export function AskCard({ tag, question, why, actions, waiting = 1, children }: AskCardProps) {
  return (
    <section className={styles.card} data-stacked={waiting > 1 || undefined} aria-label={question}>
      <div className={styles.text}>
        <div className={styles.tag}><Mark kind="needs" /><Dep>{tag}</Dep></div>
        <div className={styles.question}>{question}</div>
        {why && <div className={styles.why}>{why}</div>}
      </div>
      {children && <div className={styles.detail}>{children}</div>}
      <div className={styles.actions}>{actions}</div>
    </section>
  );
}

export function AnsweredAsk({ text }: { text: string }) {
  return <div className={styles.answered}><Mark kind="done" /><Dep>{text}</Dep></div>;
}
