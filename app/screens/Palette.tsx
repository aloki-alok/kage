import { useMemo } from 'react';
import { usePhone } from '../design/phone.ts';
import { CommandDialog, type CommandItem } from '../design/Command.tsx';
import { allPaletteItems, paletteFilter, type PaletteSources } from './palette-items.ts';

export function Palette(p: PaletteSources & { open: boolean }) {
  const phone = usePhone();
  const items = useMemo<CommandItem[]>(() => (p.open ? allPaletteItems({ ...p, phone }).map(({ run, ...item }) => ({ ...item, onSelect: run })) : []), [p.open, p.sidebar, p.waits, p.current, phone]);
  return <CommandDialog open={p.open} onOpenChange={next => { if (!next) p.onClose(); }} items={items} filter={paletteFilter} />;
}
