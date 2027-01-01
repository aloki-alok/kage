import { useCallback, useEffect, useState } from 'react';
import type { PhoneAction, PhoneFacts, PhoneScreen } from '../hub-client/phone-arrive.ts';
import { doorCalls, phoneJoin, type Joining } from '../hub-client/phone-join.ts';
import { DOWNLOAD } from '../hub-client/phone-setup.ts';
import { joinAlerts } from '../host/phone-alerts.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { alertDoor } from '../hub-client/alert-door.ts';
import { App } from './App.tsx';
import { PhoneArrive } from './PhoneArrive.tsx';
import styles from './PhoneSetup.module.css';

const EVERY_MS = 2000;
const CONNECTING: PhoneScreen = { id: 'connecting', title: 'Connecting', lead: 'Reaching your computer.' };

function osOf(agent: string): PhoneFacts['os'] {
  if (/iPhone|iPad/.test(agent)) return 'iphone';
  return /Android/.test(agent) ? 'android' : 'other';
}

const fromHomeScreen = () => matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true);

const liveJoin = () => phoneJoin({
  ...doorCalls(),
  keep: { read: readPref, write: writePref },
  home: fromHomeScreen(),
  os: osOf(navigator.userAgent),
  online: () => navigator.onLine,
});

function useJoin() {
  const [join] = useState(liveJoin);
  const [state, setState] = useState<Joining>(join.state);
  const tick = useCallback(() => void join.tick().then(() => setState(join.state())), [join]);
  useEffect(() => {
    tick();
    const again = setInterval(() => { if (document.visibilityState === 'visible' && join.polls()) tick(); }, EVERY_MS);
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      const now = join.state();
      if (now.kind === 'screen' && now.screen.id === 'closed') join.act('retry');
      tick();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      clearInterval(again);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [join, tick]);
  const act = (action: PhoneAction) => {
    if (action === 'get-tailscale') return void window.open(DOWNLOAD, '_blank', 'noopener');
    join.act(action);
    if (action === 'start') setState(join.state());
    else tick();
  };
  const shut = useCallback(() => void join.shut().then(out => { if (out) setState(join.state()); }), [join]);
  return { state, act, shut };
}

export function PhoneGate() {
  const { state, act, shut } = useJoin(), inside = state.kind === 'in';
  useEffect(() => { if (inside) void joinAlerts(alertDoor); }, [inside]);
  if (state.kind === 'checking') return <div className={styles.late}><PhoneArrive screen={CONNECTING} onAct={act} /></div>;
  if (state.kind === 'in') return <App onShut={shut} />;
  return <PhoneArrive screen={state.screen} onAct={act} />;
}
