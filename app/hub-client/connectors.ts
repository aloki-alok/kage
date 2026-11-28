import { isObject, str } from './chat.ts';
import { getJson } from './fetch.ts';
import { sourceOf } from './sidebar.ts';

export type ConnectorState = 'trouble' | 'off' | 'unset' | 'on';
export type ConnectorView = { name: string; title: string; state: ConnectorState; failed: number; heard?: number; problem?: string; command?: string };

const ORDER: ConnectorState[] = ['trouble', 'off', 'unset', 'on'];
const SAME: Record<string, string> = { meetings: 'meeting' };

const rowsOf = (answer: unknown): Record<string, unknown>[] =>
  isObject(answer) && Array.isArray(answer.rows) ? answer.rows.filter((r): r is Record<string, unknown> => isObject(r) && str(r.name)) : [];

function viewOf(name: string, setup: Record<string, unknown> | undefined, health: Record<string, unknown> | undefined): ConnectorView {
  const failed = typeof health?.failedLastHour === 'number' ? health.failedLastHour : 0;
  const heard = str(health?.lastHeardAt) ? Date.parse(String(health?.lastHeardAt)) : NaN;
  const lastFailure = str(health?.lastFailure) ? String(health?.lastFailure) : undefined;
  const set = setup?.state === 'unset' ? 'unset' : setup?.state === 'off' || health?.on === false ? 'off' : 'on';
  const down = health?.bridgeDown === true;
  const state: ConnectorState = set === 'on' && (down || failed > 0) ? 'trouble' : set;
  const problem = state !== 'trouble' ? undefined : lastFailure ?? (down ? 'Its bridge is not answering' : undefined);
  return {
    name, title: sourceOf(name), state, failed,
    ...(!Number.isNaN(heard) && { heard }),
    ...(problem && { problem }),
    ...((state === 'off' || state === 'unset') && { command: `kage connector on ${name}` }),
  };
}

export function readConnectors(setupAnswer: unknown, healthAnswer: unknown): ConnectorView[] {
  const setup = new Map(rowsOf(setupAnswer).map(r => [String(r.name), r]));
  const health = new Map(rowsOf(healthAnswer).map(r => [SAME[String(r.name)] ?? String(r.name), r]));
  const names = [...new Set([...setup.keys(), ...health.keys()])];
  return names.map(n => viewOf(n, setup.get(n), health.get(n)))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.title.localeCompare(b.title));
}

export async function fetchConnectors(): Promise<ConnectorView[] | undefined> {
  const [setup, health] = await Promise.all([getJson('/api/connectors'), getJson('/api/health')]);
  if (setup.status !== 200 || health.status !== 200) return undefined;
  return readConnectors(setup.body, health.body);
}
