import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { Banner, Skeleton } from '../design/Feedback.tsx';
import { FormPage } from '../design/Form.tsx';
import { usePhone } from '../design/phone.ts';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { Select } from '../design/Select.tsx';
import { Tabs } from '../design/Tabs.tsx';
import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import type { Runner } from '../hub-client/health.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { AlertsPage, DeviceAlerts } from './AlertSettings.tsx';
import { ComputerOnly } from './ComputerOnly.tsx';
import { Connectors } from './Connectors.tsx';
import { AppearanceGroup, GeneralPage, type OpenSetup } from './GeneralSettings.tsx';
import { KagePage } from './KageSettings.tsx';
import { PhoneSection } from './PhoneSection.tsx';
import { claudeTrouble } from './runner-state.ts';
import { SECTIONS, type Section } from './settings-sections.ts';
import { PrivacyPage } from './TrustFacts.tsx';
import type { SettingsState } from './useSettings.ts';
import { VoiceGroup } from './VoiceSettings.tsx';
import styles from './Settings.module.css';

const WAITING_LABELS: Record<string, string> = { channel: 'Questions channel', notifications: 'Notifications', gmailWatch: 'Mail watch', name: 'Your name', phone: 'Phone', kageName: 'Kage name' };

export type SettingsProps = { side: SideParts; talkBar?: ReactNode; section: Section; onSection: (next: Section) => void; settings: SettingsState; runner: Runner; checking: boolean; onCheck: () => void; onWelcome?: OpenSetup };

export function SettingsGate({ settings, children }: { settings: SettingsState; children: ReactNode }) {
  const { loaded, loadFailed, retry, why, view } = settings;
  return (
    <>
      {!loaded && <Skeleton lines={[60, 80, 70]} />}
      {loaded && loadFailed && <Banner>Could not load your settings. Nothing was changed. <Button size="small" onClick={() => void retry()}>Try again</Button></Banner>}
      {loaded && !loadFailed && view.waiting.length > 0 && <p className={styles.waits} role="status">Starts when {shownName(view.kageName)} is quiet: {view.waiting.map(f => WAITING_LABELS[f] ?? f).join(', ')}.</p>}
      {loaded && !loadFailed && children}
      {why && <div className={styles.trouble} role="alert"><Banner>{why}</Banner></div>}
    </>
  );
}

export function SectionPage({ section, settings, runner, checking, onCheck, onWelcome }: Omit<SettingsProps, 'side' | 'talkBar' | 'onSection'>) {
  const { view, change, forget, retry } = settings, more = { options: view.options, onSaved: () => void retry() };
  const phone = usePhone(), here = throughDoor && <DeviceAlerts who={shownName(view.kageName)} on={view.notifications} />;
  switch (section) {
    case 'you': return <>{throughDoor && <AppearanceGroup />}{!(throughDoor && phone) && <ComputerOnly><GeneralPage view={view} change={change} forget={forget} onWelcome={onWelcome} /></ComputerOnly>}</>;
    case 'kage': return <ComputerOnly><KagePage {...more} view={view} change={change} runner={runner} checking={checking} onCheck={onCheck} /></ComputerOnly>;
    case 'alerts': return <>{here}{!(throughDoor && phone) && <ComputerOnly><AlertsPage view={view} change={change} onSaved={more.onSaved} /></ComputerOnly>}</>;
    case 'phone': return throughDoor ? null : <PhoneSection />;
    case 'voice': return <VoiceGroup view={view} change={change} />;
    case 'privacy': return <PrivacyPage settings={settings} />;
    case 'connectors': return <Connectors settings={settings} />;
  }
}

export const SavedNote = ({ settings }: { settings: SettingsState }) => <p aria-live="polite" className={styles.saved}>{settings.saving ? 'Saving…' : settings.savedNote}</p>;

export function Settings({ side, talkBar, section, onSection, ...page }: SettingsProps) {
  const { view } = page.settings;
  const [byKeys, setByKeys] = useState(false), [way, setWay] = useState<'on' | 'back'>('on');
  const top = useRef<HTMLDivElement>(null);
  const tabs = SECTIONS.map(t => ({ id: t.id, label: t.id === 'kage' ? shownName(view.kageName) : t.label, count: t.id === 'kage' && claudeTrouble(page.runner, view) ? 1 : 0 }));
  const show = (next: Section, keys: boolean) => { const at = (id: Section) => tabs.findIndex(t => t.id === id); setWay(at(next) < at(section) ? 'back' : 'on'); onSection(next); setByKeys(keys); top.current?.closest('[data-scroller]')?.scrollTo({ top: 0 }); };
  return (
    <Shell side={side} title="Settings" sub={`${shownName(view.kageName)} on ${there('this Mac')}`} composer={talkBar}>
      <FormPage>
        <SettingsGate settings={page.settings}>
          <div ref={top} className={styles.tabBar}>
            <Tabs label="Settings sections" tabs={tabs} current={section} onChange={show} focused={byKeys} />
            <div className={styles.choose}>
              <Select label="Settings section" value={section} options={tabs.map(t => ({ value: t.id, label: t.count ? `${t.label} (${t.count})` : t.label }))} onChange={next => show(next, false)} />
            </div>
            <SavedNote settings={page.settings} />
          </div>
          <div key={section} role="tabpanel" aria-label={tabs.find(t => t.id === section)?.label} className={styles.pane} data-way={way}>
            <SectionPage section={section} {...page} />
          </div>
        </SettingsGate>
      </FormPage>
    </Shell>
  );
}
