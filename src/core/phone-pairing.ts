import { phoneDevices, phoneName, type Device } from './phone-devices.ts'
import { hashOf, sameHash, type Random } from './phone-secret.ts'

const ANSWER_WITHIN_MS = 5 * 60_000
const WINDOW_MOST_MS = 30 * 60_000
const CLOCK_SLACK_MS = 2000
const TRIES_MOST = 5
const WAITING_MOST = 3
const DRAWS_MOST = 50

type Status = 'waiting' | 'allowed' | 'paired' | 'expired' | 'refused' | 'window-closed' | 'too-many-tries'
type Request = { id: string; secretHash: string; number: string; login: string; name: string; expiresAt: number; status: Status }
type Pairing = { window: 'open' | 'closed' | 'too-many-tries'; openedAt: number; seenAt: number; tries: number; requests: Request[] }

export const CLOSED_PAIRING: Pairing = { window: 'closed', openedAt: 0, seenAt: 0, tries: 0, requests: [] }

type Event = { kind: 'open' | 'close' | 'look' } | { kind: 'ask'; login: string; agent: string; random: Random } | { kind: 'allow'; typed: string }
  | { kind: 'refuse'; id: string } | { kind: 'claim'; secret: string; devices: Device[]; random: Random }

type Shown = 'closed' | 'too-many-tries' | 'no-phone' | 'waiting' | 'several-waiting' | 'allowed' | 'expired' | 'refused'
type Reply =
  | { kind: 'computer'; state: Shown; coming: boolean; triesLeft: number; waiting: Pick<Request, 'id' | 'name' | 'login' | 'expiresAt'>[] }
  | { kind: 'asked'; secret: string; number: string; expiresAt: number }
  | { kind: 'paired'; token: string; devices: Device[] }
  | { kind: 'waiting'; others: boolean; expiresAt: number }
  | { kind: 'wrong'; left: number }
  | { kind: 'done' | 'busy' | 'window-closed' | 'too-many-tries' | 'allowed' | 'expired' | 'refused' | 'unknown' | 'not-a-number' }

type Step = ReturnType<typeof pairingStep>

const waitingIn = (pairing: Pairing) => pairing.requests.filter(r => r.status === 'waiting')
const say = (pairing: Pairing, kind: Extract<Reply, { kind: 'done' | 'busy' | 'window-closed' | 'too-many-tries' | 'allowed' | 'expired' | 'refused' | 'unknown' | 'not-a-number' }>['kind']): Step => ({ pairing, reply: { kind } })

function settle(pairing: Pairing, request: Request, change: Partial<Request>): Pairing {
  return { ...pairing, requests: [...pairing.requests.filter(r => r !== request), { ...request, ...change }] }
}

function ended(r: Request, time: number, window: Pairing['window'], clockWentBack: boolean): Status {
  const live = r.status === 'waiting' || r.status === 'allowed'
  if (live && clockWentBack) return 'window-closed'
  if (live && r.expiresAt <= time) return 'expired'
  if (r.status !== 'waiting' || window === 'open') return r.status
  return window === 'closed' ? 'window-closed' : 'too-many-tries'
}

function atTime(pairing: Pairing, now: number): Pairing {
  const back = now < pairing.seenAt - CLOCK_SLACK_MS
  const time = Math.max(now, pairing.seenAt)
  const old = time - pairing.openedAt >= WINDOW_MOST_MS
  const over = back || (old && !pairing.requests.some(r => r.status === 'waiting' && r.expiresAt > time))
  const window = over && pairing.window === 'open' ? 'closed' : pairing.window
  return { ...pairing, window, seenAt: time, requests: pairing.requests.map(r => ({ ...r, status: ended(r, time, window, back) })) }
}

function freeNumber(pairing: Pairing, random: Random): string | undefined {
  const used = new Set(pairing.requests.map(r => r.number))
  for (let draw = 0; draw < DRAWS_MOST; draw++) {
    const number = String(random.below(1_000_000)).padStart(6, '0')
    if (!used.has(number)) return number
  }
}

function ask(pairing: Pairing, event: Extract<Event, { kind: 'ask' }>): Step {
  if (pairing.window !== 'open') return say(pairing, pairing.window === 'closed' ? 'window-closed' : 'too-many-tries')
  if (pairing.seenAt - pairing.openedAt >= WINDOW_MOST_MS) return say(pairing, 'window-closed')
  const number = waitingIn(pairing).length < WAITING_MOST ? freeNumber(pairing, event.random) : undefined
  if (!number) return say(pairing, 'busy')
  const secret = event.random.hex(32), expiresAt = pairing.seenAt + ANSWER_WITHIN_MS
  const request: Request = { id: event.random.hex(8), secretHash: hashOf(secret), number, login: event.login, name: phoneName(event.agent), expiresAt, status: 'waiting' }
  return { pairing: { ...pairing, requests: [...pairing.requests, request] }, reply: { kind: 'asked', secret, number, expiresAt } }
}

function allow(pairing: Pairing, typed: string): Step {
  if (pairing.window !== 'open') return say(pairing, pairing.window === 'closed' ? 'window-closed' : 'too-many-tries')
  const number = typed.replace(/\s/g, '')
  if (!/^\d{6}$/.test(number)) return say(pairing, 'not-a-number')
  const request = pairing.requests.find(r => r.number === number)
  if (request?.status === 'waiting') return say(settle(pairing, request, { status: 'allowed', expiresAt: pairing.seenAt + ANSWER_WITHIN_MS }), 'allowed')
  const tries = pairing.tries + 1, left = TRIES_MOST - tries
  if (left <= 0) return say(atTime({ ...pairing, tries, window: 'too-many-tries' }, pairing.seenAt), 'too-many-tries')
  if (request?.status === 'expired') return say({ ...pairing, tries }, 'expired')
  return { pairing: { ...pairing, tries }, reply: { kind: 'wrong', left } }
}

function claim(pairing: Pairing, event: Extract<Event, { kind: 'claim' }>): Step {
  const hash = hashOf(event.secret)
  const [request] = pairing.requests.filter(r => sameHash(r.secretHash, hash))
  if (!request || request.status === 'paired') return say(pairing, 'unknown')
  if (request.status === 'waiting') return { pairing, reply: { kind: 'waiting', others: waitingIn(pairing).length > 1, expiresAt: request.expiresAt } }
  if (request.status !== 'allowed') return say(pairing, request.status)
  const token = event.random.hex(32)
  const devices = phoneDevices.add(event.devices, { id: event.random.hex(8), token, name: request.name }, pairing.seenAt)
  return { pairing: settle(pairing, request, { status: 'paired' }), reply: { kind: 'paired', token, devices } }
}

function shown(pairing: Pairing): Shown {
  if (pairing.window === 'too-many-tries') return 'too-many-tries'
  const waiting = waitingIn(pairing).length
  if (waiting) return waiting > 1 ? 'several-waiting' : 'waiting'
  const latest = pairing.requests.at(-1)?.status
  if (latest === 'allowed' || latest === 'paired') return 'allowed'
  if (pairing.window === 'closed') return 'closed'
  return latest === 'expired' || latest === 'refused' ? latest : 'no-phone'
}

function view(pairing: Pairing): Step {
  const waiting = waitingIn(pairing).map(({ id, name, login, expiresAt }) => ({ id, name, login, expiresAt }))
  return { pairing, reply: { kind: 'computer', state: shown(pairing), coming: pairing.requests.some(r => r.status === 'allowed'), triesLeft: Math.max(0, TRIES_MOST - pairing.tries), waiting } }
}

export function pairingStep(before: Pairing, event: Event, now: number): { pairing: Pairing; reply: Reply } {
  if (event.kind === 'open') return say({ ...CLOSED_PAIRING, window: 'open', openedAt: now, seenAt: now }, 'done')
  const pairing = atTime(before, now)
  switch (event.kind) {
    case 'close': return say(atTime({ ...pairing, window: 'closed' }, pairing.seenAt), 'done')
    case 'look': return view(pairing)
    case 'ask': return ask(pairing, event)
    case 'allow': return allow(pairing, event.typed)
    case 'refuse': {
      const request = pairing.requests.find(r => r.id === event.id && (r.status === 'waiting' || r.status === 'allowed'))
      return say(request ? settle(pairing, request, { status: 'refused' }) : pairing, 'done')
    }
    case 'claim': return claim(pairing, event)
  }
}
