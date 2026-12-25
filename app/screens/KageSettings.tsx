import { Button } from '../design/Button.tsx';
import { NAME_MAX, cleanName } from '../design/firstrun.ts';
import { FoldRow, FormGroup, FormPart, FormRow, InfoRow } from '../design/Form.tsx';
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

const MORE = [['Updates', 'updates'], ['Chats', 'work'], ['Schedules', 'jobs'], ['Kagelets', 'kagelets'], ['Hidden words', 'privacy'], ['Claude', 'claude']] as const;

const pick = (options: readonly OptionRow[], group: string, rare: boolean) => options.filter(o => o.group === group && isRare(o) === rare);

function SpendingGroup({ options, onSaved }: Props) {
  const spend = useSpend(), limits = pick(options, 'limits', false);
  return (spend || limits.length > 0) && (
    <FormGroup title="Spending limits">
      {spend && <InfoRow label="Spent today" value={usd(spend.today)} />}
      <OptionRows options={limits} onSaved={onSaved} />
    </FormGroup>
  );
}

const PrivacyGroup = ({ options, onSaved }: Props) => <FormGroup title="Privacy"><OptionRows options={pick(options, 'privacy', false)} onSaved={onSaved} /></FormGroup>;

function UpkeepRows({ options, onSaved }: Props) {
  return (
    <>
      <RunRow run="update" label="Kage version" action="Update" onDone={onSaved} />
      <OptionRows options={pick(options, 'updates', true)} onSaved={onSaved} />
      <RunRow run="restart" label="Restart Kage" info="Waits for running work to finish first." action="Restart" onDone={onSaved} />
    </>
  );
}

function MoreOptions({ options, onSaved, runner }: Props & { runner: Runner }) {
  return (
    <FormGroup>
      <FoldRow label="More options">
        {MORE.filter(([, group]) => group === 'updates' || group === 'claude' || pick(options, group, true).length > 0).map(([title, group]) => (
          <FormPart key={group} title={title}>
            {group === 'updates' ? <UpkeepRows options={options} onSaved={onSaved} /> : <OptionRows options={pick(options, group, true)} onSaved={onSaved} />}
            {group === 'claude' && <ClaudeDetails runner={runner} />}
          </FormPart>
        ))}
      </FoldRow>
    </FormGroup>
  );
}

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
  const signedOut = view.signedIn === false, now = runnerState(runner, Date.now());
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
      <SpendingGroup {...more} />
      {!throughDoor && <PermissionsGroup><OptionRows options={pick(options, 'work', false)} onSaved={onSaved} /></PermissionsGroup>}
      <PrivacyGroup {...more} />
      <FormGroup><RunRow run="check" label="Check everything" action="Check" /></FormGroup>
      <MoreOptions {...more} runner={runner} />
    </>
  );
}
