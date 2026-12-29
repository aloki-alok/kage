import { throughDoor } from '../hub-client/door.ts';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Shell, type SideParts } from '../design/Shell.tsx';
import { IconTile, LogoTile } from '../design/Avatar.tsx';
import { glyphForConnector, logoFor } from '../design/logos.ts';
import { Button } from '../design/Button.tsx';
import { FormPage } from '../design/Form.tsx';
import { Sheet } from '../design/Dialog.tsx';
import { ConnectorSheet, GuideRow } from './ConnectorSheet.tsx';
import type { SettingsState } from './useSettings.ts';
import { Skeleton, Banner } from '../design/Feedback.tsx';
import { Spinner } from '../design/Mark.tsx';
import { ChatEmpty } from '../design/Thread.tsx';
import { connectConnector, connectorNote, connectorSections, disconnectConnector, fetchConnectors, guidanceOf, rowEnd, stateWord, stillConnecting, type ConnectorState, type ConnectorView } from '../hub-client/connectors.ts';
import { ageLabel } from '../hub-client/age-label.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import styles from './Connectors.module.css';

const EVERY_MS = 10_000;
const WAITING_EVERY_MS = 2_000;
const GIVE_UP_MS = 120_000;
const GLYPH: Record<ConnectorState, 'failed' | 'pause' | 'plug'> = { trouble: 'failed', waiting: 'pause', off: 'pause', unset: 'pause', on: 'plug' };

function useConnectors(waiting: boolean) {
  const [list, setList] = useState<ConnectorView[] | 'failed'>();
  const [nonce, setNonce] = useState(0);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pull = () => void fetchConnectors().then(got => { if (!stopped) setList(was => got ?? (Array.isArray(was) ? was : 'failed')); }).finally(() => {
      if (!stopped) setRetrying(false);
      if (!stopped) timer = setTimeout(pull, waiting ? WAITING_EVERY_MS : EVERY_MS);
    });
    pull();
    return () => { stopped = true; clearTimeout(timer); };
  }, [waiting, nonce]);
  const refresh = useCallback(() => setNonce(n => n + 1), []);
  const retry = useCallback(() => { setRetrying(true); refresh(); }, [refresh]);
  return { list, refresh, retry, retrying };
}

function useConnecting(list: ConnectorView[] | 'failed' | undefined) {
  const [started, setStarted] = useState<Record<string, number>>({});
  const [timedOut, setTimedOut] = useState<string[]>([]);
  const [why, setWhy] = useState<Refused>();
  useEffect(() => {
    if (!Array.isArray(list)) return;
    setStarted(s => {
      const keep = Object.entries(s).filter(([name]) => stillConnecting(list, name));
      return keep.length === Object.keys(s).length ? s : Object.fromEntries(keep);
    });
    setTimedOut(t => (t.every(name => stillConnecting(list, name)) ? t : t.filter(name => stillConnecting(list, name))));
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
    setWhy({ name, text: got.why });
  }, []);
  const disconnect = useCallback(async (name: string) => {
    setWhy(undefined);
    const got = await disconnectConnector(name);
    if (!got.ok) setWhy({ name, text: got.why });
  }, []);
  return { waiting: Object.keys(started), timedOut, why, connect, cancel, disconnect };
}

type CardProps = { c: ConnectorView; now: number; waiting: boolean; timedOut: boolean; onConnect: (name: string) => void; onCancel: (name: string) => void; onLink: () => void; onSettings?: () => void };

function pillOf(c: ConnectorView): { text: string; tone?: 'ok' | 'bad' } {
  if (c.state === 'trouble') return { text: 'Having trouble', tone: 'bad' };
  if (c.state === 'on') return { text: stateWord(c.name, 'on', 'On'), tone: 'ok' };
  if (c.state === 'off') return { text: 'Off' };
  if (c.state === 'waiting') return { text: 'Not live yet' };
  return { text: stateWord(c.name, 'unset', 'Not set up') };
}

function useFacts({ c, now }: Pick<CardProps, 'c' | 'now'>) {
  const age = c.heard ? ageLabel(c.heard, now) : '';
  const heard = age ? `heard ${age}${/^\d+[mh]$/.test(age) ? ' ago' : ''}` : undefined;
  const logo = logoFor(c.name);
  const tile = logo ? <LogoTile src={logo} size={32} /> : <IconTile name={glyphForConnector(c.name) ?? GLYPH[c.state]} size={32} />;
  const guided = guidanceOf(c);
  const desc = (guided && c.problem && c.failed > 0 ? `${guided} (${c.failed} failed in the last hour)` : guided) ?? connectorNote(c.name, c.state);
  return { tile, pill: pillOf(c), about: [desc, heard].filter(Boolean).join(' · ') };
}

function buttonOf(c: ConnectorView) {
  const end = rowEnd(c);
  return !throughDoor && 'button' in end && end.button.action !== 'disconnect' ? end.button : undefined;
}

function Actions({ c, waiting, timedOut, onConnect, onCancel, onLink, onSettings }: Omit<CardProps, 'now'>) {
  const button = buttonOf(c);
  return <>
    {throughDoor && c.state !== 'on' && <span className={styles.state}>Finish this on your computer</span>}
    {button && !waiting && !timedOut && <Button size="small" onClick={() => (button.action === 'link' ? onLink() : onConnect(c.name))}>{c.state === 'trouble' && button.action === 'connect' ? 'Connect again' : button.label}</Button>}
    {button && waiting && <span className={styles.state}><Spinner cell={2} />Waiting</span>}
    {button && waiting && <Button tone="quiet" size="small" onClick={() => onConnect(c.name)}>Try again</Button>}
    {button && waiting && <Button tone="quiet" size="small" onClick={() => onCancel(c.name)}>Cancel</Button>}
    {timedOut && <span className={styles.state}>Timed out</span>}
    {timedOut && <Button size="small" onClick={() => onConnect(c.name)}>Try again</Button>}
    {timedOut && <Button tone="quiet" size="small" onClick={() => onCancel(c.name)}>Dismiss</Button>}
    {onSettings && !waiting && !throughDoor && <Button size="small" onClick={onSettings}>{c.state === 'unset' && !button ? 'Set up' : 'Settings'}</Button>}
  </>;
}

function Trouble({ onOpen, ...props }: CardProps & { onOpen: () => void }) {
  const { tile, about } = useFacts(props);
  return <article className={styles.trouble}><button type="button" className={styles.about} onClick={onOpen}>{tile}<span className={styles.words}><b>{props.c.title}</b><span>{about}</span></span></button><div className={styles.actions}><Actions {...props} /></div></article>;
}

const tileWord = ({ c, waiting, timedOut }: Pick<CardProps, 'c' | 'waiting' | 'timedOut'>, said: string) => (waiting ? 'Waiting' : timedOut ? 'Timed out' : c.state === 'on' || said === 'Not set up' ? undefined : said);

function ConnectorTile({ onOpen, ...props }: CardProps & { onOpen: () => void }) {
  const { tile, pill } = useFacts(props), word = tileWord(props, pill.text);
  return (
    <button type="button" className={styles.tile} data-on={props.c.state === 'on' || undefined} title={props.c.title} onClick={onOpen}>
      <span className={styles.logo}>{tile}</span><span className={styles.name}>{props.c.title}</span>{word && <small>{word}</small>}
    </button>
  );
}

function Opened({ why, onClose, settings, onSaved, onDisconnect, ...props }: CardProps & { why: string | undefined; settings: SettingsState; onClose: () => void; onSaved: () => void; onDisconnect: (name: string) => void }) {
  const { about } = useFacts(props);
  const body = <>{why && <Banner>{why}</Banner>}<div className={styles.actions}><Actions {...props} /></div></>;
  if (throughDoor || (props.c.name === 'whatsapp' && props.c.state === 'unset')) return <Sheet open onOpenChange={open => { if (!open) onClose(); }} title={props.c.title} description={about}>{body}{!throughDoor && <GuideRow name={props.c.name} />}</Sheet>;
  return <ConnectorSheet c={props.c} about={about} settings={settings} onClose={onClose} onChanged={onSaved} onDisconnect={onDisconnect}>{body}</ConnectorSheet>;
}

type Refused = { name: string; text: string };
type PageFrame = { side: SideParts; composer?: ReactNode };
type ViewProps = { frame?: PageFrame | undefined; settings: SettingsState; list: ConnectorView[] | 'failed' | undefined; waiting: string[]; timedOut: string[]; why: Refused | undefined; linking?: ReactNode; onConnect: (name: string) => void; onDisconnect: (name: string) => void; onCancel: (name: string) => void; onLink: () => void; onSaved: () => void; onRetry?: () => void; retrying?: boolean };

export function ConnectorsView({ frame, settings, list, waiting, timedOut, why, linking, onConnect, onDisconnect, onCancel, onLink, onSaved, onRetry = onSaved, retrying }: ViewProps) {
  const now = Date.now(), [open, setOpen] = useState<string>();
  const shown = Array.isArray(list) ? list.find(c => c.name === open) : undefined;
  const all = Array.isArray(list) ? connectorSections(list).flatMap(s => s.rows) : [];
  const card = (c: ConnectorView) => ({ c, now, waiting: waiting.includes(c.name), timedOut: timedOut.includes(c.name), onConnect, onCancel, onLink });
  const trouble = all.filter(c => c.state === 'trouble');
  const shelves = [{ title: 'Connected', rows: all.filter(c => c.state === 'on') }, { title: 'Add', rows: all.filter(c => c.state !== 'on' && c.state !== 'trouble') }].filter(s => s.rows.length);
  const body = (
    <>
      {why && why.name !== shown?.name && <Banner>{why.text}</Banner>}
      {list === undefined && <Skeleton lines={[70, 60, 75, 55]} />}
      {list === 'failed' && <div className={styles.banner}><Banner onRetry={onRetry} retrying={retrying}>Could not load connectors. Kage tries again in a few seconds.</Banner></div>}
      {Array.isArray(list) && !list.length && <ChatEmpty title="No connectors yet">Kage lists Slack, WhatsApp, GitHub and the rest here once it reports them. If this stays empty, {throughDoor ? 'check Kage on your computer.' : 'open Settings, Kage, and press Check.'}</ChatEmpty>}
      {trouble.length > 0 && <section className={styles.troubles} aria-label="Needs a look">{trouble.map(c => <Trouble key={c.name} {...card(c)} onOpen={() => setOpen(c.name)} {...(!buttonOf(c) && { onSettings: () => setOpen(c.name) })} />)}</section>}
      {shelves.map(s => (
        <section key={s.title} className={styles.section}>
          <h2 className={styles.groupTitle}>{s.title}</h2>
          <div className={styles.shelf}>{s.rows.map(c => <ConnectorTile key={c.name} {...card(c)} onOpen={() => setOpen(c.name)} />)}</div>
        </section>
      ))}
      {shown && <Opened key={shown.name} why={why?.name === shown.name ? why.text : undefined} {...card(shown)} settings={settings} onClose={() => setOpen(undefined)} onSaved={onSaved} onDisconnect={onDisconnect} />}
      {linking}
    </>
  );
  return frame ? <Shell {...frame} title="Connectors"><FormPage>{body}</FormPage></Shell> : body;
}

export function Connectors({ frame, settings }: Pick<ViewProps, 'frame' | 'settings'>) {
  const [anyWaiting, setAnyWaiting] = useState(false);
  const { list, refresh, retry, retrying } = useConnectors(anyWaiting);
  const { waiting, timedOut, why, connect, cancel, disconnect } = useConnecting(list);
  const [linking, setLinking] = useState(false);
  const closeLink = useCallback(() => setLinking(false), []);
  useEffect(() => setAnyWaiting(waiting.length > 0), [waiting.length]);
  return <ConnectorsView frame={frame} settings={settings} list={list} waiting={waiting} timedOut={timedOut} why={why} linking={linking && <WhatsappLink onClose={closeLink} onDone={closeLink} />} onConnect={name => void connect(name)} onDisconnect={name => void disconnect(name).then(refresh)} onCancel={cancel} onLink={() => setLinking(true)} onSaved={refresh} onRetry={retry} retrying={retrying} />;
}

export const ConnectorsPage = ({ settings, side, talkBar }: { side: SideParts; talkBar?: ReactNode } & Pick<ViewProps, 'settings'>) => <Connectors frame={{ side, composer: talkBar }} settings={settings} />;
