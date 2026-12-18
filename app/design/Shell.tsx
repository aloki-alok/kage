import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { IconButton } from './Button.tsx';
import { Resizer } from './Resizer.tsx';
import { CHAT_MIN, PANEL, SIDE } from './resize.ts';
import styles from './Shell.module.css';

export type SideParts = { tools?: ReactNode; body: ReactNode; foot?: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void };

export type PaneSizes = { side: number; panel: number; set: (which: 'side' | 'panel', px: number | undefined) => void };
export const PaneSizesContext = createContext<PaneSizes>({ side: SIDE.fallback, panel: PANEL.fallback, set: () => {} });

type ShellProps = {
  side: SideParts;
  title: string;
  identity?: ReactNode;
  sub?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  composer?: ReactNode;
  panel?: ReactNode;
  panelOpen?: boolean;
  onTogglePanel?: () => void;
};

function usePanelFocus(open: boolean, panelRef: RefObject<HTMLElement | null>) {
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      const raf = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[data-panel-close]')?.focus());
      return () => cancelAnimationFrame(raf);
    }
    const el = opener.current as HTMLElement | null;
    opener.current = null;
    if (el?.isConnected) el.focus();
  }, [open, panelRef]);
}

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(max-width: 1099px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

function PanelLeftIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9.5 4v16" /></svg>;
}

function usePanelMotion(panelOpen: boolean, onTogglePanel?: () => void) {
  const [mounted, setMounted] = useState(panelOpen);
  useEffect(() => {
    if (!mounted && !panelOpen) return;
    if (panelOpen || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setMounted(panelOpen);
      return;
    }
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [panelOpen, mounted]);
  useEffect(() => {
    if (!panelOpen || !onTogglePanel) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      const inField = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement && event.target.value !== '';
      if (event.key === 'Escape' && !event.defaultPrevented && !inField) onTogglePanel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [panelOpen, onTogglePanel]);

  return panelOpen || mounted;
}

function ChatTitle({ title, identity, panelId, open, toggle }: { title: string; identity: ReactNode; panelId: string; open: boolean; toggle?: () => void }) {
  if (!toggle) return <h1 className={styles.title} title={title}>{identity}<span>{title}</span></h1>;
  return (
    <h1 className={styles.title}>
      <button type="button" className={styles.trigger} title={title} aria-label={title + (open ? ', hide details' : ', show details')} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={toggle}>
        {identity}<span>{title}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </h1>
  );
}

export function Shell({ side, title, identity, sub, tools, children, composer, panel, panelOpen = false, onTogglePanel }: ShellProps) {
  const panelId = useId();
  const showPanel = Boolean(panel) && panelOpen;
  const mounted = usePanelMotion(showPanel, onTogglePanel);
  const sizes = useContext(PaneSizesContext);
  const widths = { '--chat-min': `${CHAT_MIN}px`, '--side-w': `${sizes.side}px`, '--panel-w': `${sizes.panel}px` } as CSSProperties;
  const win = useRef<HTMLDivElement>(null), nav = useRef<HTMLElement>(null), main = useRef<HTMLElement>(null), aside = useRef<HTMLElement>(null);
  const narrow = useNarrow(), overlay = showPanel && narrow;
  usePanelFocus(overlay, aside);
  const wide = (el: { current: HTMLElement | null }) => el.current?.getBoundingClientRect().width ?? 0;
  const live = (name: string) => (px: number) => win.current?.style.setProperty(name, `${px}px`);
  const sideFit = () => ({ width: wide(nav), room: wide(nav) + wide(main) - CHAT_MIN });
  const panelFit = () => {
    const floating = aside.current ? getComputedStyle(aside.current).position === 'absolute' : false;
    return { width: wide(aside), room: floating ? wide(main) - 16 : wide(aside) + wide(main) - CHAT_MIN };
  };
  return (
    <div className={styles.frame}>
      <div ref={win} className={styles.window} style={widths} data-bare={showPanel ? undefined : true} data-hidden={side.hidden || undefined}>
        <nav ref={nav} className={styles.side} aria-label="Kage" inert={side.hidden || overlay}>
          <div className={styles.top} data-tauri-drag-region>{side.tools}</div>
          <div className={styles.nav}>{side.body}</div>
          {side.foot && <div className={styles.foot}>{side.foot}</div>}
          <Resizer label="Resize sidebar" pane={SIDE} width={sizes.side} edge="right" fit={sideFit} onMove={live('--side-w')} onDone={px => { live('--side-w')(px ?? SIDE.fallback); sizes.set('side', px); }} />
        </nav>
        <main ref={main} className={styles.main} inert={overlay}>
          <header className={styles.bar} data-tauri-drag-region>
            <span className={styles.tools}>{(side.hidden ? side.onShow : side.onHide) && <IconButton label={side.hidden ? 'Show sidebar' : 'Hide sidebar'} pressed={!side.hidden} onClick={side.hidden ? side.onShow : side.onHide}><PanelLeftIcon /></IconButton>}</span>
            <div className={styles.heading}>
              <ChatTitle title={title} identity={identity} panelId={panelId} open={showPanel} toggle={onTogglePanel} />
              {sub && <span className={styles.sub}>{sub}</span>}
            </div>
            <span className={styles.tools}>{tools}</span>
          </header>
          <div className={styles.scroll} data-scroller>
            <div className={styles.column}>{children}</div>
          </div>
          {composer && <div className={styles.dock}><div className={styles.column}>{composer}</div></div>}
        </main>
        {overlay && <div aria-hidden="true" className={styles.backdrop} onClick={onTogglePanel} />}
        {mounted && (
          <aside id={panelId} ref={aside} inert={!showPanel} className={styles.right} aria-label="Details">
            <Resizer label="Resize panel" pane={PANEL} width={sizes.panel} edge="left" fit={panelFit} onMove={live('--panel-w')} onDone={px => { live('--panel-w')(px ?? PANEL.fallback); sizes.set('panel', px); }} />
            <div className={styles.card}>{panel}</div>
          </aside>
        )}
      </div>
    </div>
  );
}
