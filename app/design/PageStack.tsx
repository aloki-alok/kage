import { useCallback, useEffect, useRef, useState, type ReactNode, type TransitionEvent } from 'react';
import { stackLayers, type How } from './stack-layers.ts';
import { useVisibleHeight } from './useVisibleHeight.ts';
import { usePageFocus } from './usePageFocus.ts';
import styles from './PageStack.module.css';

export type StackPage = { key: string; node: ReactNode };

const SETTLED_BY_MS = 700;

function useLeft(top: StackPage, how: How) {
  const seen = useRef<{ top: StackPage; left?: StackPage | undefined; how: How }>({ top, how: 'none' });
  const [, redraw] = useState(0);
  if (seen.current.top.key !== top.key) seen.current = { top, left: how === 'none' ? undefined : seen.current.top, how };
  else seen.current.top = top;
  const { left } = seen.current;
  const settle = useCallback(() => {
    if (!seen.current.left) return;
    seen.current = { top: seen.current.top, how: 'none' };
    redraw(n => n + 1);
  }, []);
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(settle, SETTLED_BY_MS);
    return () => clearTimeout(timer);
  }, [left, settle]);
  return { left, how: seen.current.how, settle };
}

export function PageStack({ pages, how, noticed = false }: { pages: readonly StackPage[]; how: How; noticed?: boolean }) {
  const top = pages[pages.length - 1] ?? { key: '', node: null };
  const { left, how: moving, settle } = useLeft(top, how);
  useVisibleHeight();
  const stack = usePageFocus(top.key, how);
  const done = (event: TransitionEvent) => { if (event.target === event.currentTarget && (event.propertyName === 'transform' || event.propertyName === 'opacity')) settle(); };
  return (
    <div ref={stack} className={styles.stack} data-noticed={noticed || undefined}>
      {stackLayers(top, left, moving).map(({ page, role }) => (
        <div key={page.key} data-page={page.key} className={styles.page} data-role={role} inert={role === 'under' || role === 'leaving'} onTransitionEnd={done}>{page.node}</div>
      ))}
    </div>
  );
}

export function RootPage({ children, bar }: { children: ReactNode; bar: ReactNode }) {
  return <div className={styles.root}><div className={styles.content}>{children}</div>{bar}</div>;
}
