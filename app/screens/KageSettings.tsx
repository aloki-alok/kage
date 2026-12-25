import type { ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { NAME_MAX, cleanName } from '../design/firstrun.ts';
import { FoldRow, FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import { Mark } from '../design/Mark.tsx';
import { TextField } from '../design/TextField.tsx';
import { throughDoor } from '../hub-client/door.ts';
import type { Runner } from '../hub-client/health.ts';
import { isRare, type OptionRow } from '../hub-client/options.ts';
import type { SettingsView } from '../hub-client/settings.ts';
import { usd, useSpend } from './Details.tsx';
import { OptionRows, RunRow } from './Options.tsx';
import { PermissionsGroup } from './PermissionsGroup.tsx';
import { runnerState } from './runner-state.ts';
import { useDraft } from './use-draft.ts';
import type { SettingsState } from './useSettings.ts';

const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Agent SDK, with the Kage plugin', panes: 'Terminal panes' };

type Change = SettingsState['change'];

type Props = { options: readonly OptionRow[]; onSaved: () => void };

const WORK = ['limits', 'work', 'jobs', 'kagelets'];

const pick = (options: readonly OptionRow[], ...groups: string[]) => groups.flatMap(group => options.filter(o => o.group === group));

function WorkGroups({ options, onSaved }: Props) {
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

const CheckRow = () => <FormGroup><RunRow run="check" label="Check everything" action="Check" /></FormGroup>;

function UpkeepRows({ onSaved }: { onSaved: () => void }) {
  return (
    <>
      <RunRow run="update" label="Update" action="Update" onDone={onSaved} />
      <RunRow run="restart" label="Restart" info="Waits for running work to finish first." action="Restart" onDone={onSaved} />
    </>
  );
}

const front = (options: readonly OptionRow[], group: string) => pick(options, group).filter(o => !isRare(o));

export const AwayGroup = ({ options, onSaved }: Props) => <FormGroup><OptionRows options={front(options, 'away')} onSaved={onSaved} /></FormGroup>;
const PrivacyGroup = ({ options, onSaved }: Props) => <FormGroup title="Privacy"><OptionRows options={front(options, 'privacy')} onSaved={onSaved} /></FormGroup>;

function ShadowGroup({ view, change }: { view: SettingsView; change: Change }) {
  const [name, setName] = useDraft(view.kageName);
  const save = () => { if (!name) return setName(view.kageName); if (name !== view.kageName) void change({ kageName: name }, v => ({ ...v, kageName: name })); };
  return (
    <FormGroup>
      <FormRow label="Name">
        <TextField label="Your shadow's name" value={name} maxLength={NAME_MAX} onChange={e => setName(cleanName(e.target.value))} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </FormRow>
    </FormGroup>
  );
}

type CodeProps = { view: SettingsView; runner: Runner; checking: boolean; onCheck: () => void; onSaved: () => void };

function ClaudeGroup({ view, runner, checking, onCheck, onSaved }: CodeProps) {
  const spend = useSpend(), signedOut = view.signedIn === false, now = runnerState(runner, Date.now());
  const ownToken = view.options.some(o => o.key === 'claudeToken' && o.saved);
  const loggedOut = signedOut || (runner.state === 'failing' && runner.cause === 'signed-out');
  const said = ownToken ? "Replace Kage's Claude token in More options." : 'Sign in, then send your message again.';
  const { mark, state, line } = loggedOut ? { mark: 'failed' as const, state: 'Signed out', line: said } : now;
  const canSignIn = !ownToken && loggedOut;
  const trouble = signedOut || runner.state === 'failing';
  return (
    <FormGroup title="Claude Code">
      {runner.state === 'unknown' && !loggedOut ? <RunRow run="update" label={state} description={line} action="Update" onDone={() => { onSaved(); onCheck(); }} /> : (
        <FormRow lead={mark === 'idle' ? undefined : <Mark kind={mark} />} label={state} description={line} tone={trouble ? 'trouble' : undefined}>
          <Button size="small" busy={checking} onClick={onCheck}>Check again</Button>
        </FormRow>
      )}
      {canSignIn && <RunRow run="claude-sign-in" label="Claude sign-in" info="Opens your browser. Sign in there, then come back." action="Sign in to Claude" onDone={() => { onSaved(); onCheck(); }} />}
      {spend && <InfoRow label="Spent today" value={usd(spend.today)} />}
    </FormGroup>
  );
}

function ClaudeDetails({ runner }: { runner: Runner }) {
  const spend = useSpend();
  return (
    <>
      {runner.state !== 'unknown' && runner.state !== 'failing' && <InfoRow label="Runs through" value={VIA[runner.via]} />}
      {spend && <InfoRow label="Turns today" value={spend.turns} />}
      {spend?.average !== undefined && <InfoRow label="7-day average" value={`${usd(spend.average)} a day`} />}
    </>
  );
}

type PageProps = CodeProps & { options: readonly OptionRow[]; change: Change };

export function KagePage({ options, onSaved, view, change, runner, checking, onCheck }: PageProps) {
  const more = { options, onSaved };
  return (
    <>
      <ShadowGroup view={view} change={change} />
      <ClaudeGroup view={view} runner={runner} checking={checking} onCheck={onCheck} onSaved={onSaved} />
      <WorkGroups {...more} />
      {!throughDoor && <PermissionsGroup />}
      <PrivacyGroup {...more} />
      <CheckRow />
      <MoreOptions {...more} groups={['claude', 'privacy', ...WORK]}><ClaudeDetails runner={runner} /><UpkeepRows onSaved={onSaved} /></MoreOptions>
    </>
  );
}
