import type { ReactNode } from 'react';
import { SidebarSimple } from '@phosphor-icons/react';
import { Frame } from './Frame.tsx';
import { IconButton } from './Button.tsx';
import { ChatHead, Column, ComposerDock } from './Thread.tsx';

export type SideParts = { body: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void };

type ShellProps = { side: SideParts; title?: string | undefined; sub?: ReactNode; tools?: ReactNode; onDetails?: (() => void) | undefined; children: ReactNode; composer?: ReactNode };

export function Shell({ side, title, sub, tools, onDetails, children, composer }: ShellProps) {
  const lead = side.hidden && side.onShow ? <IconButton label="Show the sidebar" onClick={side.onShow}><SidebarSimple size={18} /></IconButton> : undefined;
  return (
    <Frame side={side.body} sideOpen={!side.hidden} {...(side.onHide && { onSideClose: side.onHide })}>
      <ChatHead title={title} sub={sub} onDetails={onDetails} tools={tools} lead={lead} />
      <Column>{children}</Column>
      {composer ? <ComposerDock>{composer}</ComposerDock> : <div />}
    </Frame>
  );
}
