import { useState, type ReactNode } from 'react';
import { Shell } from '../../design/Shell.tsx';
import { Composer } from '../../design/Composer.tsx';
import { Activity, Quiet } from '../../design/Quiet.tsx';
import { usePhone } from '../../design/phone.ts';
import { useAttachments } from '../../design/useAttachments.ts';
import { OwnerTurn } from '../../design/Thread.tsx';
import { actions, show } from '../../design/gallery/navigate.ts';
import { useGallerySide } from './side.tsx';

export function HomePage({ children }: { children?: ReactNode }) {
  const side = useGallerySide(), [busy, setBusy] = useState(true), [draft, write] = useState(''), [sent, setSent] = useState<string[]>([]);
  const attach = useAttachments(), phone = usePhone(), fresh = !sent.length;
  function send() {
    setSent([...sent, [draft, ...attach.files.map(f => f.name)].filter(Boolean).join('\n')]);
    write('');
    attach.files.forEach(() => attach.remove(0));
  }
  const composer = <Composer placeholder="Ask Kage" value={draft} onChange={write} attach={attach} onTalk={actions.onTalk} onSend={send} />;
  return (
    <Shell side={side} title={fresh && !phone ? undefined : 'Kage'} icon="kage" composer={fresh && !phone ? undefined : composer}>
      {fresh ? (
        <Quiet title="All caught up" composer={phone ? undefined : composer}>
          {busy && <Activity onOpen={() => show('thread')} onStop={() => setBusy(false)}>Telling Mira her refund is in.</Activity>}
        </Quiet>
      ) : sent.map((text, i) => <OwnerTurn key={i}>{text}</OwnerTurn>)}
      {children}
    </Shell>
  );
}
