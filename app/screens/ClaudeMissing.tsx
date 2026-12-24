import { Button } from '../design/Button.tsx';
import type { ClaudeState } from '../hub-client/claude.ts';
import type { Claude } from './useClaude.ts';
import styles from './App.module.css';

export const CLAUDE_MISSING: Partial<Record<ClaudeState, (name: string) => string>> = {
  out: name => `${name} cannot answer until you sign in to Claude.`,
  waiting: () => 'Finish signing in to Claude in your browser.',
  failed: name => `The sign-in did not finish, so ${name} cannot answer yet.`,
  offline: name => `You are offline. ${name} needs the internet to sign in to Claude.`,
};

export function ClaudeMissing({ claude, name }: { claude: Claude; name: string }) {
  const line = CLAUDE_MISSING[claude.state];
  if (!line) return null;
  return (
    <div className={styles.statusbar} role="alert">
      {line(name)}
      <span className={styles.statusActs}>
        {claude.state === 'waiting' && <Button tone="quiet" size="small" onClick={claude.cancel}>Cancel</Button>}
        <Button tone="primary" size="small" onClick={claude.signIn}>{claude.state === 'waiting' ? 'Open the page again' : claude.state === 'out' ? 'Sign in to Claude' : 'Try again'}</Button>
      </span>
    </div>
  );
}
