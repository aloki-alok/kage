import { useState } from 'react';
import type { ReactNode } from 'react';
import { Sheet } from '../../design/Dialog.tsx';
import { Shell } from '../../design/Shell.tsx';
import type { ConnectorView } from '../../hub-client/connectors.ts';
import type { SideRow } from '../../hub-client/sidebar.ts';
import { Body } from '../AppBody.tsx';
import { ConnectorsView } from '../Connectors.tsx';
import { DetailsBody, detailsTitle } from '../Details.tsx';
import { Settings } from '../Settings.tsx';
import { settingsPlace, type Section } from '../settings-sections.ts';
import { chatEntries, chatRow, failingRunner, fullSettings, jobRow, kageletRow, newSettings, settingsState, sidebar, uncheckedRunner } from './fixtures.ts';
import { useGallerySide } from './side.tsx';

const none = () => undefined;

export function SettingsPage({ kind }: { kind: 'full' | 'empty' | 'failed' }) {
  const side = useGallerySide(), [section, setSection] = useState<Section>(settingsPlace({ at: 'settings', section: new URLSearchParams(location.search).get('section') })?.section ?? 'you');
  const state = kind === 'full' ? settingsState(fullSettings) : kind === 'empty' ? settingsState(newSettings) : settingsState(newSettings, { loaded: true, loadFailed: true });
  return <Settings section={section} onSection={setSection} side={side} settings={state} runner={kind === 'full' ? failingRunner : uncheckedRunner} checking={false} onCheck={none} onWelcome={none} />;
}

export function ConnectorsPage({ list }: { list: ConnectorView[] | 'failed' }) {
  const side = useGallerySide();
  return <ConnectorsView frame={{ side }} settings={settingsState(fullSettings)} list={list} waiting={['github']} timedOut={['browser']} why={undefined} onConnect={none} onDisconnect={none} onCancel={none} onLink={none} onSaved={none} />;
}

function DetailsShell({ row, children }: { row: SideRow; children: ReactNode }) {
  const side = useGallerySide();
  return (
    <Shell side={side} title={row.title} onDetails={none}>
      <p>The details sheet is open on the right.</p>
      <Sheet open title={row.title} description={detailsTitle(row)}>{children}</Sheet>
    </Shell>
  );
}

export function DetailsPage({ kind }: { kind: 'chat' | 'job' | 'kagelet' | 'inbox' }) {
  const row = kind === 'chat' ? chatRow : kind === 'job' ? jobRow : kind === 'kagelet' ? kageletRow : sidebar.pinned;
  const body = <DetailsBody row={row} entries={kind === 'chat' ? chatEntries : []} whole cards={[]} sidebar={sidebar} needs={sidebar.needs} onOpen={none} onSteps={none} />;
  return <DetailsShell row={kind === 'inbox' ? { ...row, title: 'Kage' } : row}>{body}</DetailsShell>;
}

export function StoppedPage() {
  const side = useGallerySide();
  return <Shell side={side} title="Kage"><Body health={{ kind: 'closed' }} checking={false} onRetry={none} /></Shell>;
}

export function DownPage() {
  const side = useGallerySide();
  return <Shell side={side} title="Kage"><Body health={{ kind: 'hub-down' }} checking={false} onRetry={none} /></Shell>;
}
