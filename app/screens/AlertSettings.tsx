import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { usePhone } from '../design/phone.ts';
import { Segmented } from '../design/Segmented.tsx';
import { Switch } from '../design/Switch.tsx';
import { ALERT_PREVIEWS, writePref } from '../host/prefs.ts';
import { usePref } from '../host/use-prefs.ts';
import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { shownName } from '../hub-client/kage-name.ts';
import type { Channel, SettingsView } from '../hub-client/settings.ts';
import { MailWatch } from './MailWatch.tsx';
import { useConnectorOn } from './useConnectorOn.ts';
import { useNotificationSetup } from './useNotificationSetup.ts';
import type { SettingsState } from './useSettings.ts';

type Change = SettingsState['change'];

const CHANNELS = [{ value: 'app', label: 'This app' }, { value: 'slack', label: 'Slack DM' }] as const;

function NotifyPermissionRow({ who, phone = false }: { who: string; phone?: boolean }) {
  const check = useNotificationSetup(false, who, phone);
  return (
    <FormRow label={phone ? 'Notifications' : check.native ? 'Mac notifications' : 'Browser notifications'} description={(check.blocked || check.test !== 'idle') && check.hint}>
      {check.showSettings && <Button size="small" onClick={check.settings}>Open Settings</Button>}
      {!check.blocked && <Button size="small" busy={check.test === 'busy'} onClick={check.send}>{check.label}</Button>}
    </FormRow>
  );
}

function PreviewsRow() {
  const previews = usePref(ALERT_PREVIEWS) === 'on';
  return (
    <FormRow label="Message previews" info="Shows the message text in the notification, also on your lock screen.">
      <Switch label="Message previews" checked={previews} onChange={on => writePref(ALERT_PREVIEWS, on ? 'on' : undefined)} />
    </FormRow>
  );
}

export function DeviceAlerts({ on, who }: { on: boolean; who: string }) {
  const phone = usePhone();
  return (
    <FormGroup title="This device" note={on ? undefined : `Notifications are off on ${there('this computer')}.`}>
      <PreviewsRow />
      <NotifyPermissionRow who={who} phone={phone} />
    </FormGroup>
  );
}

export function ChannelGroup({ view, change }: { view: SettingsView; change: Change }) {
  const slackOff = useConnectorOn('slack') === false && view.channel === 'slack' && 'Slack is not connected.';
  const awayUntil = view.away.until ? new Date(view.away.until).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <FormGroup>
      <FormRow short label="Questions go to" description={slackOff}>
        <Segmented label="Questions go to" options={CHANNELS} value={view.channel} onChange={(channel: Channel) => void change({ channel }, v => ({ ...v, channel }))} />
      </FormRow>
      <FormRow label="Notifications">
        <Switch label="Notifications" checked={view.notifications} onChange={notifications => void change({ notifications }, v => ({ ...v, notifications }))} />
      </FormRow>
      {!throughDoor && view.notifications && <PreviewsRow />}
      {!throughDoor && <NotifyPermissionRow who={shownName(view.kageName)} />}
      <MailWatch settings={{ view, change }} />
      {view.away.on && <FormRow label="Away" description={awayUntil && `Until ${awayUntil}`} />}
    </FormGroup>
  );
}
