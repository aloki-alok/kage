import type { ReactNode } from 'react';
import type { Accent } from './accent.ts';
import { Icon } from './Icon.tsx';
import { Frame, type Edge } from './Frame.tsx';
import { IconButton } from './Button.tsx';
import { ChatHead, Column, ComposerDock, DrawerOnly, type HeadIcon } from './Thread.tsx';

export type SideParts = { body?: ReactNode; hidden?: boolean; onShow?: () => void; onHide?: () => void; edge?: Edge; phone?: { back?: () => void } };

type ShellProps = { side: SideParts; title?: string | undefined; sub?: ReactNode; tools?: ReactNode; onDetails?: (() => void) | undefined; children: ReactNode; composer?: ReactNode; accent?: Accent | undefined; icon?: HeadIcon | undefined; onRenamed?: ((typed?: string) => void) | undefined; editName?: string | undefined };

export function Shell({ side, title, sub, tools, onDetails, children, composer, accent, icon, onRenamed, editName }: ShellProps) {
  const back = side.phone?.back;
  const drawer = side.hidden && side.onShow ? <DrawerOnly><IconButton label="Show the sidebar" onClick={side.onShow}><Icon name="side" size={18} /></IconButton></DrawerOnly> : undefined;
  const lead = back ? <IconButton label="Back" data-back onClick={back}><Icon name="back" size={18} /></IconButton> : drawer;
  return (
    <Frame accent={accent} side={side.body} {...(side.hidden !== undefined && { sideOpen: !side.hidden })} {...(side.onHide && { onSideClose: side.onHide })} {...(side.edge && { edge: side.edge })}>
      <ChatHead title={title} icon={icon} sub={sub} onDetails={onDetails} tools={tools} lead={lead} onRenamed={onRenamed} editName={editName} />
      <Column>{children}</Column>
      {composer ? <ComposerDock>{composer}</ComposerDock> : <div />}
    </Frame>
  );
}
