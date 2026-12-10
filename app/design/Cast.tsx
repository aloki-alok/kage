import type { CSSProperties } from 'react';
import styles from './Cast.module.css';

type CastProps = {
  text: string;
  size: 'word' | 'message' | 'hello' | 'glyph' | 'party' | 'hero' | 'name';
};

const shadows: Record<CastProps['size'], CSSProperties> = {
  word: {},
  message: {},
  hello: { '--len': 0.35, '--sop': 0.32 } as CSSProperties,
  glyph: { '--len': 0.5, '--sop': 0.26 } as CSSProperties,
  hero: { '--len': 0.5, '--sop': 0.24 } as CSSProperties,
  name: { '--len': 0.5, '--sop': 0.24 } as CSSProperties,
  party: { '--len': 0.55, '--skew': '58deg', '--sop': 0.28 } as CSSProperties,
};

export function Cast({ text, size }: CastProps) {
  return (
    <span className={styles.cast} data-size={size} style={shadows[size]}>
      {text}
      <span className={styles.shadow} aria-hidden>{text}</span>
    </span>
  );
}
