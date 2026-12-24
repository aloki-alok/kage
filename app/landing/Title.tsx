import styles from './landing.module.css';

export function Title({ children }: { children: string }) {
  return <h2 className={styles.title}>{children.split(' ').map((word, i) => <span key={i}><span data-letters data-cast="20">{word}</span>{' '}</span>)}</h2>;
}
