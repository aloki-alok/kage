import { FormRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import { useConnectorOn } from './useConnectorOn.ts';
import type { SettingsState } from './useSettings.ts';

export function MailWatch({ settings: { view, change } }: { settings: Pick<SettingsState, 'view' | 'change'> }) {
  const google = useConnectorOn('google');
  if (!google && !view.gmailWatch) return null;
  return (
    <FormRow label="Mail that needs me" info="Reads your inbox and tells you about mail that waits on you." description={google === false && 'Check Google in Connectors'}>
      <Switch label="Mail that needs me" checked={view.gmailWatch} onChange={gmailWatch => void change({ gmailWatch }, v => ({ ...v, gmailWatch }))} />
    </FormRow>
  );
}
