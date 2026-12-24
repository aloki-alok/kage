import { useState } from 'react';
import type { Edge } from '../../design/Frame.tsx';
import type { SideParts } from '../../design/Shell.tsx';
import { readSide, type Side } from '../../design/side-width.ts';
import { ChatList } from '../../design/ChatList.tsx';
import { HomeTile, OwnerRow, PhoneNudge } from '../../design/ListRow.tsx';
import { KageAvatar } from '../../design/Avatar.tsx';
import { recentRows } from '../../design/gallery/fixtures.ts';
import { toRow } from '../../design/gallery/rows.ts';

const none = () => undefined;

function SideFoot() {
  const [nudge, setNudge] = useState(true);
  return (
    <>
      <PhoneNudge name="Kage" open={nudge} onSetUp={() => setNudge(false)} onDismiss={() => setNudge(false)} />
      <OwnerRow name="Sam Rivera" note="Kage is on" onSettings={none} {...(!nudge && { onPhone: () => setNudge(true) })} />
    </>
  );
}

export function useGallerySide(): SideParts {
  const params = new URLSearchParams(location.search);
  const [open, setOpen] = useState(() => !matchMedia('(max-width: 719px)').matches || params.get('side') === 'open');
  const [layout, setLayout] = useState<Side>(() => ({ ...readSide(undefined), collapsed: params.get('side') === 'collapsed' }));
  const edge: Edge = { side: layout, label: layout.collapsed ? 'Drag to show the list, or press ⌃⌘S' : 'Drag to resize the list. ⌃⌘S hides it', onChange: next => setLayout(next) };
  const home = <HomeTile mark={<KageAvatar size={48} radius={12} />} name="Kage" word="kage" count={0} countLabel="No decisions" current={false} onSelect={none} />;
  const body = <ChatList home={home} foot={<SideFoot />} state={{ kind: 'ready', rows: recentRows.map(toRow) }} empty="Nothing here yet." onSelect={none} onSearch={none} onNewChat={none} onRetry={none} />;
  return { body, hidden: !open, onShow: () => setOpen(true), onHide: () => setOpen(false), edge };
}
