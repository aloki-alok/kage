export type PhonePairing =
  | { kind: 'none' }
  | { kind: 'number'; number: string }
  | { kind: 'expired' }
  | { kind: 'locked' }
  | { kind: 'other-account' }
  | { kind: 'removed' }
  | { kind: 'busy' }
  | { kind: 'shut' }
  | { kind: 'allowed' };

export type PhoneFacts = {
  os: 'iphone' | 'android' | 'other';
  online: boolean;
  reach: 'ok' | 'unreachable' | 'stopped';
  told?: { code: ToldCode; said: string } | undefined;
  onHomeScreen: boolean;
  pairing: PhonePairing;
  alerts: 'unasked' | 'on' | 'denied' | 'skipped' | 'unsupported';
};

const TOLD = { 'phones-off': 'Phones are off', 'phones-stuck': 'Phones are not working', 'tailscale-not-ready': 'Your computer is not ready', 'list-damaged': 'Kage can\u2019t read its phones' } as const;

export type ToldCode = keyof typeof TOLD;

const SAID_AGAIN: Partial<Record<ToldCode, string>> = { 'phones-off': 'Turn them on in Kage on your computer.' };

export const isToldCode = (value: unknown): value is ToldCode => typeof value === 'string' && Object.hasOwn(TOLD, value);

export type PhoneAction = 'retry' | 'get-tailscale' | 'new-number' | 'allow-alerts' | 'skip-alerts' | 'start';

type Button = { label: string; do: PhoneAction };

export type PhoneScreen = {
  id: string;
  title: string;
  lead: string;
  steps?: string[];
  number?: string;
  main?: Button;
  waiting?: boolean;
  other?: Button;
  hint?: { afterMs: number; text: string };
};

const MINUTE = 60_000;
const retry: Button = { label: 'Try again', do: 'retry' };

const ADD: Record<PhoneFacts['os'], string[]> = {
  iphone: ['Tap Share. If you don\u2019t see it, tap the three dots first.', 'Tap Add to Home Screen, then Add.', 'Open Kage from your home screen.'],
  android: ['Open the menu with three dots.', 'Tap Add to Home screen, then Install.', 'Open Kage from your home screen.'],
  other: ['Open your browser\u2019s menu.', 'Add this page to your home screen.', 'Open Kage from there.'],
};

function blocked(facts: PhoneFacts): PhoneScreen | undefined {
  if (!facts.online) return { id: 'offline', title: 'You\u2019re offline', lead: 'Kage comes back by itself when your phone has internet.', main: retry };
  if (facts.told) return { id: facts.told.code, title: TOLD[facts.told.code], lead: SAID_AGAIN[facts.told.code] ?? facts.told.said, main: retry };
  if (facts.reach === 'stopped') return { id: 'stopped', title: 'Kage is not running on your computer', lead: 'Your phone reached the computer. Open Kage there.', main: retry };
  if (facts.reach === 'unreachable') return { id: 'unreachable', title: 'Can\u2019t reach Kage', lead: 'Check these in order.', steps: ['Turn on Tailscale on this phone. Turn off other apps like it.', 'Sign in with the same account as your computer.', 'Check that your computer is awake and online.'], main: retry, other: { label: 'Get Tailscale', do: 'get-tailscale' } };
  return undefined;
}

function allowed(alerts: PhoneFacts['alerts']): PhoneScreen {
  if (alerts === 'unasked') return { id: 'alerts', title: 'Get told when Kage needs you', lead: 'Your phone asks next. Alerts can show text on your lock screen. Turn off Message previews in Settings to hide it.', main: { label: 'Allow notifications', do: 'allow-alerts' }, other: { label: 'Not now', do: 'skip-alerts' } };
  const lead = alerts === 'denied' ? 'Your notifications are off. You can turn them on in your phone\u2019s settings.' : 'Kage is ready on this phone.';
  return { id: 'all-set', title: 'All set', lead, main: { label: 'Start typing', do: 'start' } };
}

export function phoneScreen(facts: PhoneFacts): PhoneScreen {
  const stuck = blocked(facts);
  if (stuck) return stuck;
  const { pairing } = facts;
  if (pairing.kind === 'allowed') return allowed(facts.alerts);
  if (pairing.kind !== 'removed' && pairing.kind !== 'other-account' && !facts.onHomeScreen) return { id: 'add', title: 'Add Kage to your home screen', lead: 'It then opens like an app.', steps: ADD[facts.os], hint: { afterMs: MINUTE, text: 'Kage cannot connect from the browser. Open it from the new icon.' } };
  return paired(pairing);
}

function paired(pairing: Exclude<PhonePairing, { kind: 'allowed' }>): PhoneScreen {
  const again: Button = { label: 'Get a new number', do: 'new-number' };
  switch (pairing.kind) {
    case 'number': return { id: 'number', title: 'Type this on your computer', lead: 'Then press Allow there.', number: pairing.number, main: again, waiting: true, hint: { afterMs: MINUTE, text: 'On your computer, open Kage, go to Settings, then Phone.' } };
    case 'none': return { id: 'closed', title: 'Start on your computer', lead: 'Open Kage there, go to Settings, then Phone, and add this phone.', main: retry };
    case 'expired': return { id: 'expired', title: 'That number ran out', lead: 'A number works for five minutes.', main: again };
    case 'locked': return { id: 'locked', title: 'Too many wrong numbers', lead: 'Start again on your computer, then get a new number.', main: again };
    case 'removed': return { id: 'removed', title: 'This phone is no longer connected', lead: 'It was removed on your computer, or not used for 60 days. Add it again to use Kage here.', main: again };
    case 'shut': return { id: 'shut', title: 'Can\u2019t connect right now', lead: 'Your computer did not let this phone in. This tries again by itself.', main: retry, hint: { afterMs: MINUTE, text: 'If this stays, open the address in Settings, then Phone, on your computer. A phone with a tag in Tailscale cannot be added.' } };
    case 'busy': return { id: 'busy', title: 'Too many phones are asking', lead: 'Finish adding them on your computer, then try again.', main: retry };
    case 'other-account': return { id: 'other-account', title: 'Use the same account', lead: 'Your phone\u2019s Tailscale is signed in as someone else. Sign in there the way you did on your computer.', main: retry };
    default: return { id: 'unknown', title: 'Something is not right', lead: 'Kage did not understand the answer from your computer.', main: retry };
  }
}
