export type FileKind = 'pdf' | 'picture' | 'text' | 'archive' | 'sheet' | 'other';

const BY_EXTENSION: Record<string, FileKind> = {
  pdf: 'pdf', png: 'picture', jpg: 'picture', jpeg: 'picture', gif: 'picture', webp: 'picture',
  txt: 'text', md: 'text', markdown: 'text', log: 'text', json: 'text', html: 'text', htm: 'text',
  zip: 'archive', gz: 'archive', tgz: 'archive', tar: 'archive', csv: 'sheet', tsv: 'sheet', xlsx: 'sheet',
};

export function fileKind(name: string, type?: string): FileKind {
  if (type === 'application/pdf') return 'pdf';
  if (type?.startsWith('image/')) return 'picture';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? 'other' : 'other';
}
