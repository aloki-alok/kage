import { Button } from './Button.tsx';
import styles from './HandledList.module.css';

export type HandledItem = { id: string; question: string; why: string; from?: string | undefined; age: string; busy: boolean; problem?: string | undefined; onReopen: () => void };

export function HandledList({ items }: { items: readonly HandledItem[] }) {
  if (!items.length) return null;
  return (
    <section className={styles.handled} aria-labelledby="handled-title">
      <h2 id="handled-title">Handled without your answer</h2>
      <ul>
        {items.map(i => (
          <li key={i.id} data-handled={i.id}>
            <div className={styles.words}>
              <b dir="auto">{i.question}</b>
              <span>{i.why}</span>
              <span className={styles.from}>{i.from && <bdi>{i.from}</bdi>} <time>{i.age}</time></span>
              {i.problem && <em role="alert">{i.problem}</em>}
            </div>
            <Button size="sm" tone="outline" busy={i.busy} aria-label={`Still needs me: ${i.question}`} onClick={i.onReopen}>Still needs me</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
