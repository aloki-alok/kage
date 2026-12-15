import type { ReactNode } from 'react';
import { Glyph } from '../design/Glyph.tsx';
import { GlyphTile, LogoTile } from '../design/Avatar.tsx';
import { glyphForConnector, logoFor } from '../design/logos.ts';
import type { SideRow, Wait } from '../hub-client/sidebar.ts';

export function rowTile(row: SideRow): ReactNode {
  const logo = logoFor(row.connector ?? row.key);
  if (logo) return <LogoTile src={logo} size={28} />;
  const glyph = glyphForConnector(row.connector ?? row.key) ?? (row.kind === 'job' ? 'sched' : row.kind === 'kagelet' ? 'siri' : row.kind === 'connector' ? 'plug' : 'code');
  return <GlyphTile name={glyph} size={28} />;
}

export function waitTile(w: Wait, bangClass: string | undefined): ReactNode {
  const row = w.row ?? w.need;
  return row ? rowTile(row) : <span className={bangClass}><Glyph name="needs" /></span>;
}
