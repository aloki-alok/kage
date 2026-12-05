import { useEffect, type ReactNode } from 'react';
import styles from './Shell.module.css';

export type SideParts = { tools?: ReactNode; body: ReactNode; foot?: ReactNode };

type ShellProps = {
  side: SideParts;
  title: string;
  sub?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  composer?: ReactNode;
  panel?: ReactNode;
  panelOpen?: boolean;
  onClosePanel?: () => void;
};

export function Shell({ side, title, sub, tools, children, composer, panel, panelOpen = false, onClosePanel }: ShellProps) {
  useEffect(() => {
    if (!panelOpen || !onClosePanel) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      const inField = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement && event.target.value !== '';
      if (event.key === 'Escape' && !event.defaultPrevented && !inField) onClosePanel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [panelOpen, onClosePanel]);

  return (
    <div className={styles.frame}>
      <div className={styles.window} data-panel={panelOpen || undefined}>
        <nav className={styles.side} aria-label="Kage">
          <div className={styles.top} data-tauri-drag-region>{side.tools}</div>
          <div className={styles.nav}>{side.body}</div>
          {side.foot && <div className={styles.foot}>{side.foot}</div>}
        </nav>
        <main className={styles.main}>
          <header className={styles.bar} data-tauri-drag-region>
            <h1 className={styles.title} title={title}>{title}</h1>
            {sub && <span className={styles.sub}>{sub}</span>}
            {tools && <span className={styles.tools}>{tools}</span>}
          </header>
          <div className={styles.scroll} data-scroller>
            <div className={styles.column}>{children}</div>
          </div>
          {composer && <div className={styles.dock}><div className={styles.column}>{composer}</div></div>}
        </main>
        {panel && (
          <aside className={styles.panel} data-open={panelOpen || undefined} inert={!panelOpen} aria-label="Details">
            {panel}
          </aside>
        )}
      </div>
    </div>
  );
}
