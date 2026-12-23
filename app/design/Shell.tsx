import type { ReactNode } from 'react';
import type { Accent } from './accent.ts';
import type { IconName } from './icons.ts';
import { Icon } from './Icon.tsx';
import { Frame, type Edge } from './Frame.tsx';
import { IconButton } from './Button.tsx';
import { ChatHead, Column, ComposerDock, DrawerOnly } from './Thread.tsx';

export type SideParts = { body: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void; edge?: Edge };

type ShellProps = { side: SideParts; title?: string | undefined; sub?: ReactNode; tools?: ReactNode; onDetails?: (() => void) | undefined; children: ReactNode; composer?: ReactNode; accent?: Accent | undefined; icon?: IconName | undefined };

export function Shell({ side, title, sub, tools, onDetails, children, composer, accent, icon }: ShellProps) {
  const lead = side.hidden && side.onShow ? <DrawerOnly><IconButton label="Show the sidebar" onClick={side.onShow}><Icon name="side" size={18} /></IconButton></DrawerOnly> : undefined;
  return (
    <Frame accent={accent} side={side.body} sideOpen={!side.hidden} {...(side.onHide && { onSideClose: side.onHide })} {...(side.edge && { edge: side.edge })}>
      <ChatHead title={title} icon={icon} sub={sub} onDetails={onDetails} tools={tools} lead={lead} />
      <Column>{children}</Column>
      {composer ? <ComposerDock>{composer}</ComposerDock> : <div />}
    </Frame>
  );
}
