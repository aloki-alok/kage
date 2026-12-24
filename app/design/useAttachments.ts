import { useCallback, useState } from 'react';
import { addFiles, emptyHeld, removeFile, type Held } from './attachments.ts';

export type { Upload } from './attachments.ts';
export type Attachments = Held & {
  add: (incoming: File[]) => void;
  remove: (index: number) => void;
};

export function useAttachments({ most = Infinity, start }: { most?: number; start?: Partial<Held> } = {}): Attachments {
  const [state, setState] = useState<Held>({ ...emptyHeld, ...start });
  const add = useCallback((incoming: File[]) => setState(held => addFiles(held, incoming, most)), [most]);
  const remove = useCallback((index: number) => setState(held => removeFile(held, index)), []);
  return { ...state, add, remove };
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
