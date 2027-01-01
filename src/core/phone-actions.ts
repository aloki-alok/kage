import { actionFields, type AppAction, type AppQuestion, type AppRoute, type TalkStep } from './app-contract.ts'

type Fields = NonNullable<ReturnType<typeof actionFields>>
type Allowed = Record<string, 'any' | readonly (string | boolean)[]>

const MESSAGE: Allowed = { sendId: 'any', key: 'any', text: 'any', files: 'any' }
const PAUSING = ['pause', 'resume'] as const

export const PHONE_ACTIONS: Record<AppAction, Allowed | 'computer'> = {
  tell: MESSAGE,
  discuss: MESSAGE,
  start: { text: 'any' },
  end: { key: 'any', cut: 'any' },
  verdict: { id: 'any', behavior: ['allow', 'deny'], always: [false] },
  inbox: { thread: 'any', when: 'any', what: 'any', action: ['answer', 'send', 'skip', 'reopen'], text: 'any' },
  away: { back: 'any', minutes: 'any', until: 'any', note: 'any' },
  job: { id: 'any', action: PAUSING },
  kagelet: { name: 'any', action: PAUSING },
  thread: { key: 'any', title: 'any', action: ['rename', 'pin', 'unpin', 'mute', 'unmute', 'archive', 'restore'] },
  'settings-save': { talkVoice: 'any', talkLanguage: 'any' },
  profile: 'computer',
  connect: 'computer',
  disconnect: 'computer',
  'whatsapp-link': 'computer',
  'connector-key': 'computer',
  'option-set': 'computer',
  'permission-remove': 'computer',
}

export const PHONE_QUESTIONS: Record<AppQuestion, boolean> = { board: true, health: true, spend: true, threads: true, waiting: true, jobs: true, connectors: true }

export const PHONE_TALK: Record<TalkStep, boolean> = { start: true, turn: true, news: true, end: true, sample: true, mark: true, check: false, voices: true, teach: true, forget: true, 'only-me': true, whose: true }

export const PHONE_ROUTES: Record<AppRoute['kind'], boolean> = {
  ping: true, ask: true, events: true, act: true, chat: true, search: true, cards: true, notes: true, kagelet: true, people: true, facts: false, permissions: false,
  alerts: true, settings: true, file: true, saved: true, upload: true, talk: true,
  refuse: false, run: false, mint: false, stop: false, open: false, oauth: false, phone: false,
}

const fits = (allowed: Allowed, fields: Fields) => Object.entries(fields).every(([name, value]) => {
  const rule = Object.hasOwn(allowed, name) ? allowed[name] : undefined
  return rule === 'any' || (rule !== undefined && rule.some(v => v === value))
})

function action(name: AppAction, body: unknown): ReturnType<typeof phoneMay> {
  const allowed = PHONE_ACTIONS[name]
  if (allowed === 'computer') return { ok: false }
  const fields = actionFields(name, body)
  return fields && fits(allowed, fields) ? { ok: true, fields } : { ok: false }
}

export function phoneMay(route: AppRoute, body?: unknown): { ok: true; fields?: Fields } | { ok: false } {
  if (!PHONE_ROUTES[route.kind]) return { ok: false }
  if (route.kind === 'act') return action(route.action, body)
  if (route.kind === 'ask') return { ok: PHONE_QUESTIONS[route.question] }
  return { ok: route.kind !== 'talk' || PHONE_TALK[route.step] }
}
