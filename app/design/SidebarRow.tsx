import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import { Menu, type MenuEntry } from './Menu.tsx';
import { RunsStrip } from './RunsStrip.tsx';
import styles from './SidebarRow.module.css';

type SidebarRowProps = {
  lead: ReactNode;
  name: string;
  sub?: string;
  runs?: string;
  meta?: ReactNode;
  current?: boolean;
  paused?: boolean;
  archived?: boolean;
  leaving?: boolean;
  menu?: readonly MenuEntry[];
  renaming?: boolean;
  onRename?: (title: string) => void;
  onSelect: () => void;
  flip?: string;
};

function RenameField({ name, onDone }: { name: string; onDone: (title: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const finish = (title: string | undefined) => { if (done.current) return; done.current = true; onDone(title); };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); finish(event.currentTarget.value.trim() || undefined); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(undefined); }
  };
  return <input ref={input} className={styles.rename} defaultValue={name} aria-label="Rename chat" maxLength={80} onKeyDown={key} onBlur={event => finish(event.currentTarget.value.trim() || undefined)} />;
}

export function SidebarRow({ lead, name, sub, runs, meta, current = false, paused = false, archived = false, leaving = false, menu, renaming = false, onRename, onSelect, flip }: SidebarRowProps) {
  const [open, setOpen] = useState(false);
  const askMenu = (event: MouseEvent) => { if (!menu) return; event.preventDefault(); setOpen(true); };
  const inside = (
    <>
      {lead}
      <span className={styles.text}>
        {renaming && onRename ? <RenameField name={name} onDone={title => onRename(title && title !== name ? title : name)} /> : <span className={styles.name}>{name}</span>}
        {runs !== undefined ? <RunsStrip runs={runs} /> : sub ? <span className={styles.sub}>{sub}</span> : null}
      </span>
      {meta ? <span className={styles.meta}>{meta}</span> : null}
    </>
  );
  return (
    <div className={styles.wrap} data-flip={flip} data-menu={menu ? true : undefined} data-open={open || undefined} data-paused={paused || undefined} data-archived={archived || undefined} data-leaving={leaving || undefined} inert={leaving} onContextMenu={askMenu}>
      {renaming && onRename
        ? <div className={styles.row} aria-current={current || undefined} title={sub ? `${name}\n${sub}` : name}>{inside}</div>
        : <button type="button" className={styles.row} aria-current={current || undefined} onClick={onSelect} title={sub ? `${name}\n${sub}` : name}>{inside}</button>}
      {menu && <Menu open={open} onOpenChange={setOpen} items={menu} trigger={<button type="button" className={styles.more} aria-label={`More for ${name}`} aria-haspopup="menu"><Glyph name="dots" /></button>} />}
    </div>
  );
}
