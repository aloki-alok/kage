import type { ReactNode } from 'react';
import styles from './Data.module.css';

type Column = { title: string; numeric?: boolean };

export function Table({ columns, rows, hot, caption }: { columns: Column[]; rows: ReactNode[][]; hot?: number; caption?: string }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        {caption && <caption className={styles.caption}>{caption}</caption>}
        <thead><tr>{columns.map(c => <th key={c.title} scope="col" data-numeric={c.numeric || undefined}>{c.title}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} data-hot={r === hot || undefined}>
              {row.map((cell, i) => <td key={i} data-numeric={columns[i]?.numeric || undefined}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Meter({ parts, cells = 27 }: { parts: { label: string; count: number; quiet?: boolean }[]; cells?: number }) {
  const total = parts.reduce((sum, p) => sum + p.count, 0);
  const quiet = parts.filter(p => p.quiet).reduce((sum, p) => sum + p.count, 0);
  const quietCells = total === 0 ? 0 : Math.max(quiet ? 1 : 0, Math.round((quiet / total) * cells));
  const summary = parts.map(p => `${p.count.toLocaleString()} ${p.label}`).join(', ');
  return (
    <div>
      <svg className={styles.meter} viewBox={`0 0 ${cells * 12} 10`} preserveAspectRatio="none" fill="currentColor" shapeRendering="crispEdges" role="img" aria-label={summary}>
        {Array.from({ length: cells }, (_, i) => <rect key={i} x={i * 12} y={0} width={9} height={10} opacity={total === 0 || i >= cells - quietCells ? 0.2 : 1} />)}
      </svg>
      <div className={styles.legend}>{parts.map(p => <span key={p.label}><b>{p.count.toLocaleString()}</b> {p.label}</span>)}</div>
    </div>
  );
}

export function Histogram({ values, highlight, axis, label }: { values: number[]; highlight?: [number, number]; axis: string[]; label: string }) {
  const height = 52;
  const top = Math.max(1, ...values);
  const lit = (i: number) => !highlight || (i >= highlight[0] && i < highlight[1]);
  return (
    <div className={styles.histogram}>
      <svg viewBox={`0 0 ${values.length * 9} ${height}`} preserveAspectRatio="none" height={height} fill="currentColor" shapeRendering="crispEdges" role="img" aria-label={label}>
        {values.map((v, i) => {
          const barHeight = Math.max(4, Math.round(((v / top) * height) / 4) * 4);
          return <rect key={i} x={i * 9} y={height - barHeight} width={6} height={barHeight} opacity={lit(i) ? 1 : 0.35} />;
        })}
      </svg>
      <div className={styles.axis}>{axis.map(a => <span key={a}>{a}</span>)}</div>
    </div>
  );
}
