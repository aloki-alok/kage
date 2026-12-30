import { there } from '../hub-client/computer.ts';
import { useState, type ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { Dialog, Sheet } from '../design/Dialog.tsx';
import { FoldRow, FormGroup, FormPart, FormRow } from '../design/Form.tsx';
import { disconnectAsk, guidanceOf, guideFor, type ConnectorView } from '../hub-client/connectors.ts';
import { isRare } from '../hub-client/options.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { OptionGroup, OptionRows, RunRow } from './Options.tsx';
import { SlackReady, SlackSetup } from './SlackSetup.tsx';
import type { SettingsState } from './useSettings.ts';
import styles from './Connectors.module.css';

const HEARS_FROM_OUTSIDE = ['voice', 'siri', 'sms', 'github', 'meeting'];

type Props = { c: ConnectorView; about?: string; children?: ReactNode; settings: SettingsState; onClose: () => void; onChanged: () => void; onDisconnect: (name: string) => void };

function Disconnect({ c, onYes }: { c: ConnectorView; onYes: () => void }) {
  const [asking, setAsking] = useState(false), ask = disconnectAsk(c);
  return (
    <FormGroup>
      <FormRow label="Disconnect"><Button size="small" onClick={() => setAsking(true)}>Disconnect</Button></FormRow>
      <Dialog open={asking} onOpenChange={setAsking} title={ask.title} description={ask.lose} footer={<><Button tone="outline" onClick={() => setAsking(false)}>Cancel</Button><Button tone="destructive" onClick={onYes}>Disconnect</Button></>} />
    </FormGroup>
  );
}

export function GuideRow({ name }: { name: string }) {
  const guide = guideFor(name);
  return guide ? <FormGroup><FormRow label="Setup guide"><Button size="small" onClick={() => window.open(guide, '_blank', 'noopener')}>Open the guide</Button></FormRow></FormGroup> : null;
}

function SlackSteps({ create }: { create: string }) {
  return (
    <>
      <FormRow label="1. Create the app" description="Pick your workspace, then Next and Create"><Button size="small" onClick={() => window.open(create, '_blank', 'noopener')}>Open Slack</Button></FormRow>
      <FormRow label="2. App-level token" description="In Basic Information, make one with connections:write" />
      <FormRow label="3. Bot and user tokens" description="In Install App, press Install, then copy both" />
    </>
  );
}

export function ConnectorSheet({ c, about = c.state === 'on' && !c.problem ? undefined : guidanceOf(c), children, settings, onClose, onChanged, onDisconnect }: Props) {
  const [create] = useState(c.create), [wasDown] = useState(c.state === 'unset' || c.state === 'trouble'), all = settings.view.options.filter(o => o.group === c.name), setUp = c.state !== 'unset', justAdded = c.name === 'slack' && wasDown && (c.state === 'on' || c.state === 'waiting'), signIn = c.name === 'slack' && (c.can === 'connect' || (Boolean(create) && !setUp));
  const saved = () => { void settings.retry(); onChanged(); };
  const switches = setUp ? all.filter(o => o.kind === 'switch') : [];
  const fields = all.filter(o => o.kind !== 'switch' && !isRare(o) && !(create && o.key === 'slack.signing')), rare = all.filter(isRare);
  const tunnel = HEARS_FROM_OUTSIDE.includes(c.name) && <RunRow run="tunnel" label="Public address" info={`Lets this connector reach ${there('this Mac')} from the internet, through Tailscale.`} action="Open" onDone={saved} />;
  const shownAbout = justAdded ? undefined : about;
  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }} title={c.title} {...(shownAbout && { description: shownAbout })}>
      <div className={styles.sheet}>
        {!signIn && !justAdded && children}
        <OptionGroup options={switches} onSaved={saved} />
        {c.name === 'browser' && <FormGroup><RunRow run="pair-chrome" label={setUp ? 'Pair Chrome again' : 'Pair Chrome'} info="Opens the extensions page in Chrome, where you finish the pairing." action="Pair" onDone={saved} /></FormGroup>}
        {justAdded && <SlackReady c={c} name={shownName(settings.view.kageName)} onClose={onClose} />}
        {signIn
          ? <SlackSetup c={c} onLook={onChanged}><FormPart title="Use my own app">{create && <SlackSteps create={create} />}<OptionRows options={fields} onSaved={saved} /></FormPart></SlackSetup>
          : !justAdded && <OptionGroup options={fields} onSaved={saved} />}
        {tunnel && c.state !== 'on' && <FormGroup>{tunnel}</FormGroup>}
        {(!signIn || setUp) && !justAdded && (rare.length > 0 || (tunnel && c.state === 'on')) && <FormGroup><FoldRow label="More options"><OptionRows options={rare} onSaved={saved} />{c.state === 'on' && tunnel}</FoldRow></FormGroup>}
        {c.state !== 'on' && <GuideRow name={c.name} />}
        {(c.can === 'disconnect' || c.can === 'install') && c.name !== 'slack' && <Disconnect c={c} onYes={() => { onDisconnect(c.name); onClose(); }} />}
      </div>
    </Sheet>
  );
}
