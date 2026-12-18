import { useCallback, useState } from 'react';
import { addFiles, emptyHeld, lockFiles, markSaved, markUpload, removeFile, type Held, type Upload } from './attachments.ts';

export type { Upload } from './attachments.ts';
export type Attachments = Held & {
  add: (incoming: File[]) => void;
  remove: (index: number) => void;
  clear: () => void;
  track: (index: number, upload: Upload | undefined) => void;
  saved: (string | undefined)[];
  keep: (index: number, ref: string) => void;
  lock: (sending: boolean) => void;
};

export function useAttachments({ most = Infinity, start }: { most?: number; start?: Partial<Held> } = {}): Attachments {
  const [state, setState] = useState<Held>({ ...emptyHeld, ...start });
  const add = useCallback((incoming: File[]) => setState(held => addFiles(held, incoming, most)), [most]);
  const remove = useCallback((index: number) => setState(held => removeFile(held, index)), []);
  const clear = useCallback(() => setState(emptyHeld), []);
  const track = useCallback((index: number, upload: Upload | undefined) => setState(held => markUpload(held, index, upload)), []);
  const keep = useCallback((index: number, ref: string) => setState(held => markSaved(held, index, ref)), []);
  const lock = useCallback((sending: boolean) => setState(held => lockFiles(held, sending)), []);
  return { ...state, add, remove, clear, track, keep, lock };
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
