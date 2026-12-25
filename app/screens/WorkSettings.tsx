import type { ReactNode } from 'react';
import { FoldRow, FormGroup } from '../design/Form.tsx';
import { isRare, type OptionRow } from '../hub-client/options.ts';
import { OptionRows, RunRow } from './Options.tsx';

type Props = { options: readonly OptionRow[]; onSaved: () => void };

const WORK = ['limits', 'work', 'jobs', 'kagelets'];

const pick = (options: readonly OptionRow[], ...groups: string[]) => groups.flatMap(group => options.filter(o => o.group === group));

export function WorkGroups({ options, onSaved }: Props) {
  const shown = pick(options, ...WORK).filter(o => !isRare(o));
  return shown.length > 0 && <FormGroup title="Limits"><OptionRows options={shown} onSaved={onSaved} /></FormGroup>;
}

export function MoreOptions({ options, groups, onSaved, children }: Props & { groups: readonly string[]; children?: ReactNode }) {
  return (
    <FormGroup>
      <FoldRow label="More options">
        <OptionRows options={pick(options, ...groups).filter(isRare)} onSaved={onSaved} />
        {children}
      </FoldRow>
    </FormGroup>
  );
}

export const WorkMore = (props: Props) => <MoreOptions {...props} groups={WORK} />;

export const CheckRow = () => <FormGroup><RunRow run="check" label="Check everything" action="Check" /></FormGroup>;

export function UpkeepRows({ onSaved }: { onSaved: () => void }) {
  return (
    <>
      <RunRow run="update" label="Update" action="Update" onDone={onSaved} />
      <RunRow run="restart" label="Restart" description="Waits for work to finish" action="Restart" onDone={onSaved} />
    </>
  );
}

const front = (options: readonly OptionRow[], group: string) => pick(options, group).filter(o => !isRare(o));

export const AwayGroup = ({ options, onSaved }: Props) => <FormGroup><OptionRows options={front(options, 'away')} onSaved={onSaved} /></FormGroup>;
export const PrivacyGroup = ({ options, onSaved }: Props) => <FormGroup title="Privacy"><OptionRows options={front(options, 'privacy')} onSaved={onSaved} /></FormGroup>;
