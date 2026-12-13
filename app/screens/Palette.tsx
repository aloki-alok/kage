import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from 'radix-ui';
import { rowId, waitRow, type SideRow, type Sidebar, type Wait } from '../hub-client/sidebar.ts';
import styles from './Palette.module.css';

type Item = { id: string; group: string; label: string; hint?: string; shortcut?: string; run: () => void };

type PaletteProps = {
  open: boolean;
  onClose: () => void;
  sidebar: Sidebar;
  waits: readonly Wait[];
  current?: SideRow;
  onOpen: (row: SideRow) => void;
  onNextWaiting: () => void;
  onNewChat: () => void;
  onConnectors: () => void;
  onSettings: () => void;
  onMarkUnread: (row: SideRow) => void;
};

const CAP = 5;

function buildItems(p: PaletteProps): Item[] {
  const open = (row: SideRow) => () => { p.onOpen(row); p.onClose(); };
  const act = (label: string, shortcut: string | undefined, run: () => void): Item => ({ id: `act:${label}`, group: 'Actions', label, ...(shortcut && { shortcut }), run: () => { run(); p.onClose(); } });
  const chats = p.sidebar.chats.flatMap(g => g.rows);
  return [
    ...(p.current && p.current.kind === 'chat' ? [{ id: 'this-chat-unread', group: 'This chat', label: 'Mark as unread', run: () => { p.onMarkUnread(p.current!); p.onClose(); } } satisfies Item] : []),
    { id: 'act:next-waiting', group: 'This chat', label: 'Next waiting item', shortcut: '⌘J', run: () => { p.onNextWaiting(); p.onClose(); } },
    ...p.waits.slice(0, CAP).flatMap(w => { const row = waitRow(w); return row ? [{ id: `wait:${w.id}`, group: 'Needs you', label: w.headline, hint: w.place, run: open(row) } satisfies Item] : []; }),
    ...chats.slice(0, CAP).map(row => ({ id: `chat:${rowId(row)}`, group: 'Chats', label: row.title, hint: row.place, run: open(row) })),
    ...[...p.sidebar.kagelets, ...p.sidebar.jobs].slice(0, CAP).map(row => ({ id: `auto:${rowId(row)}`, group: 'Automations', label: row.title, hint: row.kind === 'kagelet' ? 'Kagelet' : 'Job', run: open(row) })),
    act('New chat in this Mac', '⌘N', p.onNewChat),
    act('Open Connectors', undefined, p.onConnectors),
    act('Open Settings', '⌘,', p.onSettings),
  ];
}

function groupItems(items: Item[]) {
  return items.reduce<{ group: string; items: Item[] }[]>((acc, item) => {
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
  const items = useMemo(() => {
    const all = buildItems(p);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? all.filter(i => words.every(w => `${i.group} ${i.label} ${i.hint ?? ''}`.toLowerCase().includes(w))) : all;
  }, [p.open, query, p.sidebar, p.waits, p.current]);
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
