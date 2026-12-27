import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow } from '../design/Form.tsx';
import { Spinner } from '../design/Mark.tsx';
import { TextField } from '../design/TextField.tsx';
import { connectConnector, type ConnectorView } from '../hub-client/connectors.ts';
import styles from './Connectors.module.css';

const TOKEN_PAGE = 'https://api.slack.com/apps';
const LOOK_MS = 2000;
const open = (url: string) => window.open(url, '_blank', 'noopener');

type Phase = { at: 'paste' } | { at: 'making' } | { at: 'allow'; url: string };

function useSlackSignIn(onLook: () => void) {
  const [phase, setPhase] = useState<Phase>({ at: 'paste' }), [why, setWhy] = useState<string>();
  useEffect(() => {
    if (phase.at !== 'allow') return;
    const looks = setInterval(onLook, LOOK_MS);
    return () => clearInterval(looks);
  }, [phase.at, onLook]);
  async function start(token?: string) {
    setPhase({ at: 'making' });
    setWhy(undefined);
    const got = await connectConnector('slack', token);
    if (!got.ok) { setPhase({ at: 'paste' }); setWhy(got.why); return; }
    setPhase({ at: 'allow', url: got.url });
    open(got.url);
  }
  return { phase, why, start, back: () => setPhase({ at: 'paste' }) };
}

function TokenSteps({ busy, why, onToken }: { busy: boolean; why: string | undefined; onToken: (token: string) => void }) {
  const [token, setToken] = useState('');
  const send = () => { if (token.trim() && !busy) onToken(token.trim()); };
  return (
    <FormGroup note="Kage uses this token once, to make a Slack app that is only yours. It does not keep the token.">
      <FormRow label="1. Make a token in Slack" description="Under Your App Configuration Tokens, press Generate Token and pick your workspace"><Button size="small" onClick={() => open(TOKEN_PAGE)}>Open Slack</Button></FormRow>
      <FormRow label="2. Paste the Access Token" flush below={why && <p className={styles.slackWhy} role="alert">{why}</p>}>
        <TextField type="password" autoComplete="off" spellCheck={false} label="Slack Access Token" placeholder="xoxe.xoxp-" value={token} disabled={busy} bad={Boolean(why)} onChange={e => setToken(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') send(); }} />
        <Button size="small" tone="primary" busy={busy} disabled={!token.trim()} onClick={send}>Continue</Button>
      </FormRow>
    </FormGroup>
  );
}

function AllowStep({ url, onBack }: { url: string; onBack: () => void }) {
  return (
    <FormGroup note="Slack may ask a workspace admin to approve the app first.">
      <FormRow lead={<Spinner cell={3} />} label="3. Press Allow in Slack" description="This page moves on by itself">
        <Button size="small" onClick={() => open(url)}>Open Slack again</Button>
        <Button size="small" tone="quiet" onClick={onBack}>Back</Button>
      </FormRow>
    </FormGroup>
  );
}

export function SlackSetup({ c, onLook, children }: { c: ConnectorView; onLook: () => void; children: ReactNode }) {
  const { phase, why, start, back } = useSlackSignIn(onLook), made = c.can === 'connect', busy = phase.at === 'making';
  const steps = <TokenSteps busy={busy} why={made ? undefined : why} onToken={token => void start(token)} />;
  if (phase.at === 'allow') return <AllowStep url={phase.url} onBack={back} />;
  return (
    <>
      {made && <FormGroup><FormRow label="Your Slack app is ready" description="Press Allow in Slack to finish" flush below={why && <p className={styles.slackWhy} role="alert">{why}</p>}><Button size="small" tone="primary" busy={busy} onClick={() => void start()}>Continue in Slack</Button></FormRow></FormGroup>}
      {!made && steps}
      <FormGroup><FoldRow label="More ways to connect">{made && steps}{children}</FoldRow></FormGroup>
    </>
  );
}

export const SlackReady = ({ c, name, onClose }: { c: ConnectorView; name: string; onClose: () => void }) => (
  <FormGroup>
    <FormRow label="Slack is connected" description={c.state === 'waiting' ? `${name} restarts by itself to start listening. That can take a minute.` : `Tag ${name} in a thread, or send it a message.`}>
      <Button size="small" tone="primary" onClick={onClose}>Done</Button>
    </FormRow>
  </FormGroup>
);
