import type { ReactNode } from 'react';
import { SidebarSimple } from '@phosphor-icons/react';
import { Frame, type Edge } from './Frame.tsx';
import { IconButton } from './Button.tsx';
import { ChatHead, Column, ComposerDock, DrawerOnly } from './Thread.tsx';

export type SideParts = { body: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void; edge?: Edge };

type ShellProps = { side: SideParts; title?: string | undefined; sub?: ReactNode; tools?: ReactNode; onDetails?: (() => void) | undefined; children: ReactNode; composer?: ReactNode };

export function Shell({ side, title, sub, tools, onDetails, children, composer }: ShellProps) {
  const lead = side.hidden && side.onShow ? <DrawerOnly><IconButton label="Show the sidebar" onClick={side.onShow}><SidebarSimple size={18} /></IconButton></DrawerOnly> : undefined;
  return (
    <Frame side={side.body} sideOpen={!side.hidden} {...(side.onHide && { onSideClose: side.onHide })} {...(side.edge && { edge: side.edge })}>
      <ChatHead title={title} sub={sub} onDetails={onDetails} tools={tools} lead={lead} />
      <Column>{children}</Column>
      {composer ? <ComposerDock>{composer}</ComposerDock> : <div />}
    </Frame>
  );
}
