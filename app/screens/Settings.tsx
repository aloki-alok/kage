import { Shell, type SideParts } from '../design/Shell.tsx';
import { Mark, type MarkKind } from '../design/Mark.tsx';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow, InfoRow } from '../design/Form.tsx';
import type { Runner } from '../hub-client/health.ts';
import { ageLabel } from '../hub-client/sidebar.ts';

const VIA: Record<'sdk' | 'panes', string> = { sdk: 'Kage runs Claude Code inside its hub.', panes: 'Kage runs Claude Code in terminal panes.' };

function since(at: number, now: number) {
  const age = ageLabel(at, now);
  return /^\d+[mh]$/.test(age) ? `${age} ago` : age === 'now' ? 'just now' : `on ${age}`;
}

function runnerLines(runner: Runner, now: number): { mark: MarkKind; state: string; lines: string[] } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', lines: ['This Kage does not report runs yet. Update it with kage update.'] };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', lines: [VIA[runner.via], 'Kage checks it on the first message it runs.'] };
    case 'ready': return { mark: 'done', state: 'Working', lines: [VIA[runner.via], `Last answered ${since(runner.at, now)}.`] };
    case 'failing': return { mark: 'failed', state: 'Not working', lines: [runner.fix, `Failing since ${since(runner.since, now)}.${runner.detail ? ` Cause: ${runner.detail}.` : ''}`] };
  }
}

type SettingsProps = { side: SideParts; runner: Runner; checking: boolean; onCheck: () => void; onWelcome: () => void };

export function Settings({ side, runner, checking, onCheck, onWelcome }: SettingsProps) {
  const { mark, state, lines } = runnerLines(runner, Date.now());
  return (
    <Shell side={side} title="Settings">
      <FormGroup title="Runs with Claude Code">
        <FormRow lead={<Mark kind={mark} />} label="Claude Code" description={lines.join(' ')} tone={runner.state === 'failing' ? 'trouble' : undefined}>
          <Button size="small" busy={checking} onClick={onCheck}>Check again</Button>
        </FormRow>
        <InfoRow label="Status" value={state} />
      </FormGroup>
      <FormGroup title="Welcome">
        <FormRow label="Show the welcome again" description="Go through the first-run steps again. Nothing is saved.">
          <Button size="small" onClick={onWelcome}>Show</Button>
        </FormRow>
      </FormGroup>
    </Shell>
  );
}
