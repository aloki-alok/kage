import type { ReactNode } from 'react';
import { Glyph } from './Glyph.tsx';
import type { GlyphName } from './glyphs.ts';
import styles from './AskCard.module.css';

type AskCardProps = {
  tag: string;
  logo?: string | undefined;
  age?: string;
  question: string;
  why?: string;
  actions?: ReactNode;
  glyph?: GlyphName;
  quiet?: boolean;
  children?: ReactNode;
};

export function AskCard({ tag, logo, age, question, why, actions, glyph = 'needs', quiet = false, children }: AskCardProps) {
  return (
    <section className={styles.card} aria-label={question}>
      <div className={styles.head}>
        <span className={styles.tile} data-quiet={quiet || undefined}><Glyph name={glyph} /></span>
        <div className={styles.text}>
          <div className={styles.question}>{question}</div>
          <div className={styles.source}>{logo && <img className={styles.logo} src={logo} alt="" />}{tag}{age && <> · <span className={styles.age}>{age}</span></>}</div>
          {why && <div className={styles.why}>{why}</div>}
        </div>
      </div>
      {children && <div className={styles.detail}>{children}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}

export function AnsweredAsk({ text }: { text: string }) {
  return <div className={styles.answered}><span className={styles.tile}><Glyph name="done" /></span><span>{text}</span></div>;
}
