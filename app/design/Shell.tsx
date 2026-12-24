import type { ReactNode } from 'react';
import type { Accent } from './accent.ts';
import { Icon } from './Icon.tsx';
import { Frame, type Edge } from './Frame.tsx';
import { IconButton } from './Button.tsx';
import { ChatHead, Column, ComposerDock, DrawerOnly, type HeadIcon } from './Thread.tsx';

export type SideParts = { body: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void; edge?: Edge };
export type Arriving = { onList: () => void };

type ShellProps = { arriving?: Arriving | undefined; side: SideParts; title?: string | undefined; sub?: ReactNode; tools?: ReactNode; onDetails?: (() => void) | undefined; children: ReactNode; composer?: ReactNode; accent?: Accent | undefined; icon?: HeadIcon | undefined; onRenamed?: ((typed?: string) => void) | undefined; editName?: string | undefined };

export function Shell({ side, title, sub, tools, onDetails, children, composer, accent, icon, onRenamed, editName, arriving }: ShellProps) {
  const lead = arriving ? <IconButton label="Show the sidebar" onClick={arriving.onList}><Icon name="side" size={18} /></IconButton> : side.hidden && side.onShow ? <DrawerOnly><IconButton label="Show the sidebar" onClick={side.onShow}><Icon name="side" size={18} /></IconButton></DrawerOnly> : undefined;
  return (
    <Frame accent={accent} arriving={Boolean(arriving)} side={side.body} sideOpen={!side.hidden} {...(side.onHide && { onSideClose: side.onHide })} {...(side.edge && { edge: side.edge })}>
      <ChatHead title={arriving ? undefined : title} icon={icon} sub={sub} onDetails={onDetails} tools={tools} lead={lead} onRenamed={onRenamed} editName={editName} />
      <Column>{children}</Column>
      {composer ? <ComposerDock>{composer}</ComposerDock> : <div />}
    </Frame>
  );
}
