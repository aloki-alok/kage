import { useCallback, useEffect, useRef, useState } from 'react';
import { accountEnds, canStartOne, offeredAccounts } from '../hub-client/accounts.ts';
import { fetchConnectors, type ConnectorView } from '../hub-client/connectors.ts';
import { firstRun, sources, stillStarting, untilUp } from '../hub-client/first-run.ts';
import type { ConnectState } from './FirstRunSteps.tsx';

const PREVIEW_MS = 1200;
const WAIT_MS = 2000;
const WAITS = 60;
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
const stub = (name: string): ConnectorView => ({ name, title: name, state: 'unset', failed: 0, can: 'connect' });
const STILL = 'Still waiting for that sign-in. Finish it in the browser tab, then try again here.';

export function useConnections(preview: boolean) {
  const [conns, setConns] = useState<Record<string, ConnectState>>({});
  const [why, setWhy] = useState<string>();
  const [list, setList] = useState<ConnectorView[]>(preview ? [stub('slack'), stub('github')] : []);
  const cancelled = useRef(new Set<string>());
  const set = (id: string, state: ConnectState) => setConns(c => ({ ...c, [id]: state }));
  const refresh = useCallback(() => { if (!preview) void untilUp(fetchConnectors, got => !got).then(got => { if (got) setList(got); }); }, [preview]);
  useEffect(refresh, [refresh]);

  async function arrived(id: string): Promise<boolean | undefined> {
    for (let attempt = 0; attempt < WAITS; attempt++) {
      if (cancelled.current.has(id)) return undefined;
      await pause(WAIT_MS);
      const got = await fetchConnectors();
      if (!got) continue;
      setList(got);
      if (got.some(c => c.name === id && (c.state === 'on' || c.state === 'waiting'))) return true;
    }
    return false;
  }

  async function connect(id: string) {
    if (conns[id] === 'busy') { cancelled.current.add(id); set(id, 'off'); return; }
    if (conns[id] === 'on') return;
    set(id, 'busy');
    setWhy(undefined);
    cancelled.current.delete(id);
    if (preview) await pause(PREVIEW_MS);
    const result = await untilUp(() => firstRun.connect(id, preview), got => !cancelled.current.has(id) && stillStarting(got));
    if (cancelled.current.has(id)) return;
    if (!result.ok) { set(id, 'off'); setWhy(result.why); return; }
    const done = preview ? !cancelled.current.has(id) : await arrived(id);
    if (done === undefined) return;
    set(id, done ? 'on' : 'off');
    if (!done) setWhy(STILL);
  }

  const connected = preview ? Object.keys(conns).filter(k => conns[k] === 'on') : list.filter(c => c.state === 'on').map(c => c.name);
  return {
    conns, why, connect, refresh, ends: accountEnds(list), offered: offeredAccounts(list), startable: canStartOne(list),
    readable: sources.filter(s => connected.includes(s.id)).map(s => s.id),
  };
}
