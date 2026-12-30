import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from 'radix-ui';
import { Icon } from './Icon.tsx';
import { filterCommands, groupCommands, moveActive, type CommandEntry } from './command-filter.ts';
import { Kbd } from './Button.tsx';
import { useDialogManners } from './dialog-manners.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { usePhone } from './phone.ts';
import styles from './Command.module.css';

export type CommandItem = CommandEntry & { shortcut?: string; fill?: string; onSelect: () => void };

type ListProps = { close?: () => void; items: readonly CommandItem[]; filter?: (items: readonly CommandItem[], query: string) => CommandItem[]; placeholder?: string; loading?: boolean; problem?: string; onRetry?: () => void; onCancel?: () => void; onQuery?: (query: string) => void; extra?: readonly CommandItem[]; note?: { say: string; retry?: () => void } | undefined };

const NONE: readonly CommandItem[] = [];

function useCommandKeys(shown: readonly CommandItem[], choose: (item: CommandItem) => void) {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const activeItem = shown[Math.min(active, shown.length - 1)];
  useEffect(() => {
    const box = list.current;
    const row = activeItem && box?.querySelector<HTMLElement>(`[data-id="${CSS.escape(activeItem.id)}"]`);
    if (!box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
  }, [activeItem]);
  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') { event.preventDefault(); if (activeItem) choose(activeItem); return; }
    const next = moveActive(active, shown.length, event.key);
    if (next !== active || event.key.startsWith('Arrow')) { event.preventDefault(); setActive(next); }
  }
  return { list, activeItem, setActive, onKey };
}

export function CommandList({ close, items, filter = filterCommands, placeholder = 'Search or run a command', loading = false, problem, onRetry, onCancel, onQuery, extra = NONE, note }: ListProps) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => [...filter(items, query), ...extra], [filter, items, query, extra]);
  const ask = (next: string) => { setQuery(next); keys.setActive(0); onQuery?.(next); };
  const choose = (item: CommandItem) => (item.fill === undefined ? item.onSelect() : ask(item.fill));
  const keys = useCommandKeys(shown, choose);
  return (
    <div className={styles.command} data-bare={onCancel && true}>
      <div className={styles.search}>
        <Icon name="search" size={20} />
        <input className={styles.input} value={query} placeholder={placeholder} aria-label={placeholder} role="combobox" aria-expanded="true" aria-controls="command-list" aria-activedescendant={keys.activeItem && `command-${keys.activeItem.id}`} onChange={event => { setQuery(event.target.value); keys.setActive(0); onQuery?.(event.target.value); }} onKeyDown={keys.onKey} />
        {close && <button className={styles.close} type="button" aria-label="Close search" onClick={close}><Icon name="close" size={16} /></button>}
        {onCancel && <button type="button" className={styles.cancel} onClick={onCancel}>Cancel</button>}
      </div>
      <div className={styles.list} id="command-list" role="listbox" aria-label="Results" ref={keys.list} aria-busy={loading || undefined}>
        {loading && <p className={styles.state}>Loading chats…</p>}
        {problem && <p className={styles.state} role="alert">{problem} {onRetry && <button type="button" className={styles.retry} onClick={onRetry}>Try again</button>}</p>}
        {!loading && !problem && !note && !shown.length && <p className={styles.state}>{query.trim() ? `Nothing matches “${query.trim()}”. Try a shorter word.` : 'Nothing to search yet.'}</p>}
        {groupCommands(shown).map(group => (
          <div key={group.group} role="group" aria-label={group.group}>
            <div className={styles.group}>{group.group}</div>
            {group.items.map(item => (
              <div key={item.id} id={`command-${item.id}`} data-id={item.id} role="option" aria-selected={item === keys.activeItem} className={styles.item} onMouseMove={() => keys.setActive(shown.indexOf(item))} onClick={() => choose(item)}>
                {item.detail
                  ? <span className={styles.two}><span className={styles.line}><span className={styles.label} dir="auto" title={item.label}>{item.label}</span>{item.hint && <span className={styles.hint}>{item.hint}</span>}</span><span className={styles.detail}>{item.detail}</span></span>
                  : <><span className={styles.label} dir="auto" title={item.label}>{item.label}</span>{item.hint && <span className={styles.hint}>{item.hint}</span>}</>}
                {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
              </div>
            ))}
          </div>
        ))}
        {note && <p className={styles.note} role="status">{note.say} {note.retry && <button type="button" className={styles.retry} onClick={note.retry}>Try again</button>}</p>}
      </div>
    </div>
  );
}

type CommandDialogProps = ListProps & { open: boolean; onOpenChange: (open: boolean) => void };

export function CommandDialog(props: CommandDialogProps) {
  const phone = usePhone();
  const { open, onOpenChange, ...list } = props;
  if (!phone) return <DeskCommand {...props} />;
  return <BottomSheet open={open} onOpenChange={onOpenChange} title="Search" hideTitle tall bare><CommandList {...list} placeholder="Search" onCancel={() => onOpenChange(false)} /></BottomSheet>;
}

function DeskCommand({ open, onOpenChange, ...list }: CommandDialogProps) {
  const manners = useDialogManners();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.scrim} />
        <Dialog.Content className={styles.dialog} {...manners} aria-describedby={undefined}>
          <Dialog.Title className={styles.hidden}>Search</Dialog.Title>
          <CommandList {...list} close={() => onOpenChange(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
