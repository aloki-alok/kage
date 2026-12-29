import { useState } from 'react';
import { Composer } from '../../design/Composer.tsx';
import { usePhone } from '../../design/phone.ts';
import { Shell } from '../../design/Shell.tsx';
import { actions } from '../../design/gallery/navigate.ts';
import { useAttachments } from '../../design/useAttachments.ts';
import { MAIN_ROW } from '../../hub-client/sidebar.ts';
import { useWaits } from '../useWaits.ts';
import { Waits } from '../WaitCards.tsx';
import { asks } from './asks.ts';
import { sidebar } from './fixtures.ts';
import { useGallerySide } from './side.tsx';

const none = () => undefined;

export function AsksPage() {
  const side = useGallerySide(), attach = useAttachments(), [draft, write] = useState('');
  const { stack } = useWaits({ sidebar, asks, cards: [], row: MAIN_ROW, chat: MAIN_ROW.key, pendingSent: false, onAdvance: none });
  return (
    <Shell side={side} title={usePhone() ? 'Kage' : undefined} icon="kage" composer={<Composer placeholder="Ask Kage" value={draft} onChange={write} attach={attach} onTalk={actions.onTalk} onSend={none} />}>
      <Waits stack={{ ...stack, onAct: async () => undefined }} row={MAIN_ROW} onOpen={none} />
    </Shell>
  );
}
