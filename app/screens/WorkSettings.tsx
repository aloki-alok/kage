import { there } from '../hub-client/computer.ts';
import { FormGroup } from '../design/Form.tsx';
import type { OptionRow } from '../hub-client/options.ts';
import { OptionGroup, RunRow } from './Options.tsx';

type Props = { options: readonly OptionRow[]; onSaved: () => void };

const WORK: readonly { group: string; title: string; note?: string }[] = [
  { group: 'work', title: 'Chats at work', note: 'A change here applies once Kage is quiet, so it never cuts off work.' },
  { group: 'jobs', title: 'Schedules' },
  { group: 'kagelets', title: 'Kagelets' },
  { group: 'limits', title: 'Spending limits', note: 'At a limit, that work waits until midnight and Kage tells you.' },
];

const pick = (options: readonly OptionRow[], group: string) => options.filter(o => o.group === group);

export function WorkGroups({ options, onSaved }: Props) {
  return <>{WORK.map(({ group, title, note }) => <OptionGroup key={group} title={title} note={note} options={pick(options, group)} onSaved={onSaved} />)}</>;
}

export function RunningGroup({ onSaved }: { onSaved: () => void }) {
  return (
    <FormGroup title="Running">
      <RunRow run="check" label="Check everything" description="Looks at each part and says what to fix." action="Check" />
      <RunRow run="update" label="Update" description="Gets the newest version. Kage switches to it when it is quiet." action="Update" onDone={onSaved} />
      <RunRow run="restart" label="Restart" description="Waits for work in progress, then starts again." action="Restart" onDone={onSaved} />
    </FormGroup>
  );
}

export const ClaudeToken = ({ options, onSaved }: Props) => <OptionGroup title="Kage's own Claude login" note={`Only for a separate Claude account for Kage. Leave it empty to use the sign-in on ${there('this computer')}.`} options={pick(options, 'claude')} onSaved={onSaved} />;
export const AwayGroup = ({ options, onSaved }: Props) => <OptionGroup title="When you are away" options={pick(options, 'away')} onSaved={onSaved} />;
export const PrivacyGroup = ({ options, onSaved }: Props) => <OptionGroup title="Privacy and updates" options={pick(options, 'privacy')} onSaved={onSaved} />;
