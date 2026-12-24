import { there } from '../hub-client/computer.ts';
import { useState } from 'react';
import { Button } from '../design/Button.tsx';
import { Dialog, Sheet } from '../design/Dialog.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { connectorNote, disconnectAsk, guidanceOf, type ConnectorView } from '../hub-client/connectors.ts';
import { MailWatch } from './MailWatch.tsx';
import { OptionGroup, RunRow } from './Options.tsx';
import type { SettingsState } from './useSettings.ts';
import styles from './Connectors.module.css';

const HEARS_FROM_OUTSIDE = ['voice', 'siri', 'sms', 'github', 'meeting'];

export const hasSettings = (c: ConnectorView, settings: SettingsState) => settings.view.options.some(o => o.group === c.name) || c.name === 'browser' || (c.name === 'google' && (c.state === 'on' || c.state === 'waiting'));

type Props = { c: ConnectorView; settings: SettingsState; onClose: () => void; onChanged: () => void; onDisconnect: (name: string) => void };

function Disconnect({ c, onYes }: { c: ConnectorView; onYes: () => void }) {
  const [asking, setAsking] = useState(false), ask = disconnectAsk(c);
  return (
    <FormGroup>
      <FormRow label="Disconnect"><Button size="small" onClick={() => setAsking(true)}>Disconnect</Button></FormRow>
      <Dialog open={asking} onOpenChange={setAsking} title={ask.title} description={ask.lose} footer={<><Button tone="outline" onClick={() => setAsking(false)}>Cancel</Button><Button tone="destructive" onClick={onYes}>Disconnect</Button></>} />
    </FormGroup>
  );
}

export function ConnectorSheet({ c, settings, onClose, onChanged, onDisconnect }: Props) {
  const all = settings.view.options.filter(o => o.group === c.name), setUp = c.state !== 'unset';
  const saved = () => { void settings.retry(); onChanged(); };
  const switches = setUp ? all.filter(o => o.kind === 'switch') : [];
  const fields = all.filter(o => o.kind !== 'switch' && o.kind !== 'number');
  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }} title={c.title} description={guidanceOf(c) ?? connectorNote(c.name, c.state)}>
      <div className={styles.sheet}>
        <OptionGroup options={switches} onSaved={saved} />
        {c.name === 'google' && c.state === 'on' && <FormGroup><MailWatch settings={settings} /></FormGroup>}
        {c.name === 'browser' && <FormGroup title="Chrome extension"><RunRow run="pair-chrome" label={c.state === 'unset' ? 'Pair Chrome' : 'Pair Chrome again'} description="Opens Chrome's extensions page and shows the folder to add." action="Pair" onDone={saved} /></FormGroup>}
        <OptionGroup title={setUp ? 'Settings' : 'Set it up'} options={fields} onSaved={saved} />
        {HEARS_FROM_OUTSIDE.includes(c.name) && <FormGroup title="Public address"><RunRow run="tunnel" label={`Let it reach ${there('this Mac')}`} description="Opens an address through Tailscale for the connectors that need one." action="Open" onDone={saved} /></FormGroup>}
        <OptionGroup title="Limits" options={all.filter(o => o.kind === 'number')} onSaved={saved} />
        {(c.can === 'disconnect' || c.can === 'install') && c.name !== 'slack' && <Disconnect c={c} onYes={() => { onDisconnect(c.name); onClose(); }} />}
      </div>
    </Sheet>
  );
}
