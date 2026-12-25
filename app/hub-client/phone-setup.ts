const APP_LINKS = ['missing', 'off', 'signed-out', 'signing-in', 'needs-approval', 'https-off', 'https-blocked', 'port-taken', 'ready', 'unknown'] as const;
export type AppLink = (typeof APP_LINKS)[number];
export type BuiltInLink = Exclude<AppLink, 'missing' | 'off' | 'port-taken'>;
export type Connection = { way: 'app'; link: AppLink } | { way: 'built-in'; link: BuiltInLink };

export type Asking = { id: string; name: string; login: string };

export type ComputerPairing =
  | { kind: 'none' }
  | { kind: 'asking'; phones: Asking[]; triesLeft: number; wrong: boolean }
  | { kind: 'finishing' }
  | { kind: 'expired' }
  | { kind: 'locked' }
  | { kind: 'done'; device: string };

export type ComputerFacts = Connection & { started: boolean; hasTailscaleOnPhone: boolean; phoneOnline: boolean; pairing: ComputerPairing; address: string; said?: string | undefined; name?: string | undefined };

export type ComputerAction = 'start' | 'download' | 'open-tailscale' | 'sign-in' | 'reopen-sign-in' | 'cancel-sign-in' | 'open-approval' | 'allow-secure' | 'check' | 'skip-get' | 'copy-address' | 'allow' | 'done' | 'add-another' | 'new-number' | 'not-mine';

type Button = { label: string; do: ComputerAction };

export type Leave = 'later' | 'cancel' | 'off';

export type ComputerScreen = {
  id: string;
  title: string;
  lead: string;
  main?: Button;
  other?: Button;
  waiting?: boolean;
  leave?: Leave | undefined;
  done: string[];
  code?: { caption: string; address: string };
  number?: { phones: Asking[]; problem?: string };
  hint?: { afterMs: number; text: string };
};

type Draft = Omit<ComputerScreen, 'leave' | 'done'>;

const WHAT = 'Tailscale is a free app that connects your phone to this computer privately.';
export const APPROVAL = 'https://login.tailscale.com/admin/machines';
export const DOWNLOAD = 'https://tailscale.com/download';
const MINUTE = 60_000;
const HALF_MINUTE = 30_000;

const isAppLink = (raw: string): raw is AppLink => APP_LINKS.some(link => link === raw);
const builtInCan = (link: AppLink): link is BuiltInLink => link !== 'missing' && link !== 'off' && link !== 'port-taken';

export function connectionFrom(way: string, link: string): Connection {
  const known = isAppLink(link) ? link : 'unknown';
  if (way === 'built-in') return { way: 'built-in', link: builtInCan(known) ? known : 'unknown' };
  return { way: 'app', link: way === 'app' ? known : 'unknown' };
}

export const cleanNumber = (raw: string) => raw.replace(/\D/g, '').slice(0, 6);

const SIGN_IN_WITH = 'Use Google, Apple, Microsoft or GitHub, and the same one on your phone. If Tailscale asks, choose personal use.';

const LINKS: Record<Exclude<AppLink, 'ready'>, (way: Connection['way'], name: string) => Draft> = {
  missing: () => ({ id: 'install', title: 'Install Tailscale on this computer', lead: `${WHAT} If your computer asks to add a connection, allow it.`, main: { label: 'Get Tailscale', do: 'download' }, hint: { afterMs: MINUTE, text: 'On a Mac, Tailscale also needs a switch turned on in System Settings. Open Tailscale and it shows you where.' } }),
  off: () => ({ id: 'turn-on', title: 'Turn on Tailscale', lead: 'It is installed on this computer but switched off.', main: { label: 'Open Tailscale', do: 'open-tailscale' } }),
  'signed-out': (way, name) => ({ id: 'sign-in', title: 'Sign in to connect this computer', lead: way === 'built-in' ? `${name} has Tailscale built in, so there is nothing to install. ${SIGN_IN_WITH}` : SIGN_IN_WITH, main: { label: 'Sign in', do: 'sign-in' } }),
  'signing-in': () => ({ id: 'signing-in', title: 'Finish signing in', lead: 'A sign-in page is open in your browser. This moves on by itself.', main: { label: 'Open sign-in again', do: 'reopen-sign-in' }, other: { label: 'Cancel sign-in', do: 'cancel-sign-in' }, waiting: true, hint: { afterMs: HALF_MINUTE, text: 'If you closed that tab, open the sign-in again.' } }),
  'needs-approval': () => ({ id: 'approval', title: 'This computer needs approval', lead: 'Your Tailscale account checks each new device. The person who manages it has to approve this one.', main: { label: 'Open approval page', do: 'open-approval' }, hint: { afterMs: MINUTE, text: 'If someone else manages the account, send them that page.' } }),
  'https-off': () => ({ id: 'secure', title: 'Allow a secure address', lead: 'Your phone only opens a secure web address. You allow this once. The names of this computer and your Tailscale network then appear on a public list.', main: { label: 'Review and allow', do: 'allow-secure' }, hint: { afterMs: MINUTE, text: 'Press Enable on the page Tailscale opened.' } }),
  'https-blocked': () => ({ id: 'blocked', title: 'Someone else has to allow this', lead: 'Your Tailscale account does not let you turn on secure addresses. Ask the person who manages it.', main: { label: 'Check again', do: 'check' } }),
  'port-taken': (_, name) => ({ id: 'taken', title: 'Another program is in the way', lead: `It uses the address ${name} needs for your phone, so ${name} changed nothing. Turn off its sharing in Tailscale, then check again.`, main: { label: 'Check again', do: 'check' } }),
  unknown: (way, name) => ({ id: 'unknown', title: `${name} can\u2019t tell what is wrong`, lead: 'The connection on this computer did not answer as expected.', main: { label: 'Check again', do: 'check' }, ...(way === 'app' && { other: { label: 'Open Tailscale', do: 'open-tailscale' } }) }),
};

function pairingScreen(pairing: ComputerPairing, name: string): Draft | undefined {
  switch (pairing.kind) {
    case 'asking': {
      const tries = `${pairing.triesLeft} ${pairing.triesLeft === 1 ? 'try' : 'tries'} left.`;
      const number = { phones: pairing.phones, ...(pairing.wrong && { problem: `That number does not match. ${tries}` }) };
      return { id: 'type-number', title: 'Type the number on your phone', lead: 'This proves the phone in your hand is the one asking.', main: { label: 'Allow', do: 'allow' }, number };
    }
    case 'expired': return { id: 'expired', title: 'That number ran out', lead: 'A number works for five minutes.', main: { label: 'Get a new number', do: 'new-number' } };
    case 'locked': return { id: 'locked', title: 'Too many wrong numbers', lead: `${name} stopped listening to be safe. Nothing was added.`, main: { label: 'Start again', do: 'new-number' } };
    case 'finishing': return { id: 'finishing', title: 'Finishing on your phone', lead: `Keep ${name} open there. This moves on by itself.`, waiting: true };
    default: return undefined;
  }
}

function getTailscale(): Draft {
  return { id: 'get-tailscale', title: 'Get Tailscale on your phone', lead: 'Point your camera at the code. Install the app, then sign in the same way you did here. When your phone asks to add a connection, allow it.', code: { caption: 'Code 1 of 2: get Tailscale', address: DOWNLOAD }, main: { label: 'I already have it', do: 'skip-get' }, waiting: true, hint: { afterMs: MINUTE, text: 'Check that your phone signed in with the same account as this computer.' } };
}

function openKage(address: string, name: string): Draft {
  if (!address) return { id: 'address', title: 'Getting the address', lead: 'This takes a moment.', waiting: true };
  return { id: 'open-kage', title: `Open ${name} on your phone`, lead: 'Point your camera at the code, then follow your phone. It will show you a number to type here.', code: { caption: `Code 2 of 2: open ${name}`, address }, main: { label: 'Copy the address', do: 'copy-address' }, waiting: true, hint: { afterMs: MINUTE, text: 'If the page does not load, open Tailscale on your phone and check that it is on.' } };
}

export function computerScreen(facts: ComputerFacts): ComputerScreen {
  const paired = facts.pairing.kind === 'done' ? facts.pairing.device : undefined;
  const name = facts.name ?? 'Kage';
  const skip = (draft: Draft, done: string[] = []) => ({ ...draft, done, leave: 'later' as const });
  if (!paired && !facts.started) return skip({ id: 'intro', title: `Take ${name} with you`, lead: `Chat, answer and talk from your phone. ${WHAT} It is free for personal use.`, main: { label: 'Set up my phone', do: 'start' } });
  if (facts.said) return skip({ id: 'said', title: 'Not ready yet', lead: facts.said, main: { label: 'Check again', do: 'check' } });
  if (facts.link !== 'ready') return skip((LINKS[facts.link] ?? LINKS.unknown)(facts.way, name));
  if (paired) return { id: 'connected', title: `Your ${paired} is connected`, lead: `Open ${name} from its home screen. This computer has to be awake.`, main: { label: 'Done', do: 'done' }, other: { label: 'Add another phone', do: 'add-another' }, done: [] };
  const computer = 'This computer is connected';
  const pairing = pairingScreen(facts.pairing, name);
  if (pairing) return skip(pairing, [computer, 'Your phone has Tailscale']);
  if (!facts.phoneOnline && !facts.hasTailscaleOnPhone) return skip(getTailscale(), [computer]);
  return skip(openKage(facts.address, name), [computer, 'Your phone has Tailscale']);
}
