import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from 'radix-ui';
import { paletteItems, type PaletteItem, type PaletteSources } from './palette-items.ts';
import styles from './Palette.module.css';

type PaletteProps = PaletteSources & { open: boolean };

function groupItems(items: PaletteItem[]) {
  return items.reduce<{ group: string; items: PaletteItem[] }[]>((acc, item) => {
    const last = acc.at(-1);
    if (last?.group === item.group) last.items.push(item);
    else acc.push({ group: item.group, items: [item] });
    return acc;
  }, []);
}

export function Palette(p: PaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (p.open) { setQuery(''); setActive(0); } }, [p.open]);
  const items = useMemo(() => paletteItems(p, query), [p.open, query, p.sidebar, p.waits, p.current]);
  const activeItem = items[active];
  useEffect(() => {
    if (activeItem) listRef.current?.querySelector(`[data-item="${CSS.escape(activeItem.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, activeItem]);
  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      setActive(a => (a + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      activeItem?.run();
    }
  }
  const groups = groupItems(items);
  return (
    <Dialog.Root open={p.open} onOpenChange={next => { if (!next) p.onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.content} aria-label="Search or run a command" onEscapeKeyDown={() => p.onClose()}>
          <div className={styles.inputRow}>
            <span aria-hidden="true">⌕</span>
            <input className={styles.input} value={query} placeholder="Search or run a command" aria-label="Search or run a command" onChange={event => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKey} />
            <span className={styles.kbd}>esc</span>
          </div>
          <div className={styles.list} ref={listRef} role="listbox" aria-label="Results">
            {groups.map(g => (
              <div key={g.group}>
                <div className={styles.group}>{g.group}</div>
                {g.items.map(item => (
                  <button key={item.id} type="button" role="option" aria-selected={item === activeItem} data-item={item.id} data-active={item === activeItem || undefined} className={styles.row} onMouseEnter={() => setActive(items.indexOf(item))} onClick={item.run}>
                    <span className={styles.label}>{item.label}</span>
                    {item.hint && <span className={styles.hint}>{item.hint}</span>}
                    {item.shortcut && <span className={styles.kbd}>{item.shortcut}</span>}
                  </button>
                ))}
              </div>
            ))}
            {!items.length && <div className={styles.empty}>Nothing matches “{query.trim()}”. Try a shorter word.</div>}
          </div>
          <div className={styles.foot}><span>↑↓ navigate</span><span>↵ run</span><span>esc close</span></div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
