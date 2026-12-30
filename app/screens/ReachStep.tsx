import { useCallback, useEffect, useState } from 'react';
import { IconTile, LogoTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { Sheet } from '../design/Dialog.tsx';
import { Icon } from '../design/Icon.tsx';
import { Spinner } from '../design/Mark.tsx';
import { logoFor } from '../design/logos.ts';
import { reachRows, WHATSAPP_GUIDE, type Reach } from '../hub-client/accounts.ts';
import { shownName } from '../hub-client/kage-name.ts';
import { Named } from '../design/named.ts';
import { ConnectorSheet } from './ConnectorSheet.tsx';
import type { ConnectState } from './FirstRunSteps.tsx';
import { PhoneSection } from './PhoneSection.tsx';
import type { Connections } from './useConnections.ts';
import { lookOnce, useLatestPhones } from './usePhoneView.ts';
import type { SettingsState } from './useSettings.ts';
import { WhatsappLink } from './WhatsappLink.tsx';
import styles from './FirstRun.module.css';

const LOOK_MS = 3000;

function ReachIcon({ id }: { id: Reach['id'] }) {
  const logo = logoFor(id);
  return logo ? <LogoTile src={logo} size={34} /> : <IconTile name="phone" size={34} />;
}

function ReachRow({ row, state, onAct }: { row: Reach; state: ConnectState; onAct: () => void }) {
  const done = row.end === 'done' || state === 'on';
  return (
    <div className={styles.conn}>
      <ReachIcon id={row.id} />
      <span className={styles.connText}><b>{row.title}</b><span>{row.note}</span></span>
      <span className={styles.state} aria-live="polite">
        {done && <><Icon name="done" />Done</>}
        {!done && state === 'busy' && <><Spinner cell={3} />Waiting <Button tone="quiet" size="small" onClick={onAct}>Cancel</Button></>}
        {!done && state === 'off' && <Button disabled={row.end === 'loading'} aria-label={`${row.end === 'guide' ? 'See steps for' : 'Set up'} ${row.title}`} onClick={onAct}>{row.end === 'guide' ? 'See steps' : 'Set up'}</Button>}
      </span>
    </div>
  );
}

type ViewProps = { name: string; rows: Reach[]; states: Record<string, ConnectState>; why?: string | undefined; last: boolean; onAct: (row: Reach) => void; onNext: () => void };

export function ReachStepView({ name, rows, states, why, last, onAct, onNext }: ViewProps) {
  return (
    <div className={styles.step}>
      <h1 className={styles.title}>Where else should {shownName(name)} answer?</h1>
      <p className={styles.lead}>Pick any, or none. You can add them later in Settings.</p>
      <div className={`${styles.later} ${styles.groupGap}`}><div className={styles.conns}>{rows.map(row => <ReachRow key={row.id} row={row} state={states[row.id] ?? 'off'} onAct={() => onAct(row)} />)}</div></div>
      {why && <p className={styles.problem} role="alert">{why}</p>}
      <div className={styles.acts}><Button tone="primary" size="large" onClick={onNext}>{last ? `Open ${shownName(name)}` : 'Continue'}<Icon name="next" /></Button></div>
    </div>
  );
}

export function useReach({ links, preview, on }: { links: Connections; preview: boolean; on: boolean }) {
  const [open, setOpen] = useState<'phone' | 'slack' | 'whatsapp' | 'link'>();
  const phones = useLatestPhones(), { refresh, connect } = links;
  useEffect(() => {
    if (!on || preview) return;
    const look = () => { if (document.visibilityState === 'visible') { refresh(); lookOnce(); } };
    look();
    const again = setInterval(look, LOOK_MS);
    return () => clearInterval(again);
  }, [on, preview, refresh]);
  const act = (row: Reach) => {
    if (preview || row.end === 'connect') { void connect(row.id); return; }
    if (row.end === 'guide') { window.open(WHATSAPP_GUIDE, '_blank', 'noopener'); return; }
    setOpen(row.end === 'link' ? 'link' : row.id);
  };
  const close = useCallback(() => { setOpen(undefined); refresh(); }, [refresh]);
  return { rows: reachRows(links.list, preview ? 0 : phones?.phones.length ?? 0), open, act, close };
}

export function ReachSheets({ name, open, links, settings, onClose }: { name: string; open: ReturnType<typeof useReach>['open']; links: Connections; settings: SettingsState; onClose: () => void }) {
  if (!open) return null;
  if (open === 'link') return <WhatsappLink onClose={onClose} onDone={onClose} />;
  if (open === 'phone') return <Sheet open onOpenChange={shown => { if (!shown) onClose(); }} title="Your phone"><Named.Provider value={shownName(name)}><PhoneSection /></Named.Provider></Sheet>;
  const c = links.list?.find(v => v.name === open);
  return c ? <ConnectorSheet c={c} settings={settings} onClose={onClose} onChanged={links.refresh} onDisconnect={onClose} /> : null;
}
