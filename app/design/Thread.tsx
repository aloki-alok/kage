import { useRef, useState, type ReactNode } from 'react';
import { heightOf, useRoom } from './room.ts';
import { usePhone } from './phone.ts';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { AccentIcon, KageAvatar } from './Avatar.tsx';
import { Button } from './Button.tsx';
import { useKeptScroll } from './kept-scroll.ts';
import styles from './Thread.module.css';

export type HeadIcon = IconName | 'kage';

function RenameField({ title, onDone }: { title: string; onDone: (typed?: string) => void }) {
  const [value, setValue] = useState(title);
  return <input className={styles.rename} dir="auto" aria-label="Chat name" enterKeyHint="done" value={value} autoFocus onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} onBlur={() => onDone(value)} onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') onDone(value); if (event.key === 'Escape') onDone(); }} />;
}

export function DrawerOnly({ children }: { children: ReactNode }) {
  return <span className={styles.drawerOnly}>{children}</span>;
}

export function ChatHead({ title, icon, sub, onDetails, tools, lead, onRenamed, editName }: { editName?: string | undefined; onRenamed?: ((typed?: string) => void) | undefined; title?: string | undefined; icon?: HeadIcon | undefined; sub?: ReactNode; onDetails?: (() => void) | undefined; tools?: ReactNode; lead?: ReactNode }) {
  const phone = usePhone();
  return (
    <header className={styles.head} data-head data-tauri-drag-region>
      <div className={styles.start}>{lead}</div>
      <div className={styles.center}>
        {title && (onRenamed ? <RenameField title={editName ?? title} onDone={onRenamed} /> : onDetails
          ? <button type="button" className={styles.titleButton} data-who={icon === 'kage' || undefined} onClick={onDetails} title={title} aria-label={[title, icon === 'kage' && typeof sub === 'string' && sub, 'open details'].filter(Boolean).join(', ')}>{icon === 'kage' ? <><KageAvatar size={34} /><span className={styles.who}><b dir="auto">{title}</b>{sub && <small>{sub}</small>}</span></> : <>{icon && <AccentIcon name={icon} />}<span className={styles.title} dir="auto">{title}</span></>}{!phone && icon !== 'kage' && <Icon name="down" size={14} />}</button>
          : <h1 className={styles.title} dir="auto" title={title} aria-label={title}>{icon === 'kage' ? <KageAvatar size={28} /> : title}</h1>)}
        {sub && icon !== 'kage' && <span className={styles.sub}>{sub}</span>}
      </div>
      <div className={styles.tools}>{tools}</div>
    </header>
  );
}

export function Column({ children, busy = false }: { children: ReactNode; busy?: boolean }) {
  const scroller = useKeptScroll('column');
  return <div ref={scroller} className={styles.scroller} data-scroller data-room><div className={styles.column} aria-busy={busy || undefined}>{children}</div></div>;
}

export function OwnerTurn({ children }: { children: ReactNode }) {
  return <div className={styles.owner}><div className={styles.bubble}>{children}</div></div>;
}

export function KageTurn({ children }: { children: ReactNode }) {
  return <article className={styles.kage}>{children}</article>;
}

export function TurnSkeleton() {
  return <div className={styles.bones} aria-busy="true" aria-label="Loading messages"><i data-owner /><i /><i /><i data-short /></div>;
}

export function ChatProblem({ text, onRetry, retrying = false }: { text: string; onRetry?: () => void; retrying?: boolean }) {
  return (
    <div className={styles.problem} role="alert">
      <Icon name="needs" size={16} />
      <p>{text}</p>
      {onRetry && <Button tone="outline" size="sm" busy={retrying} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function ChatEmpty({ title, children }: { title: string; children: ReactNode }) {
  return <div className={styles.empty}><p className={styles.emptyTitle}>{title}</p><p>{children}</p></div>;
}

export function ComposerDock({ children }: { children: ReactNode }) {
  const dock = useRef<HTMLDivElement>(null);
  useRoom(dock, '--dock-h', heightOf);
  return <div ref={dock} className={styles.dock}>{children}</div>;
}
