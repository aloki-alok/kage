import { useState } from 'react';
import type { Edge } from '../../design/Frame.tsx';
import type { SideParts } from '../../design/Shell.tsx';
import { readSide, type Side } from '../../design/side-width.ts';
import { ChatList } from '../../design/ChatList.tsx';
import { HomeTile, OwnerRow, PhoneNudge } from '../../design/ListRow.tsx';
import { KageAvatar } from '../../design/Avatar.tsx';
import { recentRows } from '../../design/gallery/fixtures.ts';
import { toRow } from '../../design/gallery/rows.ts';

import { actions, show } from '../../design/gallery/navigate.ts';

function SideFoot() {
  const [nudge, setNudge] = useState(new URLSearchParams(location.search).has('nudge'));
  return (
    <>
      <PhoneNudge name="Kage" open={nudge} onSetUp={() => show('pc-from-nudge')} onDismiss={() => setNudge(false)} />
      <OwnerRow name="Sam Rivera" onSettings={() => show('settings')} onConnectors={actions.onConnectors} connectedPage={new URLSearchParams(location.search).get('screen')?.startsWith('connectors')} />
    </>
  );
}

export function useGallerySide(): SideParts {
  const params = new URLSearchParams(location.search);
  const [open, setOpen] = useState(() => !matchMedia('(max-width: 719px)').matches || params.get('side') === 'open');
  const [layout, setLayout] = useState<Side>(() => ({ ...readSide(undefined), collapsed: params.get('side') === 'collapsed' }));
  const edge: Edge = { side: layout, label: layout.collapsed ? 'Drag to show the list, or press ⌃⌘S' : 'Drag to resize the list. ⌃⌘S hides it', onChange: next => setLayout(next) };
  const screen = params.get('screen') ?? '';
  const home = <HomeTile mark={<KageAvatar size={20} radius={5} />} name="Kage" count={0} countLabel="No decisions" current={['home', 'talk', 'call'].includes(screen)} onSelect={() => show('home')} />;
  const body = <ChatList home={home} foot={<SideFoot />} state={{ kind: 'ready', rows: recentRows.map(row => ({ ...toRow(row), needs: false, ...(row.id === 'r1' && { working: true, unread: false }) })) }} empty="Nothing here yet." {...actions} onTalk={screen.startsWith('talk') || screen === 'call' ? undefined : actions.onTalk} onRetry={() => location.reload()} />;
  return { body, hidden: !open, onShow: () => setOpen(true), onHide: () => setOpen(false), edge };
}
