import { FormRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import type { SettingsState } from './useSettings.ts';

export function MailWatch({ settings: { view, change, saving } }: { settings: Pick<SettingsState, 'view' | 'change' | 'saving'> }) {
  return (
    <FormRow label="Tell me about mail that needs me" description="Kage watches your inbox and messages you when a mail needs an answer.">
      <Switch label="Tell me about mail that needs me" checked={view.gmailWatch} disabled={saving} onChange={gmailWatch => void change({ gmailWatch }, v => ({ ...v, gmailWatch }))} />
    </FormRow>
  );
}
