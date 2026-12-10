import { Glyph } from './Glyph.tsx';
import type { GlyphName } from './glyphs.ts';
import styles from './Mark.module.css';

const ringCells = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]] as const;

const KINDS = ['needs', 'done', 'failed', 'watch', 'sched', 'plug', 'channel', 'dm', 'mac', 'mail', 'call', 'siri', 'meet', 'code', 'pause'] as const satisfies readonly GlyphName[];

export type MarkKind = (typeof KINDS)[number] | 'work' | 'idle' | 'whatsapp';

export function Spinner({ cell = 3, label }: { cell?: number; label?: string }) {
  return (
    <svg className={styles.ring} width={3 * cell} height={3 * cell} fill="currentColor" shapeRendering="crispEdges" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {ringCells.map(([x, y], i) => <rect key={i} x={x * cell} y={y * cell} width={cell} height={cell} style={{ animationDelay: `${(i - 8) * 90}ms` }} />)}
    </svg>
  );
}

export function Mark({ kind, label }: { kind: MarkKind; label?: string }) {
  return (
    <span className={styles.mark} data-kind={kind} role={label ? 'img' : undefined} aria-label={label}>
      {kind === 'work' ? <Spinner /> : kind === 'idle' ? null : <Glyph name={kind === 'whatsapp' ? 'dm' : kind} />}
    </span>
  );
}
