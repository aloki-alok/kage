import { Icon } from './Icon.tsx';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { AttachmentChip } from './AttachmentChip.tsx';
import { IconButton } from './Button.tsx';
import { Menu } from './Menu.tsx';
import { usePhone } from './phone.ts';
import { sizeLabel, type Attachments } from './useAttachments.ts';
import styles from './Composer.module.css';

export function useDropFiles(attach: Attachments | undefined, off: boolean): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!attach || off) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth += 1; setDragging(true); } };
    const leave = (event: DragEvent) => { if (!hasFiles(event)) return; depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      attach.add([...event.dataTransfer.files]);
    };
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragleave', leave);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
    };
  }, [attach, off]);
  return dragging;
}

export function pasteFiles(attach: Attachments | undefined) {
  return (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (!attach || !files.length) return;
    event.preventDefault();
    attach.add(files);
  };
}

export function AttachChips({ attach }: { attach: Attachments }) {
  const previews = useMemo(() => attach.files.map(f => (f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined)), [attach.files]);
  useEffect(() => () => previews.forEach(url => url && URL.revokeObjectURL(url)), [previews]);
  return (
    <>
      {attach.files.length > 0 && (
        <div className={styles.chips}>
          {attach.files.map((f, i) => <AttachmentChip key={`${f.name}-${i}`} name={f.name} detail={sizeLabel(f.size)} picture={previews[i]} upload={attach.uploads[i]} {...(!attach.sending && { onRemove: () => attach.remove(i) })} />)}
        </div>
      )}
      {attach.notice && <p className={styles.notice} role="status">{attach.notice}</p>}
    </>
  );
}

export function AttachMenu({ attach, offline }: { attach: Attachments; offline: boolean }) {
  const pick = useRef<Record<'files' | 'folder' | 'images', HTMLInputElement | null>>({ files: null, folder: null, images: null });
  const phone = usePhone(), off = offline || attach.sending;
  const chosen = (input: HTMLInputElement) => { if (input.files) attach.add([...input.files]); input.value = ''; };
  return (
    <>
      {phone ? <IconButton label="Attach" small disabled={off} onClick={() => pick.current.files?.click()}><Icon name="plus" size={18} /></IconButton> : <Menu align="start" items={[
        { label: 'Files', onSelect: () => pick.current.files?.click() },
        { label: 'Folder', onSelect: () => pick.current.folder?.click() },
        { label: 'Images', onSelect: () => pick.current.images?.click() },
      ]} trigger={<IconButton label="Attach" small disabled={off}><Icon name="plus" size={18} /></IconButton>} />}
      <input hidden type="file" multiple ref={el => { pick.current.files = el; }} onChange={e => chosen(e.target)} />
      <input hidden type="file" multiple ref={el => { pick.current.folder = el; el?.setAttribute('webkitdirectory', ''); }} onChange={e => chosen(e.target)} />
      <input hidden type="file" multiple accept="image/*" ref={el => { pick.current.images = el; }} onChange={e => chosen(e.target)} />
    </>
  );
}
