import type { PhoneVerb, PhoneView } from '../../src/core/app-contract.ts';
import { computerScreen, DOWNLOAD, type ComputerAction, type ComputerFacts, type ComputerPairing, type ComputerScreen, type Leave } from './phone-setup.ts';

export type Local = { adding: boolean; wrong: boolean; joined?: string | undefined };

export const justStarted: Local = { adding: false, wrong: false };

export type Step =
  | { kind: 'replace'; sentence: string; port: number }
  | { kind: 'setup'; screen: ComputerScreen; note?: string | undefined }
  | { kind: 'list'; problem?: string | undefined };

type State = PhoneView['pairing']['state'];

const UNDERWAY: readonly State[] = ['waiting', 'several-waiting', 'no-phone', 'expired', 'too-many-tries', 'refused'];
const WINDOW_OPEN: readonly State[] = ['no-phone', 'refused'];

const factsOf = (view: PhoneView, more: Partial<Pick<ComputerFacts, 'started' | 'hasTailscaleOnPhone' | 'pairing' | 'said'>> = {}, link: 'ready' | 'missing' | 'https-off' = 'ready'): ComputerFacts =>
  ({ way: 'app', link, started: true, hasTailscaleOnPhone: false, phoneOnline: false, pairing: { kind: 'none' }, address: view.address ?? '', ...more });

function pairingOf(view: PhoneView, local: Local): ComputerPairing {
  const { state, triesLeft, waiting } = view.pairing;
  if (local.joined) return { kind: 'done', device: local.joined };
  if (state === 'expired') return { kind: 'expired' };
  if (state === 'too-many-tries') return { kind: 'locked' };
  const [first] = waiting;
  return first ? { kind: 'asking', device: first.name, login: first.login, triesLeft, wrong: local.wrong } : { kind: 'none' };
}

function troubleStep(view: PhoneView): ComputerFacts | undefined {
  if (view.reason === 'no-tailscale-app') return factsOf(view, {}, 'missing');
  if (view.link) return factsOf(view, {}, 'https-off');
  return view.problem && !view.phones.length ? factsOf(view, { said: view.problem }) : undefined;
}

function leaveOf(view: PhoneView, local: Local, screen: ComputerScreen, broken: boolean): Leave | undefined {
  if (!view.wanted || screen.id === 'connected') return undefined;
  if (!view.phones.length) return 'cancel';
  return broken && !local.adding ? 'off' : 'later';
}

export function flowStep(view: PhoneView, local: Local): Step {
  if (view.reason === 'route-held' && view.heldPort !== undefined && view.problem) return { kind: 'replace', sentence: view.problem, port: view.heldPort };
  const setup = (facts: ComputerFacts, note?: string, broken = false): Step => {
    const screen = computerScreen(facts);
    return { kind: 'setup', screen: { ...screen, leave: leaveOf(view, local, screen, broken) }, ...(note && { note }) };
  };
  if (!view.wanted) return setup(factsOf(view, { started: false }), view.problem);
  const trouble = troubleStep(view);
  if (trouble) return setup(trouble, undefined, true);
  const underway = local.adding || Boolean(local.joined) || !view.phones.length || UNDERWAY.includes(view.pairing.state);
  if (!underway) return { kind: 'list', ...(view.problem && { problem: view.problem }) };
  return setup(factsOf(view, { hasTailscaleOnPhone: WINDOW_OPEN.includes(view.pairing.state), pairing: pairingOf(view, local) }));
}

const SAYS_IT = new Set(['said', 'install', 'secure']);

export function bannerFor(step: Step, why: string | undefined): string | undefined {
  if (step.kind === 'replace') return undefined;
  if (step.kind === 'list') return why ?? step.problem;
  return SAYS_IT.has(step.screen.id) ? undefined : why ?? step.note;
}

export type Acts = {
  view: PhoneView;
  local: Local;
  number?: string;
  change: (verb: PhoneVerb, fields?: object) => Promise<PhoneView | undefined | void>;
  set: (next: Local) => void;
  open: (url: string) => void;
  copy: (text: string) => void;
};

async function allow({ view, local, number, change, set }: Acts) {
  const got = await change('allow', { number });
  if (got?.answer?.kind === 'allowed') set({ ...justStarted, joined: view.pairing.waiting[0]?.name ?? 'phone' });
  else if (got?.answer?.kind === 'wrong') set({ ...local, wrong: true });
}

export async function runAction(action: ComputerAction, acts: Acts): Promise<void> {
  const { view, local, change, set, open, copy } = acts;
  switch (action) {
    case 'start': case 'check': await change('on'); return;
    case 'skip-get': case 'new-number': set({ ...local, wrong: false }); await change('open'); return;
    case 'allow': return allow(acts);
    case 'done': set(justStarted); await change('close'); return;
    case 'add-another': set({ ...justStarted, adding: true }); return;
    case 'download': open(DOWNLOAD); return;
    case 'allow-secure': if (view.link) open(view.link); return;
    case 'copy-address': if (view.address) copy(view.address); return;
    case 'open-tailscale': case 'sign-in': case 'reopen-sign-in': case 'cancel-sign-in': case 'open-approval': return;
    default: { const unhandled: never = action; return unhandled; }
  }
}

export function nudgeShape(view: PhoneView | undefined, { dismissed, waitingOnSetup }: { dismissed: boolean; waitingOnSetup: boolean }): 'card' | 'icon' | undefined {
  if (!view || view.phones.length || waitingOnSetup) return undefined;
  if (dismissed) return 'icon';
  return view.wanted ? undefined : 'card';
}
