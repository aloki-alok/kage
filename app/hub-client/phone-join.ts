import { isToldCode, phoneScreen, type PhoneAction, type PhoneFacts, type PhonePairing, type PhoneScreen } from './phone-arrive.ts';
import { getJson, postJson, type Got } from './fetch.ts';
import { nobodyBehind } from './health.ts';

export type Reply = Got;

const ANSWER_MS = 10_000;
const NOBODY = 'nobody';

export const doorCalls = (within = ANSWER_MS) => ({
  probe: () => getJson('/api/health', AbortSignal.timeout(within)),
  ask: () => postJson('/api/pair/ask', {}, AbortSignal.timeout(within)),
  claim: (secret: string) => postJson('/api/pair/claim', { secret }, AbortSignal.timeout(within)),
});

export type Joining = { kind: 'checking' } | { kind: 'in' } | { kind: 'screen'; screen: PhoneScreen };

type Ways = {
  probe: () => Promise<Reply>;
  ask: () => Promise<Reply>;
  claim: (secret: string) => Promise<Reply>;
  keep: { read: (key: string) => string | undefined; write: (key: string, value: string | undefined) => void };
  home: boolean;
  os: PhoneFacts['os'];
  online: () => boolean;
};

type Now = { entered: boolean; pairing?: PhonePairing | undefined; reach: PhoneFacts['reach']; told?: PhoneFacts['told'] };
type Machine = { ways: Ways; now: Now };

const PAIRED = 'kage.phonePaired';
const ASKED = 'kage.phoneAsked';
const FRESH: Now = { entered: false, reach: 'ok' };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function keptAsk({ keep }: Ways): { secret: string; number: string } | undefined {
  const [secret, number] = (keep.read(ASKED) ?? '').split(' ');
  return secret && number ? { secret, number } : undefined;
}

function reachOf({ status }: Reply): PhoneFacts['reach'] {
  if (status === 'closed') return 'unreachable';
  return nobodyBehind(status) ? 'stopped' : 'ok';
}

function answered(m: Machine, reply: Reply): Record<string, unknown> | undefined {
  const reach = reachOf(reply);
  m.now = { ...m.now, reach, told: undefined };
  if (reach !== 'ok' || reply.status === 'closed') return undefined;
  const body = isObject(reply.body) ? reply.body : {};
  if (m.now.pairing?.kind === 'other-account' && body.code !== 'other-account') m.now.pairing = undefined;
  if (isToldCode(body.code)) m.now.told = { code: body.code, said: String(body.error ?? '') };
  else if (body.code === 'other-account') m.now.pairing = { kind: 'other-account' };
  else return body;
  return undefined;
}

function end(m: Machine, pairing: PhonePairing) {
  m.ways.keep.write(ASKED, undefined);
  m.now.pairing = pairing;
}

const ENDS: Record<string, PhonePairing> = {
  'expired': { kind: 'expired' }, 'too-many-tries': { kind: 'locked' }, 'window-closed': { kind: 'none' },
  'refused': { kind: 'none' }, 'busy': { kind: 'busy' },
};

function settle(m: Machine, state: unknown): boolean {
  if (typeof state !== 'string') return false;
  if (state === 'paired') {
    m.ways.keep.write(PAIRED, '1');
    end(m, { kind: 'allowed' });
    return true;
  }
  const over = Object.hasOwn(ENDS, state) ? ENDS[state] : undefined;
  if (over) end(m, over);
  return Boolean(over);
}

function shut(m: Machine) {
  m.now.pairing = { kind: 'shut' };
}

function enter(m: Machine) {
  m.ways.keep.write(ASKED, undefined);
  m.now.entered = true;
}

async function claimKept(m: Machine, secret: string, number: string) {
  const reply = await m.ways.claim(secret);
  const body = answered(m, reply);
  if (!body) return;
  if (reply.status !== 200) return refusedClaim(m);
  if (body.state === 'unknown') {
    end(m, { kind: 'none' });
    return askAnew(m);
  }
  if (body.state === 'waiting') m.now.pairing = { kind: 'number', number };
  else if (!settle(m, body.state)) shut(m);
}

async function refusedClaim(m: Machine) {
  const reply = await m.ways.probe();
  if (!answered(m, reply)) return;
  if (reply.status === 200) enter(m);
  else shut(m);
}

async function askAnew(m: Machine) {
  const reply = await m.ways.ask();
  const body = answered(m, reply);
  if (!body) return;
  if (reply.status !== 200) return shut(m);
  if (body.state !== 'asked' || typeof body.secret !== 'string' || typeof body.number !== 'string') {
    if (!settle(m, body.state)) shut(m);
    return;
  }
  m.ways.keep.write(ASKED, `${body.secret} ${body.number}`);
  m.now.pairing = { kind: 'number', number: body.number };
}

async function wasRemoved(m: Machine) {
  const reply = await m.ways.claim(NOBODY);
  const body = answered(m, reply);
  if (!body) return;
  if (reply.status !== 200 || body.state !== 'unknown') return shut(m);
  const again = await m.ways.probe();
  if (!answered(m, again)) return;
  if (again.status === 200) enter(m);
  else if (again.status === 403) m.now.pairing = { kind: 'removed' };
  else shut(m);
}

async function knockDoor(m: Machine) {
  const reply = await m.ways.probe();
  if (!answered(m, reply)) return;
  if (reply.status === 200) m.ways.keep.write(PAIRED, '1');
  if (reply.status === 200 || reply.status === 503) return enter(m);
  if (reply.status !== 403) return shut(m);
  if (m.ways.keep.read(PAIRED)) return wasRemoved(m);
  if (!m.ways.home) m.now.pairing = { kind: 'none' };
  else if (!m.now.pairing || m.now.pairing.kind === 'shut') await askAnew(m);
}

async function step(m: Machine) {
  if (m.now.entered || m.now.pairing?.kind === 'allowed') return;
  const kept = keptAsk(m.ways);
  await (kept ? claimKept(m, kept.secret, kept.number) : knockDoor(m));
}

function joining({ ways, now }: Machine): Joining {
  if (now.entered) return { kind: 'in' };
  const { pairing, reach, told } = now;
  if (!pairing && !told && reach === 'ok') return { kind: 'checking' };
  const screen = phoneScreen({ os: ways.os, online: ways.online(), reach, told, onHomeScreen: ways.home, pairing: pairing ?? { kind: 'none' }, alerts: 'skipped' });
  return { kind: 'screen', screen };
}

const MOVES_ALONE = new Set(['shut', 'unreachable', 'offline', 'stopped', 'other-account', 'phones-off', 'phones-stuck', 'tailscale-not-ready', 'list-damaged']);

const moves = (joined: Joining) => joined.kind === 'checking' || (joined.kind === 'screen' && (Boolean(joined.screen.waiting) || MOVES_ALONE.has(joined.screen.id)));

function restart({ ways, now }: Machine, action: 'retry' | 'new-number'): Now {
  if (action === 'new-number') {
    ways.keep.write(PAIRED, undefined);
    ways.keep.write(ASKED, undefined);
  }
  return now.entered ? now : FRESH;
}

export function phoneJoin(ways: Ways) {
  const m: Machine = { ways, now: FRESH };
  let working: Promise<void> | undefined, asked: 'retry' | 'new-number' | undefined;
  async function after(first: () => Promise<void>) {
    await first();
    while (asked) {
      m.now = restart(m, asked);
      asked = undefined;
      await step(m);
    }
  }
  const run = (first: () => Promise<void>) => working ??= after(first).finally(() => { working = undefined; });
  const tick = () => run(() => step(m));
  function act(action: PhoneAction) {
    if (action === 'start') m.now = { ...m.now, entered: true };
    if (action !== 'retry' && action !== 'new-number') return;
    if (working) asked = action;
    else m.now = restart(m, action);
  }
  async function shut() {
    await working;
    await run(() => {
      m.now = FRESH;
      return knockDoor(m);
    });
    return joining(m).kind !== 'in';
  }
  return { tick, act, shut, state: () => joining(m), polls: () => moves(joining(m)) };
}

export type PhoneJoin = ReturnType<typeof phoneJoin>;
