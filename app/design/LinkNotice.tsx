import styles from './LinkNotice.module.css';

export function LinkNotice({ title, line }: { title: string | undefined; line: string | undefined }) {
  return (
    <div className={styles.place} role="status">
      {title && <p className={styles.notice}><b>{title}.</b> {line}</p>}
    </div>
  );
}
