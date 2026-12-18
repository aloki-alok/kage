import { useCallback, useState } from 'react';
import { capAttachments, refuseOversized } from './guard.ts';

export type Upload = number | 'failed';
type Held = { files: File[]; uploads: Upload[]; notice?: string };
export type Attachments = Held & { add: (incoming: File[]) => void; remove: (index: number) => void; clear: () => void; track: (index: number, upload: Upload | undefined) => void };

export function useAttachments({ most = Infinity, start }: { most?: number; start?: Held } = {}): Attachments {
  const [state, setState] = useState<Held>(start ?? { files: [], uploads: [] });
  const add = useCallback((incoming: File[]) => {
    setState(before => {
      const sized = refuseOversized(incoming, most);
      const { files, notice } = capAttachments(before.files, sized.files);
      const shown = [sized.notice, notice].filter(Boolean).join(' ');
      return { files, uploads: [], ...(shown && { notice: shown }) };
    });
  }, [most]);
  const remove = useCallback((index: number) => setState(before => ({ files: before.files.filter((_, i) => i !== index), uploads: before.uploads.filter((_, i) => i !== index) })), []);
  const clear = useCallback(() => setState({ files: [], uploads: [] }), []);
  const track = useCallback((index: number, upload: Upload | undefined) => setState(before => {
    const uploads = [...before.uploads];
    uploads[index] = upload as Upload;
    return { ...before, uploads };
  }), []);
  return { ...state, add, remove, clear, track };
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
