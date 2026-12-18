import { Glyph } from './Glyph.tsx';
import styles from './AttachmentChip.module.css';

type ChipProps = { name: string; detail?: string; picture?: string | undefined; upload?: number | 'failed' | undefined; onRemove?: () => void; onBroken?: () => void };

function UploadLine({ upload, detail }: { upload: number | 'failed' | undefined; detail: string | undefined }) {
  if (upload === 'failed') return <span className={styles.failed}>Not attached</span>;
  if (upload === undefined || upload >= 1) return detail ? <span>{detail}</span> : null;
  const done = Math.round(upload * 100);
  return <span className={styles.progress} role="progressbar" aria-label="Uploading" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done}%` }} /></span>;
}

export function AttachmentChip({ name, detail, picture, upload, onRemove, onBroken }: ChipProps) {
  return (
    <span className={styles.chip} data-upload={upload === 'failed' ? 'failed' : upload !== undefined && upload < 1 ? 'busy' : undefined}>
      {picture ? <img src={picture} alt="" loading="lazy" onError={onBroken} /> : <span className={styles.icon}><Glyph name="file" /></span>}
      <span className={styles.name}>
        <b title={name}><bdi>{name}</bdi></b>
        <UploadLine upload={upload} detail={detail} />
      </span>
      {onRemove && <button type="button" className={styles.remove} aria-label={`Remove ${name}`} onClick={onRemove}><Glyph name="close" cell={1} /></button>}
    </span>
  );
}
