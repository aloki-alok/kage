import type { MarkKind } from '../design/Mark.tsx';
import { sinceLabel } from '../hub-client/age-label.ts';
import type { Runner } from '../hub-client/health.ts';
import type { SettingsView } from '../hub-client/settings.ts';

export function runnerState(runner: Runner, now: number): { mark: MarkKind; state: string; line: string } {
  switch (runner.state) {
    case 'unknown': return { mark: 'pause', state: 'Not known', line: 'This Kage does not report runs yet.' };
    case 'unchecked': return { mark: 'idle', state: 'Not checked yet', line: '' };
    case 'ready': return { mark: 'done', state: 'Working', line: `Last answered ${sinceLabel(runner.at, now)}.` };
    case 'failing': return { mark: 'failed', state: 'Not working', line: `${runner.fix} Failing since ${sinceLabel(runner.since, now)}.` };
  }
}

export const claudeTrouble = (runner: Runner, view: SettingsView) => runner.state === 'failing' || view.signedIn === false;
