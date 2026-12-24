import { useState } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { Lightbox } from './Overlays.tsx';
import { fileKind, type FileKind } from './file-kind.ts';
import { pictureBox } from './picture-box.ts';
import { sizeLabel } from './useAttachments.ts';
import styles from './Files.module.css';

const COLUMN = 720;
const TALLEST = 560;
const UNKNOWN = { width: 320, height: 240, cropped: false };

const KINDS: Record<FileKind, { icon: IconName; label: string }> = {
  pdf: { icon: 'pdf', label: 'PDF' },
  picture: { icon: 'picture', label: 'Picture' },
  text: { icon: 'file', label: 'Text' },
  archive: { icon: 'archive', label: 'Archive' },
  sheet: { icon: 'sheet', label: 'Spreadsheet' },
  other: { icon: 'file', label: 'File' },
};

type FileProps = { name: string; href?: string | undefined; size?: number | undefined; type?: string | undefined };

export function FileRow({ name, href, size, type }: FileProps) {
  const { icon, label } = KINDS[fileKind(name, type)];
  return (
    <span className={styles.file}>
      <span className={styles.icon} aria-hidden="true"><Icon name={icon} size={20} /></span>
      <span className={styles.text}>
        <b title={name}><bdi>{name}</bdi></b>
        <span>{size === undefined ? label : `${label}, ${sizeLabel(size)}`}</span>
      </span>
      {href && (
        <span className={styles.actions}>
          <a className={styles.action} href={href} target="_blank" rel="noreferrer" aria-label={`Open ${name}`}>Open</a>
          <a className={styles.action} href={href} download={name} aria-label={`Save ${name}`}>Save</a>
        </span>
      )}
    </span>
  );
}

type PictureProps = { name: string; src: string; width?: number | undefined; height?: number | undefined; size?: number | undefined };

export function Picture({ name, src, width, height, size }: PictureProps) {
  const [broken, setBroken] = useState(false);
  if (broken) return <FileRow name={name} size={size} />;
  const [own, setOwn] = useState<{ width: number; height: number }>(), shape = width && height ? { width, height } : own;
  const known = shape && pictureBox(shape, COLUMN, TALLEST);
  const box = known ?? UNKNOWN;
  return (
    <Lightbox src={src} name={name}>
      <button type="button" className={styles.open} aria-label={`Open ${name} full size`} style={{ width: box.width }}>
        <img className={styles.picture} src={src} alt="" width={box.width} height={box.height} style={{ aspectRatio: `${box.width} / ${box.height}` }} loading="lazy" decoding="async" data-cropped={box.cropped || undefined} data-unknown={known ? undefined : true} onLoad={event => { const { naturalWidth, naturalHeight } = event.currentTarget; if (naturalWidth && naturalHeight) setOwn({ width: naturalWidth, height: naturalHeight }); }} onError={() => setBroken(true)} />
      </button>
    </Lightbox>
  );
}
