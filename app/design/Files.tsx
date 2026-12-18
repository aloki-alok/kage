import { useState } from 'react';
import { File, FileArchive, FileCsv, FileImage, FilePdf, FileText } from '@phosphor-icons/react';
import { Lightbox } from './Overlays.tsx';
import { fileKind, type FileKind } from './file-kind.ts';
import { pictureBox } from './picture-box.ts';
import { sizeLabel } from './useAttachments.ts';
import styles from './Files.module.css';

const COLUMN = 720;
const TALLEST = 560;
const UNKNOWN = { width: 320, height: 240, cropped: false };

const KINDS: Record<FileKind, { icon: typeof File; label: string }> = {
  pdf: { icon: FilePdf, label: 'PDF' },
  picture: { icon: FileImage, label: 'Picture' },
  text: { icon: FileText, label: 'Text' },
  archive: { icon: FileArchive, label: 'Archive' },
  sheet: { icon: FileCsv, label: 'Spreadsheet' },
  other: { icon: File, label: 'File' },
};

type FileProps = { name: string; href?: string | undefined; size?: number | undefined; type?: string | undefined };

export function FileRow({ name, href, size, type }: FileProps) {
  const { icon: Icon, label } = KINDS[fileKind(name, type)];
  return (
    <span className={styles.file}>
      <span className={styles.icon} aria-hidden="true"><Icon size={20} /></span>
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
  const known = width && height ? pictureBox({ width, height }, COLUMN, TALLEST) : undefined;
  const box = known ?? UNKNOWN;
  return (
    <Lightbox src={src} name={name}>
      <button type="button" className={styles.open} aria-label={`Open ${name} full size`} style={{ width: box.width }}>
        <img className={styles.picture} src={src} alt="" width={box.width} height={box.height} style={{ aspectRatio: `${box.width} / ${box.height}` }} loading="lazy" decoding="async" data-cropped={box.cropped || undefined} data-unknown={known ? undefined : true} onError={() => setBroken(true)} />
      </button>
    </Lightbox>
  );
}
