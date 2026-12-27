import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { FoldRow, FormGroup, FormRow } from '../design/Form.tsx';
import { Spinner } from '../design/Mark.tsx';
import { TextField } from '../design/TextField.tsx';
import { connectConnector, type ConnectorView } from '../hub-client/connectors.ts';
import styles from './Connectors.module.css';

const TOKEN_PAGE = 'https://api.slack.com/apps';
const LOOK_MS = 2000;
const open = (url: string) => window.open(url, '_blank', 'noopener');

type Phase = { at: 'paste' | 'making' | 'allow' };

function useSlackSignIn(onLook: () => void) {
  const [phase, setPhase] = useState<Phase>({ at: 'paste' }), [why, setWhy] = useState<string>(), [starting, setStarting] = useState(false), latest = useRef(0);
  useEffect(() => {
    if (phase.at !== 'allow') return;
    const looks = setInterval(onLook, LOOK_MS);
    return () => clearInterval(looks);
  }, [phase.at, onLook]);
  async function start(token?: string) {
    const mine = ++latest.current;
    setStarting(true);
    if (phase.at !== 'allow') setPhase({ at: 'making' });
    setWhy(undefined);
    const got = await connectConnector('slack', token);
    if (mine !== latest.current) return;
    setStarting(false);
    if (!got.ok) { setPhase({ at: 'paste' }); setWhy(got.why); return; }
    setPhase({ at: 'allow' });
    open(got.url);
  }
  const back = () => { latest.current++; setStarting(false); setPhase({ at: 'paste' }); };
  return { phase, why, starting, start, back };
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

function AllowStep({ busy, onAgain, onBack }: { busy: boolean; onAgain: () => void; onBack: () => void }) {
  return (
    <FormGroup note="Slack may ask a workspace admin to approve the app first.">
      <FormRow lead={<Spinner cell={3} />} label="3. Press Allow in Slack" description="This page moves on by itself. If Slack did not open, or you said no there, press Open Slack.">
        <Button size="small" busy={busy} onClick={onAgain}>Open Slack</Button>
        <Button size="small" tone="quiet" onClick={onBack}>Back</Button>
      </FormRow>
    </FormGroup>
  );
}

export function SlackSetup({ c, onLook, children }: { c: ConnectorView; onLook: () => void; children: ReactNode }) {
  const { phase, why, starting, start, back } = useSlackSignIn(onLook), made = c.can === 'connect', busy = phase.at === 'making';
  const steps = <TokenSteps busy={busy} why={made ? undefined : why} onToken={token => void start(token)} />;
  if (phase.at === 'allow') return <AllowStep busy={starting} onAgain={() => void start()} onBack={back} />;
  return (
    <>
      {made && <FormGroup><FormRow label="Your Slack app is ready" description="Next, press Allow in Slack" flush below={why && <p className={styles.slackWhy} role="alert">{why}</p>}><Button size="small" tone="primary" busy={busy} onClick={() => void start()}>Continue in Slack</Button></FormRow></FormGroup>}
      {!made && steps}
      <FormGroup><FoldRow label="More ways to connect">{made && c.create && steps}{children}</FoldRow></FormGroup>
    </>
  );
}

export const SlackReady = ({ c, name, onClose }: { c: ConnectorView; name: string; onClose: () => void }) => (
  <FormGroup>
    <FormRow label="Slack is connected" description={c.state === 'waiting' ? `${name} hears Slack after it restarts by itself. It does that once no work is running.` : `Tag ${name} in a thread, or send it a message.`}>
      <Button size="small" tone="primary" onClick={onClose}>Done</Button>
    </FormRow>
  </FormGroup>
);
