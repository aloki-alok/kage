import { useCallback, useEffect, useRef, useState, type ReactNode, type TransitionEvent } from 'react';
import { stackLayers, type How } from './stack-layers.ts';
import { useVisibleHeight } from './useVisibleHeight.ts';
import { usePageFocus } from './usePageFocus.ts';
import styles from './PageStack.module.css';

export type StackPage = { key: string; node: ReactNode };

const SETTLED_BY_MS = 700;

function useLeft(top: StackPage, how: How) {
  const [seen, setSeen] = useState<{ key: string; left?: StackPage | undefined; how: How }>({ key: top.key, how: 'none' });
  const last = useRef(top);
  if (seen.key !== top.key) setSeen({ key: top.key, left: how === 'none' ? undefined : last.current, how });
  useEffect(() => { last.current = top; });
  const settle = useCallback(() => setSeen(now => (now.left ? { key: now.key, how: 'none' } : now)), []);
  useEffect(() => {
    if (!seen.left) return;
    const timer = setTimeout(settle, SETTLED_BY_MS);
    return () => clearTimeout(timer);
  }, [seen.left, settle]);
  return { left: seen.left, how: seen.how, settle };
}

export function PageStack({ pages, how }: { pages: readonly StackPage[]; how: How }) {
  const top = pages[pages.length - 1] ?? { key: '', node: null };
  const { left, how: moving, settle } = useLeft(top, how);
  useVisibleHeight();
  const stack = usePageFocus(top.key, how);
  const done = (event: TransitionEvent) => { if (event.target === event.currentTarget && (event.propertyName === 'transform' || event.propertyName === 'opacity')) settle(); };
  return (
    <div ref={stack} className={styles.stack}>
      {stackLayers(top, left, moving).map(({ page, role }) => (
        <div key={page.key} data-page={page.key} className={styles.page} data-role={role} inert={role === 'under' || role === 'leaving'} onTransitionEnd={done}>{page.node}</div>
      ))}
    </div>
  );
}

export function RootPage({ children, bar }: { children: ReactNode; bar: ReactNode }) {
  return <div className={styles.root}><div className={styles.content}>{children}</div>{bar}</div>;
}
