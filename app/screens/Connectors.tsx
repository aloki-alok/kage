import { Fragment, useCallback, useEffect, useState } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { GlyphTile, LogoTile } from '../design/Avatar.tsx';
import { glyphForConnector, logoFor } from '../design/logos.ts';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormPage, FormRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import { CommandChip } from '../design/CommandChip.tsx';
import { copyText } from '../host/prefs.ts';
import type { SettingsState } from './useSettings.ts';
import { Skeleton, Banner } from '../design/Feedback.tsx';
import { Spinner } from '../design/Mark.tsx';
import { connectConnector, connectorNote, connectorSections, disconnectConnector, fetchConnectors, rowEnd, saveConnectorKey, type ConnectorState, type ConnectorView } from '../hub-client/connectors.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import styles from './Connectors.module.css';

const EVERY_MS = 10_000;
const WAITING_EVERY_MS = 2_000;
const GIVE_UP_MS = 120_000;
const GLYPH: Record<ConnectorState, 'failed' | 'pause' | 'plug'> = { trouble: 'failed', off: 'pause', unset: 'pause', on: 'plug' };

function useConnectors(waiting: boolean) {
  const [list, setList] = useState<ConnectorView[] | 'failed'>();
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => void fetchConnectors().then(got => { if (!stopped) setList(got ?? 'failed'); }).finally(() => {
      if (!stopped) timer = setTimeout(pull, waiting ? WAITING_EVERY_MS : EVERY_MS);
    });
    pull();
    return () => { stopped = true; clearTimeout(timer); };
  }, [waiting, nonce]);
  return { list, refresh: useCallback(() => setNonce(n => n + 1), []) };
}

function useConnecting(list: ConnectorView[] | 'failed' | undefined) {
  const [started, setStarted] = useState<Record<string, number>>({});
  const [timedOut, setTimedOut] = useState<string[]>([]);
  const [why, setWhy] = useState<string>();
  useEffect(() => {
    if (!Array.isArray(list)) return;
    setStarted(s => {
      const keep = Object.entries(s).filter(([name]) => list.find(c => c.name === name)?.state !== 'on');
      return keep.length === Object.keys(s).length ? s : Object.fromEntries(keep);
    });
  }, [list]);
  useEffect(() => {
    const names = Object.keys(started);
    if (!names.length) return;
    const timer = setTimeout(() => {
      const expired = Object.entries(started).filter(([, at]) => Date.now() - at >= GIVE_UP_MS).map(([n]) => n);
      if (!expired.length) return;
      setStarted(s => Object.fromEntries(Object.entries(s).filter(([n]) => !expired.includes(n))));
      setTimedOut(t => [...new Set([...t, ...expired])]);
    }, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [started]);
  const cancel = useCallback((name: string) => {
    setStarted(s => Object.fromEntries(Object.entries(s).filter(([n]) => n !== name)));
    setTimedOut(t => t.filter(n => n !== name));
  }, []);
  const connect = useCallback(async (name: string) => {
    setWhy(undefined);
    setTimedOut(t => t.filter(n => n !== name));
    setStarted(s => ({ ...s, [name]: Date.now() }));
    const got = await connectConnector(name);
    if (got.ok) { window.open(got.url, '_blank', 'noopener'); return; }
    setStarted(s => Object.fromEntries(Object.entries(s).filter(([n]) => n !== name)));
    setWhy(got.why);
  }, []);
  const disconnect = useCallback(async (name: string) => {
    setWhy(undefined);
    const got = await disconnectConnector(name);
    if (!got.ok) setWhy(got.why);
  }, []);
  return { waiting: Object.keys(started), timedOut, why, connect, cancel, disconnect };
}

type RowProps = { c: ConnectorView; now: number; waiting: boolean; timedOut: boolean; onConnect: (name: string) => void; onDisconnect: (name: string) => void; onCancel: (name: string) => void; onLink: () => void };

function Row({ c, now, waiting, timedOut, onConnect, onDisconnect, onCancel, onLink }: RowProps) {
  const heard = c.heard ? `heard ${ageLabel(c.heard, now)}${/^\d+[mh]$/.test(ageLabel(c.heard, now)) ? ' ago' : ''}` : undefined;
  const problem = c.problem ? `${c.problem}${c.failed > 0 ? ` (${c.failed} failed in the last hour)` : ''}` : undefined;
  const logo = logoFor(c.name);
  const tile = logo ? <LogoTile src={logo} size={28} /> : <GlyphTile name={glyphForConnector(c.name) ?? GLYPH[c.state]} size={28} />;
  const end = rowEnd(c);
  const button = 'button' in end ? end.button : undefined;
  const command = !button && c.step ? /(kage (?:connector|tunnel|doctor|setup)[^\n]*)$/.exec(c.step)?.[1] : undefined;
  return (
    <FormRow lead={tile} label={c.title} description={problem ?? c.step ?? connectorNote(c.name, c.state)} tone={c.state === 'trouble' ? 'trouble' : undefined}>
      {command && <CommandChip command={command} copy={copyText} />}
      {button && !waiting && !timedOut && <Button onClick={() => (button.action === 'link' ? onLink() : button.action === 'disconnect' ? onDisconnect(c.name) : onConnect(c.name))}>{button.label}</Button>}
      {button && waiting && <span className={styles.state}><Spinner cell={2} />Waiting</span>}
      {button && waiting && <Button tone="quiet" size="small" onClick={() => onCancel(c.name)}>Cancel</Button>}
      {timedOut && <span className={styles.state}>Timed out</span>}
      {timedOut && <Button size="small" onClick={() => onConnect(c.name)}>Try again</Button>}
      {timedOut && <Button tone="quiet" size="small" onClick={() => onCancel(c.name)}>Dismiss</Button>}
      {'word' in end && <span className={styles.state}>{end.word}{heard ? ` · ${heard}` : ''}</span>}
    </FormRow>
  );
}

function KeyFields({ c, onSaved }: { c: ConnectorView; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [note, setNote] = useState<{ key: string; text: string; bad?: boolean }>();
  async function save(field: { key: string; label: string }) {
    const value = values[field.key] ?? '';
    if (!value.trim() || busy) return;
    setBusy(field.key);
    setNote(undefined);
    const got = await saveConnectorKey(c.name, field.key, value);
    setBusy(undefined);
    if (got.ok) {
      setValues(v => ({ ...v, [field.key]: '' }));
      setNote({ key: field.key, text: got.text });
      onSaved();
    } else setNote({ key: field.key, text: got.why, bad: true });
  }
  return (
    <>
      {c.keys!.map(field => (
        <FormRow key={field.key} label={field.label} description="Paste it here. Kage saves it on this Mac only.">
          <input className={styles.keyInput} type="password" autoComplete="off" spellCheck={false} value={values[field.key] ?? ''} placeholder="Paste the key" aria-label={field.label} disabled={busy !== undefined} onChange={event => setValues(v => ({ ...v, [field.key]: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter') void save(field); }} />
          <Button size="small" busy={busy === field.key} disabled={busy !== undefined || !(values[field.key] ?? '').trim()} onClick={() => void save(field)}>Save</Button>
          {note?.key === field.key && <span className={note.bad ? styles.keyError : styles.keySaved}>{note.text}</span>}
        </FormRow>
      ))}
    </>
  );
}

function MailWatch({ settings }: { settings: SettingsState }) {
  const { view, change } = settings;
  return (
    <FormRow label="Tell me about mail that needs me" description="kage watches your inbox and messages you when a mail needs an answer.">
      <Switch label="Tell me about mail that needs me" checked={view.gmailWatch} disabled={settings.saving} onChange={gmailWatch => void change({ gmailWatch }, v => ({ ...v, gmailWatch }))} />
    </FormRow>
  );
}

export function Connectors({ side, settings }: { side: SideParts; settings: SettingsState }) {
  const [anyWaiting, setAnyWaiting] = useState(false);
  const { list, refresh } = useConnectors(anyWaiting);
  const { waiting, timedOut, why, connect, cancel, disconnect } = useConnecting(list);
  const [linking, setLinking] = useState(false);
  const closeLink = useCallback(() => setLinking(false), []);
  useEffect(() => setAnyWaiting(waiting.length > 0), [waiting.length]);
  const now = Date.now();
  const look = Array.isArray(list) ? list.filter(c => c.state === 'trouble').length : 0;
  const sub = !Array.isArray(list) ? undefined : look ? `${look} need${look === 1 ? 's' : ''} a look` : `${list.filter(c => c.state === 'on').length} of ${list.length} on`;
  return (
    <Shell side={side} title="Connectors" sub={sub}>
      <FormPage>
        {why && <Banner>{why}</Banner>}
        {list === undefined && <Skeleton lines={[70, 60, 75, 55]} />}
        {list === 'failed' && <div className={styles.banner}><Banner>Could not load connectors. kage tries again in a few seconds.</Banner></div>}
        {Array.isArray(list) && connectorSections(list).map(s => (
          <FormGroup key={s.title} title={s.title}>
            {s.rows.map(c => (
              <Fragment key={c.name}>
                <Row c={c} now={now} waiting={waiting.includes(c.name)} timedOut={timedOut.includes(c.name)} onConnect={name => void connect(name)} onDisconnect={name => void disconnect(name)} onCancel={cancel} onLink={() => setLinking(true)} />
                {c.keys && <KeyFields c={c} onSaved={refresh} />}
                {c.name === 'google' && c.state === 'on' && <MailWatch settings={settings} />}
              </Fragment>
            ))}
          </FormGroup>
        ))}
      </FormPage>
      {linking && <WhatsappLink onClose={closeLink} onDone={closeLink} />}
    </Shell>
  );
}
