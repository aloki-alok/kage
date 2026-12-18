import type { ReactNode } from 'react';
import { Button } from './Button.tsx';
import styles from './Decision.module.css';

export type DecisionAnswer = { label: string; tone?: 'default' | 'outline' | 'destructive' };

type DecisionProps = { question: string; why: string; answers: readonly DecisionAnswer[]; busy?: string | undefined; chosen?: string | undefined; problem?: string | undefined; note?: string | undefined; children?: ReactNode; onAnswer: (label: string) => void };

export function DecisionCard({ question, why, answers, busy, chosen, problem, note, children, onAnswer }: DecisionProps) {
  return (
    <section className={styles.card} aria-label="Decision" data-chosen={chosen ? true : undefined}>
      <p className={styles.question}>{question}</p>
      <p className={styles.why}>{why}</p>
      {children && <div className={styles.detail}>{children}</div>}
      {chosen
        ? <p className={styles.chosen}>You chose “{chosen}”.</p>
        : <div className={styles.answers}>{answers.map((answer, i) => <Button key={answer.label} tone={answer.tone ?? (i === 0 ? 'default' : 'outline')} size="sm" busy={busy === answer.label} disabled={busy !== undefined && busy !== answer.label} onClick={() => onAnswer(answer.label)}>{answer.label}</Button>)}</div>}
      {note && <p className={styles.why}>{note}</p>}
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
    </section>
  );
}
