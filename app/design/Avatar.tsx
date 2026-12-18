import type { ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import type { GlyphName } from './glyphs.ts';
import styles from './Avatar.module.css';

export function KageAvatar({ size = 32, radius = Math.round(size * 0.28) }: { size?: number; radius?: number }) {
  return <span className={styles.tile} data-kage style={{ width: size, height: size, borderRadius: radius }}><img src="/icon.png" alt="" /></span>;
}

export function LogoTile({ src, size = 32, dim = false }: { src: string; size?: number; dim?: boolean }) {
  return <span className={styles.tile} data-logo data-dim={dim || undefined} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}><img src={src} alt="" /></span>;
}

export function GlyphTile({ name, size = 32 }: { name: GlyphName; size?: number }) {
  return <span className={styles.tile} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}><Glyph name={name} /></span>;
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
