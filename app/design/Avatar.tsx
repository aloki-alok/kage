import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import styles from './Avatar.module.css';

const LETTER = 'M0 0h2v1h-2zM0 1h2v1h-2zM0 2h2v1h-2zM0 3h2v1h-2zM0 4h2v1h-2zM0 5h2v1h-2zM9 5h2v1h-2zM0 6h2v1h-2zM8 6h3v1h-3zM0 7h2v1h-2zM7 7h3v1h-3zM0 8h2v1h-2zM6 8h3v1h-3zM0 9h2v1h-2zM5 9h3v1h-3zM0 10h2v1h-2zM4 10h3v1h-3zM0 11h2v1h-2zM3 11h3v1h-3zM0 12h7v1h-7zM0 13h4v1h-4zM5 13h3v1h-3zM0 14h3v1h-3zM6 14h3v1h-3zM0 15h2v1h-2zM7 15h3v1h-3zM0 16h2v1h-2zM8 16h3v1h-3zM0 17h2v1h-2zM9 17h2v1h-2zM0 18h2v1h-2zM9 18h2v1h-2z';
const CAST = 'matrix(13 0 -17.63 -5.42 499.4 455)';

export function KageAvatar({ size = 32, radius = Math.round(size * 0.28) }: { size?: number; radius?: number }) {
  return (
    <span className={styles.tile} data-kage style={{ width: size, height: size, borderRadius: radius }}>
      <svg viewBox="0 0 512 512" aria-hidden="true">
        <path className={styles.cast} d={LETTER} transform={CAST} />
        <path className={styles.letter} d={LETTER} transform="translate(164.5 105) scale(13)" shapeRendering="crispEdges" />
      </svg>
    </span>
  );
}

export function LogoTile({ src, size = 32, dim = false }: { src: string; size?: number; dim?: boolean }) {
  return <span className={styles.tile} data-logo data-dim={dim || undefined} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}><img src={src} alt="" /></span>;
}

export function IconTile({ name, size = 32 }: { name: IconName; size?: number }) {
  return <span className={styles.tile} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}><Icon name={name} /></span>;
}

export function AccentTile({ name, size = 32 }: { name: IconName; size?: number }) {
  return <span className={styles.accent} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}><Icon name={name} size={Math.round(size * 0.54)} /></span>;
}

export function AccentIcon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <span className={styles.bare}><Icon name={name} size={size} /></span>;
}

type OwnerProps = { name: string; image?: string; color?: string; away?: boolean; present?: boolean; size?: number };

export function OwnerAvatar({ name, image, color, away = false, present = true, size = 32 }: OwnerProps): ReactNode {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <span className={styles.av} style={{ width: size, height: size, borderRadius: size / 2, fontSize: Math.round(size * 0.4), ...(image ? {} : color ? { background: color } : {}) }}>
      {image ? <img src={image} alt="" /> : <span aria-hidden="true">{initial}</span>}
      {present && <i className={styles.presence} data-away={away || undefined} role="img" aria-label={away ? 'Away' : 'Here'} />}
    </span>
  );
}
