import { Button } from '../design/Button.tsx';
import { Sheet } from '../design/Dialog.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { connectorNote, guidanceOf, type ConnectorView } from '../hub-client/connectors.ts';
import { MailWatch } from './MailWatch.tsx';
import { OptionGroup, RunRow } from './Options.tsx';
import type { SettingsState } from './useSettings.ts';
import styles from './Connectors.module.css';

const HEARS_FROM_OUTSIDE = ['voice', 'siri', 'sms', 'github', 'meeting'];

const LEAVES: Record<string, string> = {
  google: 'Kage forgets this sign-in. Remove the grant itself at myaccount.google.com/permissions.',
  github: 'Kage forgets its GitHub keys. The app stays on GitHub until you delete it there.',
};

export const hasSettings = (c: ConnectorView, settings: SettingsState) => settings.view.options.some(o => o.group === c.name) || c.name === 'browser' || (c.name === 'google' && c.state === 'on');

type Props = { c: ConnectorView; settings: SettingsState; onClose: () => void; onChanged: () => void; onDisconnect: (name: string) => void };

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
        {c.name === 'browser' && <FormGroup title="Chrome extension"><RunRow run="pair-chrome" label={c.state === 'on' ? 'Pair Chrome again' : 'Pair Chrome'} description="Opens Chrome's extensions page and shows the folder to add." action="Pair" onDone={saved} /></FormGroup>}
        <OptionGroup title={setUp ? 'Settings' : 'Set it up'} options={fields} onSaved={saved} />
        {HEARS_FROM_OUTSIDE.includes(c.name) && <FormGroup title="Public address"><RunRow run="tunnel" label="Let it reach this Mac" description="Opens an address through Tailscale for the connectors that need one." action="Open" onDone={saved} /></FormGroup>}
        <OptionGroup title="Limits" options={all.filter(o => o.kind === 'number')} onSaved={saved} />
        {c.can === 'disconnect' && c.name !== 'slack' && <FormGroup><FormRow label="Disconnect" description={LEAVES[c.name]}><Button size="small" onClick={() => { onDisconnect(c.name); onClose(); }}>Disconnect</Button></FormRow></FormGroup>}
      </div>
    </Sheet>
  );
}
