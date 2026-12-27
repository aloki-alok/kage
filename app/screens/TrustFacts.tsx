import { useState } from 'react';
import { IconTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Icon } from '../design/Icon.tsx';
import type { IconName } from '../design/icons.ts';
import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { isRare } from '../hub-client/options.ts';
import { ComputerOnly } from './ComputerOnly.tsx';
import { OptionGroup, RunRow } from './Options.tsx';
import type { SettingsState } from './useSettings.ts';
import styles from './FirstRun.module.css';

type Fact = { icon: IconName; title: string; line: string };

const whatItDoes = (who: string, computer: string): Fact[] => [
  { icon: 'file', title: 'It works as you', line: `${who} runs Claude Code on ${computer}. It can use your files, commands and connected accounts.` },
  { icon: 'shield', title: 'You choose when it asks', line: 'Commands follow your Claude Code settings. Messages and browser clicks may go without a yes.' },
  { icon: 'globe', title: 'What it reads goes to Claude', line: `It uses your own Claude account. Your chats and keys are saved on ${computer}.` },
];
const howToStop = (computer: string): Fact => ({ icon: 'stop', title: 'You can stop it at any time', line: `Press Stop in Settings, under Privacy. It also stops while ${computer} sleeps.` });

const REMOVE_GUIDE = 'https://github.com/aloki-alok/kage/blob/main/docs/using-kage.md#remove-kage';

export function TrustStep({ name, onNext }: { name: string; onNext: () => void }) {
  const who = shownName(name), computer = there('this Mac');
  return (
    <div className={styles.step}>
      <h1 className={styles.title}>What {who} can see and do</h1>
      <div className={`${styles.later} ${styles.groupGap}`}>
        <div className={styles.conns}>
          {[...whatItDoes(who, computer), howToStop(computer)].map(f => <div key={f.title} className={styles.fact}><IconTile name={f.icon} size={34} /><span className={styles.connText}><b>{f.title}</b><span>{f.line}</span></span></div>)}
        </div>
      </div>
      <div className={styles.acts}><Button tone="primary" size="large" onClick={onNext}>Continue<Icon name="next" /></Button></div>
    </div>
  );
}

function StopRow({ who }: { who: string }) {
  const [stopped, setStopped] = useState(false);
  if (stopped) return <RunRow key="start" run="start" label={`${who} is stopped`} description="It stays off until you start it, open the app or log in again." action="Start" onDone={r => { if (r.ok) setStopped(false); }} />;
  return <RunRow key="stop" run="stop" label={`Stop ${who}`} description={`Running work finishes first. It also stops while ${there('this Mac')} sleeps.`} action="Stop" onDone={r => { if (r.ok) setStopped(true); }} />;
}

export function PrivacyPage({ settings }: { settings: SettingsState }) {
  const { view, retry } = settings, who = shownName(view.kageName), saved = () => void retry();
  return (
    <>
      <FormGroup title={`What ${who} can see and do`}>
        {whatItDoes(who, there('this Mac')).map(f => <FormRow key={f.title} lead={<Icon name={f.icon} />} label={f.title} description={f.line} />)}
      </FormGroup>
      <ComputerOnly><OptionGroup options={view.options.filter(o => o.group === 'privacy' && !isRare(o))} onSaved={saved} /></ComputerOnly>
      {!throughDoor && (
        <FormGroup title="Stop or remove">
          <StopRow who={who} />
          <FormRow label={`Remove ${who}`} description="Your own files and your Claude sign-in stay."><Button size="small" onClick={() => window.open(REMOVE_GUIDE, '_blank', 'noopener')}>See steps</Button></FormRow>
        </FormGroup>
      )}
    </>
  );
}
