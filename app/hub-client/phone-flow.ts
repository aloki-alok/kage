import type { PhoneVerb, PhoneView, TailscaleWait } from '../../src/core/app-contract.ts';
import { APPROVAL, computerScreen, DOWNLOAD, type ComputerAction, type ComputerFacts, type ComputerPairing, type ComputerScreen, type Leave } from './phone-setup.ts';

export type Joining = { before: string[]; at: number };

export type Local = { adding: boolean; wrong: boolean; joining?: Joining | undefined };

const CLAIM_MS = 5 * 60_000;

export function readJoining(kept: string | undefined, now: number): Joining | undefined {
  const read = parsed(kept);
  if (typeof read !== 'object' || read === null || !('before' in read) || !('at' in read)) return undefined;
  const { before, at } = read;
  if (!Array.isArray(before) || typeof at !== 'number' || now - at >= CLAIM_MS) return undefined;
  return { before: before.filter(id => typeof id === 'string'), at };
}

function parsed(kept: string | undefined): unknown {
  try {
    return JSON.parse(kept ?? 'null');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return null;
  }
}

export const justStarted: Local = { adding: false, wrong: false };

export type Step =
  | { kind: 'replace'; sentence: string; port: number }
  | { kind: 'setup'; screen: ComputerScreen; note?: string | undefined }
  | { kind: 'list'; problem?: string | undefined };

type State = PhoneView['pairing']['state'];

const UNDERWAY: readonly State[] = ['waiting', 'several-waiting', 'no-phone', 'expired', 'too-many-tries', 'refused'];
const WINDOW_OPEN: readonly State[] = ['no-phone', 'refused'];

const factsOf = (view: PhoneView, more: Partial<Pick<ComputerFacts, 'started' | 'hasTailscaleOnPhone' | 'pairing' | 'said' | 'name'>> = {}, link: 'ready' | 'missing' | 'https-off' | TailscaleWait = 'ready'): ComputerFacts =>
  ({ way: 'app', link, started: true, hasTailscaleOnPhone: false, phoneOnline: false, pairing: { kind: 'none' }, address: view.address ?? '', ...more });

function pairingOf(view: PhoneView, local: Local): ComputerPairing {
  const { state, triesLeft, waiting } = view.pairing;
  if (state === 'expired') return { kind: 'expired' };
  if (state === 'too-many-tries') return { kind: 'locked' };
  const phones = waiting.map(({ id, name, login }) => ({ id, name, login }));
  return phones.length ? { kind: 'asking', phones, triesLeft, wrong: local.wrong } : { kind: 'none' };
}

const newPhone = (view: PhoneView, joining: Joining) => view.phones.find(phone => !joining.before.includes(phone.id));

function claimRanOut(view: PhoneView, joining: Joining, now: number) {
  return view.pairing.state === 'expired' || view.pairing.state === 'closed' || now - joining.at >= CLAIM_MS;
}

function stillComing(view: PhoneView, joining: Joining, now: number) {
  const { coming, state, waiting } = view.pairing;
  return coming || (state !== 'refused' && !waiting.length && claimRanOut(view, joining, now));
}

function troubleStep(view: PhoneView, underway: boolean, midway: boolean): { facts: ComputerFacts; broken: boolean } | undefined {
  if (view.reason === 'no-tailscale-app') return { facts: factsOf(view, {}, 'missing'), broken: true };
  if (view.link) return { facts: factsOf(view, {}, 'https-off'), broken: true };
  const blocks = view.problem && view.reason !== 'moved' && !midway && (underway || !view.phones.length);
  if (blocks && view.tailscale) return { facts: factsOf(view, {}, view.tailscale), broken: !view.phones.length };
  return blocks ? { facts: factsOf(view, { said: view.problem }), broken: !view.phones.length } : undefined;
}

function leaveOf(view: PhoneView, local: Local, screen: ComputerScreen, broken: boolean): Leave | undefined {
  if (!view.wanted || screen.id === 'connected') return undefined;
  if (!view.phones.length) return 'cancel';
  return broken && !local.adding ? 'off' : 'later';
}

export function flowStep(view: PhoneView, local: Local, { name, now = Date.now() }: { name?: string; now?: number } = {}): Step {
  if (view.reason === 'route-held' && view.heldPort !== undefined && view.problem) return { kind: 'replace', sentence: view.problem, port: view.heldPort };
  const setup = (facts: ComputerFacts, note?: string, broken = false): Step => {
    const screen = computerScreen({ ...facts, name });
    return { kind: 'setup', screen: { ...screen, leave: leaveOf(view, local, screen, broken) }, ...(note && { note }) };
  };
  if (!view.wanted) return setup(factsOf(view, { started: false }), view.problem);
  const joined = local.joining && newPhone(view, local.joining);
  if (joined) return setup(factsOf(view, { pairing: { kind: 'done', device: joined.name } }));
  const joining = local.joining && stillComing(view, local.joining, now) ? local.joining : undefined, midway = Boolean(joining) || view.pairing.waiting.length > 0;
  const underway = local.adding || Boolean(joining) || !view.phones.length || UNDERWAY.includes(view.pairing.state);
  const trouble = troubleStep(view, underway, midway);
  if (trouble) return setup(trouble.facts, undefined, trouble.broken);
  if (joining) return setup(factsOf(view, { pairing: { kind: claimRanOut(view, joining, now) ? 'expired' : 'finishing' } }), view.problem);
  if (!underway) return { kind: 'list', ...(view.problem && { problem: view.problem }) };
  return setup(factsOf(view, { hasTailscaleOnPhone: WINDOW_OPEN.includes(view.pairing.state), pairing: pairingOf(view, local) }), midway ? view.problem : undefined);
}

const SAYS_IT = new Set(['said', 'install', 'secure', 'turn-on', 'sign-in', 'approval', 'unknown']);

export function bannerFor(step: Step, why: string | undefined): string | undefined {
  if (step.kind === 'replace') return undefined;
  if (step.kind === 'list') return why ?? step.problem;
  return SAYS_IT.has(step.screen.id) ? undefined : why ?? step.note;
}

export type Acts = {
  view: PhoneView;
  local: Local;
  value?: string | undefined;
  busy?: boolean;
  change: (verb: PhoneVerb, fields?: object) => Promise<PhoneView | undefined | void>;
  set: (next: Local) => void;
  open: (url: string) => void;
  copy: (text: string) => void;
  openTailscale?: () => Promise<void>;
};

async function allow({ view, local, value, change, set }: Acts) {
  const before = view.phones.map(phone => phone.id);
  const got = await change('allow', { number: value });
  if (got?.answer?.kind === 'allowed') set({ ...justStarted, joining: { before, at: Date.now() } });
  else if (got?.answer?.kind === 'wrong') set({ ...local, wrong: true });
}

export async function runAction(action: ComputerAction, acts: Acts): Promise<void> {
  const { view, local, value, busy, change, set, open, copy } = acts;
  switch (action) {
    case 'start': case 'check': await change('on'); return;
    case 'skip-get': case 'new-number': set({ ...local, wrong: false, joining: undefined }); await change('open'); return;
    case 'not-mine': if (!busy) await change('deny', { id: value }); return;
    case 'allow': return allow(acts);
    case 'done': set(justStarted); await change('close'); return;
    case 'add-another': set({ ...justStarted, adding: true }); return;
    case 'download': open(DOWNLOAD); return;
    case 'allow-secure': if (view.link) open(view.link); return;
    case 'copy-address': if (view.address) copy(view.address); return;
    case 'open-tailscale': case 'sign-in': case 'reopen-sign-in': await acts.openTailscale?.(); return;
    case 'open-approval': open(APPROVAL); return;
    case 'cancel-sign-in': return;
    default: { const unhandled: never = action; return unhandled; }
  }
}

export function nudgeShape(view: PhoneView | undefined, { dismissed, waitingOnSetup }: { dismissed: boolean; waitingOnSetup: boolean }): 'card' | 'icon' | undefined {
  if (!view || view.phones.length || waitingOnSetup) return undefined;
  if (dismissed) return 'icon';
  return view.wanted ? undefined : 'card';
}
