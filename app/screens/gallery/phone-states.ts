import type { PhoneAction, PhoneFacts } from '../../hub-client/phone-arrive.ts';
import { connectionFrom, type ComputerAction, type ComputerFacts, type ComputerPairing } from '../../hub-client/phone-setup.ts';

const SHORT = { device: 'iPhone', login: 'sam@example.com', address: 'https://my-computer.example.ts.net:8444' };
const LONG = { device: 'Alexandria’s very old Android phone from the drawer', login: 'alexandria.montgomery-fitzgerald@engineering.example.com', address: 'https://alexandria-montgomery-fitzgeralds-workstation.example-network.ts.net:8444' };

export function computerStates(long: boolean) {
  const who = long ? LONG : SHORT;
  const base = { started: true, hasTailscaleOnPhone: false, phoneOnline: false, pairing: { kind: 'none' }, address: who.address } as const;
  const at = (way: string, link: string, more: Partial<Pick<ComputerFacts, 'started' | 'phoneOnline' | 'pairing'>> = {}): ComputerFacts => ({ ...base, ...connectionFrom(way, link), ...more });
  const asking: ComputerPairing = { kind: 'asking', phones: [{ id: 'w', name: who.device, login: who.login }], triesLeft: 5, wrong: false };
  return {
    intro: at('app', 'missing', { started: false }),
    'builtin-signed-out': at('built-in', 'signed-out'),
    'builtin-signing-in': at('built-in', 'signing-in'),
    'builtin-secure': at('built-in', 'https-off'),
    missing: at('app', 'missing'),
    off: at('app', 'off'),
    'signed-out': at('app', 'signed-out'),
    'signing-in': at('app', 'signing-in'),
    approval: at('app', 'needs-approval'),
    secure: at('app', 'https-off'),
    blocked: at('app', 'https-blocked'),
    taken: at('app', 'port-taken'),
    unknown: at('app', 'something-new'),
    'get-tailscale': at('app', 'ready'),
    'open-kage': at('app', 'ready', { phoneOnline: true }),
    number: at('app', 'ready', { pairing: asking }),
    wrong: at('app', 'ready', { pairing: { ...asking, wrong: true, triesLeft: 2 } }),
    expired: at('app', 'ready', { pairing: { kind: 'expired' } }),
    locked: at('app', 'ready', { pairing: { kind: 'locked' } }),
    connected: at('app', 'ready', { pairing: { kind: 'done', device: who.device } }),
  };
}

export function computerAfter(facts: ComputerFacts, action: ComputerAction): ComputerFacts {
  const link = (next: string): ComputerFacts => ({ ...facts, ...connectionFrom(facts.way, next) });
  switch (action) {
    case 'start': return { ...facts, started: true };
    case 'download': return link('signed-out');
    case 'sign-in': return link('signing-in');
    case 'cancel-sign-in': return link('signed-out');
    case 'reopen-sign-in': return link('https-off');
    case 'open-tailscale': case 'allow-secure': case 'open-approval': case 'check': return link('ready');
    case 'skip-get': return { ...facts, hasTailscaleOnPhone: true };
    case 'copy-address': return { ...facts, pairing: { kind: 'asking', phones: [{ id: 'w', name: SHORT.device, login: SHORT.login }], triesLeft: 5, wrong: false } };
    case 'allow': return { ...facts, pairing: { kind: 'done', device: SHORT.device } };
    case 'new-number': case 'add-another': return { ...facts, phoneOnline: true, pairing: { kind: 'none' } };
    case 'done': case 'not-mine': return facts;
  }
}

const phone: PhoneFacts = { os: 'iphone', online: true, reach: 'ok', onHomeScreen: true, pairing: { kind: 'number', number: '482913' }, alerts: 'unasked' };

export const phoneStates: Record<string, PhoneFacts> = {
  add: { ...phone, onHomeScreen: false },
  'add-android': { ...phone, os: 'android', onHomeScreen: false },
  number: phone,
  expired: { ...phone, pairing: { kind: 'expired' } },
  locked: { ...phone, pairing: { kind: 'locked' } },
  closed: { ...phone, pairing: { kind: 'none' } },
  'other-account': { ...phone, pairing: { kind: 'other-account' } },
  alerts: { ...phone, pairing: { kind: 'allowed' } },
  'all-set': { ...phone, pairing: { kind: 'allowed' }, alerts: 'on' },
  'all-set-denied': { ...phone, pairing: { kind: 'allowed' }, alerts: 'denied' },
  offline: { ...phone, online: false },
  unreachable: { ...phone, reach: 'unreachable' },
  stopped: { ...phone, reach: 'stopped' },
};

export function phoneAfter(facts: PhoneFacts, action: PhoneAction): PhoneFacts {
  switch (action) {
    case 'retry': return { ...facts, online: true, reach: 'ok', onHomeScreen: true };
    case 'new-number': return { ...facts, pairing: { kind: 'number', number: '730164' } };
    case 'allow-alerts': return { ...facts, alerts: 'on' };
    case 'skip-alerts': return { ...facts, alerts: 'skipped' };
    case 'get-tailscale': case 'start': return facts;
  }
}
