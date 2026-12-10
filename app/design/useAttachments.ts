import { useCallback, useState } from 'react';
import { capAttachments } from './guard.ts';

export type Attachments = { files: File[]; notice?: string; add: (incoming: File[]) => void; remove: (index: number) => void; clear: () => void };

export function useAttachments(): Attachments {
  const [state, setState] = useState<{ files: File[]; notice?: string }>({ files: [] });
  const add = useCallback((incoming: File[]) => {
    setState(before => {
      const { files, notice } = capAttachments(before.files, incoming);
      return { files, ...(notice && { notice }) };
    });
  }, []);
  const remove = useCallback((index: number) => setState(before => ({ files: before.files.filter((_, i) => i !== index) })), []);
  const clear = useCallback(() => setState({ files: [] }), []);
  return { ...state, add, remove, clear };
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
