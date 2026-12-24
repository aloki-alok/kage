import { isToldCode, phoneScreen, type PhoneAction, type PhoneFacts, type PhonePairing, type PhoneScreen } from './phone-arrive.ts';
import { getJson, postJson, type Got } from './fetch.ts';

export type Reply = Got;

export const doorCalls = {
  probe: () => getJson('/api/health'),
  ask: () => postJson('/api/pair/ask', {}),
  claim: (secret: string) => postJson('/api/pair/claim', { secret }),
};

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

function answered(m: Machine, reply: Reply): Record<string, unknown> | undefined {
  m.now = { ...m.now, reach: reply.status === 'closed' ? 'unreachable' : 'ok', told: undefined };
  if (reply.status === 'closed') return undefined;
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

function settle(m: Machine, state: unknown) {
  if (typeof state !== 'string') return;
  if (state === 'paired') {
    m.ways.keep.write(PAIRED, '1');
    end(m, { kind: 'allowed' });
  }
  const over = Object.hasOwn(ENDS, state) ? ENDS[state] : undefined;
  if (over) end(m, over);
}

async function claimKept(m: Machine, secret: string, number: string) {
  const reply = await m.ways.claim(secret);
  const body = answered(m, reply);
  if (!body) return;
  m.now.pairing = { kind: 'number', number };
  if (reply.status !== 403 && body.state !== 'unknown') return settle(m, body.state);
  end(m, { kind: 'none' });
  await askAnew(m);
}

async function askAnew(m: Machine) {
  const body = answered(m, await m.ways.ask());
  if (!body) return;
  if (body.state !== 'asked' || typeof body.secret !== 'string' || typeof body.number !== 'string') return settle(m, body.state);
  m.ways.keep.write(ASKED, `${body.secret} ${body.number}`);
  m.now.pairing = { kind: 'number', number: body.number };
}

async function knockDoor(m: Machine) {
  const reply = await m.ways.probe();
  const body = answered(m, reply);
  if (!body) return;
  if (reply.status !== 403) {
    if (reply.status === 200) m.ways.keep.write(PAIRED, '1');
    m.now.entered = true;
    return;
  }
  if (m.ways.keep.read(PAIRED)) m.now.pairing = { kind: 'removed' };
  else if (!m.ways.home) m.now.pairing = { kind: 'none' };
  else if (!m.now.pairing) await askAnew(m);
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

const MOVES_ALONE = new Set(['unreachable', 'offline', 'stopped', 'other-account', 'phones-off', 'phones-stuck', 'tailscale-not-ready', 'list-damaged']);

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
