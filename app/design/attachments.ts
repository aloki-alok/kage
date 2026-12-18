import { capAttachments, refuseOversized } from './guard.ts';

export type Upload = number | 'failed';
export type Held = { files: File[]; uploads: (Upload | undefined)[]; saved: (string | undefined)[]; sending: boolean; notice?: string };

export const emptyHeld: Held = { files: [], uploads: [], saved: [], sending: false };

export function addFiles(held: Held, incoming: File[], most: number): Held {
  if (held.sending) return held;
  const sized = refuseOversized(incoming, most);
  const { files, notice } = capAttachments(held.files, sized.files);
  const shown = [sized.notice, notice].filter(Boolean).join(' ');
  const { notice: _old, ...rest } = held;
  return { ...rest, files, ...(shown && { notice: shown }) };
}

export function removeFile(held: Held, index: number): Held {
  if (held.sending) return held;
  const keep = <T,>(list: readonly T[]) => list.filter((_, i) => i !== index);
  return { ...held, files: keep(held.files), uploads: keep(held.uploads), saved: keep(held.saved) };
}

export function markUpload(held: Held, index: number, upload: Upload | undefined): Held {
  const uploads = [...held.uploads];
  uploads[index] = upload;
  return { ...held, uploads };
}

export function markSaved(held: Held, index: number, ref: string): Held {
  const saved = [...held.saved];
  saved[index] = ref;
  return { ...markUpload(held, index, 1), saved };
}

export function lockFiles(held: Held, sending: boolean): Held {
  return { ...held, sending };
}
