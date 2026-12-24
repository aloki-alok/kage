import type { ReactNode } from 'react';
import { Shell } from '../../design/Shell.tsx';
import { STEPS, type StepName } from '../../design/firstrun.ts';
import { accountEnds, offeredAccounts } from '../../hub-client/accounts.ts';
import { waitsOf } from '../../hub-client/sidebar.ts';
import { FirstRunCard } from '../FirstRun.tsx';
import { ClaudeStep, ConnectStep, NameStep, NotifyStep, TaskStep } from '../FirstRunSteps.tsx';
import { NewChatView } from '../NewChat.tsx';
import { Palette } from '../Palette.tsx';
import { WhatsappLinkView } from '../WhatsappLink.tsx';
import { chatRow, connectorList, qr, sidebar } from './fixtures.ts';
import { useGallerySide } from './side.tsx';

const none = () => undefined;

function Behind({ children }: { children: ReactNode }) {
  const side = useGallerySide();
  return <Shell side={side} title="Kage"><p>Something sits on top of this chat.</p>{children}</Shell>;
}

export function NewChatPage() {
  const draft = 'Find out why the dialer dropped about thirty percent of Tuesday afternoon calls across every carrier, and draft a note for the team.';
  return <Behind><NewChatView show draft={draft} busy={false} problem="Kage is not answering on this Mac. Check your threads before trying again." onDraft={none} onSend={none} onOpenChange={none} /></Behind>;
}

export function WhatsappPage({ failed }: { failed?: boolean }) {
  const link = failed ? { phase: 'failed' as const, why: 'WhatsApp could not start. Press Try again.' } : { phase: 'scan' as const, qr };
  return <Behind><WhatsappLinkView link={link} onClose={none} /></Behind>;
}

export function PalettePage() {
  return <Behind><Palette open onClose={none} sidebar={sidebar} waits={waitsOf(sidebar, sidebar.needs, [])} current={chatRow} onOpen={none} onNextWaiting={none} onNewChat={none} onConnectors={none} onSettings={none} onMarkUnread={none} /></Behind>;
}

export type FirstRunName = StepName;

function step(name: FirstRunName): ReactNode {
  switch (name) {
    case 'name': return <NameStep name="alexandria-montgomery" onName={none} onNext={none} />;
    case 'claude': return <ClaudeStep name="kage" state="waiting" onSignIn={none} onCheck={none} onCancel={none} onNext={none} />;
    case 'notify': return <NotifyStep name="kage" preview onNext={none} />;
    case 'connect': return <ConnectStep name="kage" rows={offeredAccounts(connectorList)} states={{ slack: 'on', whatsapp: 'busy' }} ends={accountEnds(connectorList)} why="Still waiting for that sign-in. Finish it in the browser tab, then try again here." onConnect={none} onLink={none} onNext={none} />;
    case 'task': return <TaskStep connected={['slack', 'google', 'github']} finishing={false} why="Could not save your settings. Kage is not answering on this Mac." onFinish={none} />;
  }
}

export function FirstRunPage({ name }: { name: FirstRunName }) {
  return <FirstRunCard step={STEPS.indexOf(name)} dir={1} preview finishing={false} onBack={none} onSkip={none}>{step(name)}</FirstRunCard>;
}
