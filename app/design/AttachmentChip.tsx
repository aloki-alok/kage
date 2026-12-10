import { Glyph } from './Glyph.tsx';
import styles from './AttachmentChip.module.css';

type ChipProps = { name: string; detail?: string; picture?: string; onRemove?: () => void; onBroken?: () => void };

export function AttachmentChip({ name, detail, picture, onRemove, onBroken }: ChipProps) {
  return (
    <span className={styles.chip}>
      {picture ? <img src={picture} alt="" loading="lazy" onError={onBroken} /> : <span className={styles.icon}><Glyph name="file" /></span>}
      <span className={styles.name}>
        <b title={name}><bdi>{name}</bdi></b>
        {detail && <span>{detail}</span>}
      </span>
      {onRemove && <button type="button" className={styles.remove} aria-label={`Remove ${name}`} onClick={onRemove}><Glyph name="close" cell={1} /></button>}
    </span>
  );
}
