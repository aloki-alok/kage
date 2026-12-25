import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import { usePhone } from '../design/phone.ts';
import { Segmented } from '../design/Segmented.tsx';
import { Switch } from '../design/Switch.tsx';
import { ALERT_PREVIEWS, writePref } from '../host/prefs.ts';
import { usePref } from '../host/use-prefs.ts';
import { there } from '../hub-client/computer.ts';
import { throughDoor } from '../hub-client/door.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { channelName, type Channel, type SettingsView } from '../hub-client/settings.ts';
import { MailWatch } from './MailWatch.tsx';
import { OptionRows } from './Options.tsx';
import { useConnectorOn } from './useConnectorOn.ts';
import { useNotificationSetup } from './useNotificationSetup.ts';
import type { SettingsState } from './useSettings.ts';

type Change = SettingsState['change'];
type Page = { view: SettingsView; change: Change; onSaved: () => void };

const channelsFor = (now: Channel) => (['app', 'slack', ...(now === 'whatsapp' ? [now] : [])] as const).map(value => ({ value, label: channelName(value) }));

function PhonePermissionRow({ who, phone }: { who: string; phone: boolean }) {
  const check = useNotificationSetup(false, who, phone);
  return (
    <FormRow label="Notifications" tone={check.blocked ? 'trouble' : undefined} description={(check.blocked || check.test !== 'idle') && check.hint}>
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

function NotificationsRow({ view, change }: { view: SettingsView; change: Change }) {
  const { blocked, test, hint, showSettings, settings, send, label } = useNotificationSetup(false, shownName(view.kageName)), on = view.notifications;
  return (
    <FormRow short label="Notifications" tone={on && blocked ? 'trouble' : undefined} description={on && (blocked || test !== 'idle') && hint}>
      {on && showSettings && <Button size="small" onClick={settings}>Open Settings</Button>}
      {on && !blocked && <Button size="small" busy={test === 'busy'} onClick={send}>{label}</Button>}
      <Switch label="Notifications" checked={on} onChange={notifications => void change({ notifications }, v => ({ ...v, notifications }))} />
    </FormRow>
  );
}

export function DeviceAlerts({ on, who }: { on: boolean; who: string }) {
  const phone = usePhone();
  return (
    <FormGroup title="This device" note={on ? undefined : `Notifications are off on ${there('this computer')}.`}>
      <PreviewsRow />
      <PhonePermissionRow who={who} phone={phone} />
    </FormGroup>
  );
}

function ChannelGroup({ view, change }: Page) {
  const slackOff = useConnectorOn('slack') === false && view.channel === 'slack' && 'Slack is not connected.';
  return (
    <FormGroup>
      <FormRow short label="Questions go to" description={slackOff}>
        <Segmented label="Questions go to" options={channelsFor(view.channel)} value={view.channel} onChange={(channel: Channel) => void change({ channel }, v => ({ ...v, channel }))} />
      </FormRow>
      <NotificationsRow view={view} change={change} />
      {!throughDoor && view.notifications && <PreviewsRow />}
      <MailWatch settings={{ view, change }} />
    </FormGroup>
  );
}

function AwayGroup({ view, onSaved }: Pick<Page, 'view' | 'onSaved'>) {
  const until = view.away.until ? new Date(view.away.until).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <FormGroup title="When you are away">
      {view.away.on && <InfoRow label="You are away" value={until && `Until ${until}`} />}
      <OptionRows options={view.options.filter(o => o.group === 'away')} onSaved={onSaved} />
    </FormGroup>
  );
}

export const AlertsPage = (page: Page) => <><ChannelGroup {...page} /><AwayGroup {...page} /></>;
