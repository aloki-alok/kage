import { useEffect, type ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import { IconButton } from './Button.tsx';
import styles from './Shell.module.css';

export type SideParts = { tools?: ReactNode; brand?: ReactNode; body: ReactNode; foot?: ReactNode; inbox?: ReactNode; hidden?: boolean; onShow?: () => void };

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

  const showPanel = Boolean(panel) && panelOpen;
  const right = showPanel ? panel : side.inbox;
  return (
    <div className={styles.frame}>
      <div className={styles.window} data-bare={right ? undefined : true} data-hidden={side.hidden || undefined}>
        <nav className={styles.side} aria-label="Kage" inert={side.hidden}>
          <div className={styles.top} data-tauri-drag-region>{side.tools}</div>
          {side.brand && <div className={styles.brand}>{side.brand}</div>}
          <div className={styles.nav}>{side.body}</div>
          {side.foot && <div className={styles.foot}>{side.foot}</div>}
        </nav>
        <main className={styles.main}>
          <header className={styles.bar} data-tauri-drag-region>
            <span className={styles.tools}>{side.hidden && side.onShow && <IconButton label="Show sidebar" onClick={side.onShow}><Glyph name="side" /></IconButton>}</span>
            <div className={styles.heading}>
              <h1 className={styles.title} title={title}>{title}</h1>
              {sub && <span className={styles.sub}>{sub}</span>}
            </div>
            <span className={styles.tools}>{tools}</span>
          </header>
          <div className={styles.scroll} data-scroller>
            <div className={styles.column}>{children}</div>
          </div>
          {composer && <div className={styles.dock}><div className={styles.column}>{composer}</div></div>}
        </main>
        {right && (
          <aside className={styles.right} data-kind={showPanel ? 'panel' : 'inbox'} aria-label={showPanel ? 'Details' : 'Inbox'}>
            {showPanel ? <div className={styles.card}>{right}</div> : right}
          </aside>
        )}
      </div>
    </div>
  );
}
