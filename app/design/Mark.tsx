import styles from './Mark.module.css';

const pixelArt = {
  needs: ['##', '##', '##', '..', '##'],
  done: ['....#', '...##', '#.##.', '###..', '.#...'],
  failed: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  watch: ['.....', '.###.', '##.##', '.###.', '.....'],
  sched: ['.###.', '#.#.#', '#.###', '#...#', '.###.'],
  plug: ['#.#', '#.#', '###', '###', '.#.'],
  channel: ['.#.#.', '#####', '.#.#.', '#####', '.#.#.'],
  dm: ['#####', '#...#', '#...#', '#####', '#....'],
  mac: ['#####', '#...#', '#####', '.....', '#####'],
  mail: ['#####', '##.##', '#.#.#', '#...#', '#####'],
  voice: ['..#..', '.###.', '.###.', '..#..', '.###.'],
  code: ['.#.#.', '#...#', '.....', '#...#', '.#.#.'],
  pause: ['#.#', '#.#', '#.#', '#.#', '#.#'],
  compose: ['..#..', '..#..', '#####', '..#..', '..#..'],
} as const;

export type Glyph = 'channel' | 'dm' | 'mac' | 'mail' | 'voice' | 'code' | 'pause';

const ringCells = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]] as const;

export type MarkKind = keyof typeof pixelArt | 'work' | 'idle';

function PixelArt({ rows, cell }: { rows: readonly string[]; cell: number }) {
  const width = (rows[0]?.length ?? 0) * cell;
  return (
    <svg width={width} height={rows.length * cell} fill="currentColor" shapeRendering="crispEdges" aria-hidden>
      {rows.flatMap((line, y) => [...line].map((c, x) => c === '#' && <rect key={`${x}.${y}`} x={x * cell} y={y * cell} width={cell} height={cell} />))}
    </svg>
  );
}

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
      {kind === 'work' ? <Spinner /> : kind === 'idle' ? null : <PixelArt rows={pixelArt[kind]} cell={2} />}
    </span>
  );
}
