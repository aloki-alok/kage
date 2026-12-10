import { useState, type MouseEvent, type ReactNode } from 'react';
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
  onSelect: () => void;
};

export function SidebarRow({ lead, name, sub, runs, meta, current = false, paused = false, archived = false, leaving = false, menu, onSelect }: SidebarRowProps) {
  const [open, setOpen] = useState(false);
  const askMenu = (event: MouseEvent) => { if (!menu) return; event.preventDefault(); setOpen(true); };
  return (
    <div className={styles.wrap} data-menu={menu ? true : undefined} data-open={open || undefined} data-paused={paused || undefined} data-archived={archived || undefined} data-leaving={leaving || undefined} inert={leaving} onContextMenu={askMenu}>
      <button type="button" className={styles.row} aria-current={current || undefined} onClick={onSelect} title={sub ? `${name}\n${sub}` : name}>
        {lead}
        <span className={styles.text}>
          <span className={styles.name}>{name}</span>
          {runs !== undefined ? <RunsStrip runs={runs} /> : sub ? <span className={styles.sub}>{sub}</span> : null}
        </span>
        {meta ? <span className={styles.meta}>{meta}</span> : null}
      </button>
      {menu && <Menu open={open} onOpenChange={setOpen} items={menu} trigger={<button type="button" className={styles.more} aria-label={`More for ${name}`} aria-haspopup="menu"><Glyph name="dots" /></button>} />}
    </div>
  );
}
