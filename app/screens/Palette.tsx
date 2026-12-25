import { useMemo } from 'react';
import { usePhone } from '../design/phone.ts';
import { useName } from '../design/named.ts';
import { CommandDialog, type CommandItem } from '../design/Command.tsx';
import { jumps } from './jumps.ts';
import { messageItems, searchNote } from './message-items.ts';
import { allPaletteItems, paletteFilter, type PaletteSources } from './palette-items.ts';
import { useMessageSearch } from './useMessageSearch.ts';

export function Palette(p: PaletteSources & { open: boolean }) {
  const phone = usePhone();
  const name = useName();
  const items = useMemo<CommandItem[]>(() => (p.open ? allPaletteItems({ ...p, phone }).map(({ run, ...item }) => ({ ...item, onSelect: run })) : []), [p.open, p.sidebar, p.waits, p.current, phone]);
  const search = useMessageSearch(p.open);
  const hits = search.found?.kind === 'found' ? search.found.hits : undefined;
  const messages = useMemo<CommandItem[]>(() => messageItems(p.sidebar, hits ?? [], name, (row, hit) => { jumps.to(hit); p.onOpen(row); p.onClose(); }), [p.sidebar, hits, name]);
  return <CommandDialog open={p.open} onOpenChange={next => { if (!next) p.onClose(); }} items={items} filter={paletteFilter} onQuery={search.setQuery} extra={messages} note={searchNote(search)} />;
}
