import { useEffect, useState } from 'react';
import { Attachments, type Attachment } from '../design/Chat.tsx';
import { fetchText } from '../hub-client/chat.ts';
import type { SavedFile } from '../../src/core/app-contract.ts';

const PICTURE = /\.(png|jpe?g|gif|webp)$/i;

export type ShownFile = Attachment | { name: string; markdown: string };

export function attachment({ name, ref }: Omit<SavedFile, 'type'>): ShownFile {
  if (!ref) return { name };
  const url = `/api/file?ref=${encodeURIComponent(ref)}`;
  if (PICTURE.test(ref)) return { name, picture: url };
  if (/\.html?$/i.test(ref)) return { name, html: url };
  if (/\.md$/i.test(ref)) return { name, markdown: url };
  return { name };
}

function MarkdownFile({ name, src, side }: { name: string; src: string; side?: 'start' | 'end' }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let live = true;
    void fetchText(src).then(t => { if (live && t) setText(t); });
    return () => { live = false; };
  }, [src]);
  return <Attachments files={[{ name, ...(text && { mdText: text }) }]} side={side} />;
}

export function fileViews(files: readonly ShownFile[], side?: 'start' | 'end') {
  return files.map((f, i) => 'markdown' in f ? <MarkdownFile key={i} name={f.name} src={f.markdown} side={side} /> : <Attachments key={i} files={[f]} side={side} />);
}
