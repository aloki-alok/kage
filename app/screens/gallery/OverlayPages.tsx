import { useState, type ReactNode } from 'react';
import { HomePage } from './HomePage.tsx';
import { STEPS, type StepName } from '../../design/firstrun.ts';
import { reachRows } from '../../hub-client/accounts.ts';
import { waitsOf } from '../../hub-client/sidebar.ts';
import { FirstRunCard } from '../FirstRun.tsx';
import { ClaudeStep, NameStep, NotifyStep, TaskStep } from '../FirstRunSteps.tsx';
import { TrustStep } from '../TrustFacts.tsx';
import { ReachStepView } from '../ReachStep.tsx';
import { NewChatView } from '../NewChat.tsx';
import { Palette } from '../Palette.tsx';
import { WhatsappLinkView } from '../WhatsappLink.tsx';
import { chatRow, qr, sidebar } from './fixtures.ts';
import { actions, show } from '../../design/gallery/navigate.ts';

const none = () => undefined;

function Behind({ children }: { children: ReactNode }) {
  return <HomePage>{children}</HomePage>;
}

export function NewChatPage() {
  const [draft, setDraft] = useState('Find out why the dialer dropped about thirty percent of Tuesday afternoon calls across every carrier, and draft a note for the team.');
  return <Behind><NewChatView show draft={draft} busy={false} problem="Kage is not answering on this Mac. Check your threads before trying again." onDraft={setDraft} onSend={() => show('chat')} onOpenChange={open => { if (!open) show('home'); }} /></Behind>;
}

export function WhatsappPage({ failed }: { failed?: boolean }) {
  const link = failed ? { phase: 'failed' as const, why: 'WhatsApp could not start. Press Try again.' } : { phase: 'scan' as const, qr };
  return <Behind><WhatsappLinkView link={link} onClose={() => show('home')} /></Behind>;
}

export function PalettePage() {
  return <Behind><Palette open onClose={() => show('home')} sidebar={sidebar} waits={waitsOf(sidebar, sidebar.needs, [])} current={chatRow} onOpen={() => show('thread')} onNextWaiting={() => show('chat')} onNewChat={actions.onNewChat} onConnectors={actions.onConnectors} onSettings={() => show('settings')} onMarkUnread={none} /></Behind>;
}

export type FirstRunName = StepName;

function step(name: FirstRunName): ReactNode {
  switch (name) {
    case 'name': return <NameStep name="alexandria-montgomery" onName={none} onNext={none} />;
    case 'trust': return <TrustStep name="kage" onNext={none} />;
    case 'claude': return <ClaudeStep name="kage" state="waiting" onSignIn={none} onCheck={none} onCancel={none} onNext={none} />;
    case 'notify': return <NotifyStep name="kage" preview onSeen={none} onLater={none} />;
    case 'reach': return <ReachStepView name="kage" rows={reachRows([], 0)} states={{}} last onAct={none} onNext={none} />;
    case 'task': return <TaskStep connected={['slack', 'google', 'github']} finishing={false} why="Could not save your settings. Kage is not answering on this Mac." onFinish={none} />;
  }
}

export function FirstRunPage({ name }: { name: FirstRunName }) {
  return <FirstRunCard step={STEPS.indexOf(name)} dir={1} preview finishing={false} onBack={none} onSkip={none}>{step(name)}</FirstRunCard>;
}
