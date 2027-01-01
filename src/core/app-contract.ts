import { parseProfileEdit, parseSettingsPatch } from './app-settings.ts'
export { newOrders, type AppOrder } from './app-orders.ts'
import { isThreadVerb } from './thread-meta.ts'
import { TALK_HOST, TALK_VOICES } from './talk-options.ts'
import { OTHER_NAME, TEACH_LINES, type VoicesView, type Whose } from './owner-voice.ts'
import type { TalkAct, TalkEvent, TalkStep, VoiceStep } from './talk.ts'
export { TEACH_LINES, type VoicesView, type Whose }
export { isMacVoice, HINDI_AND_ENGLISH, TALK_DEFAULTS, TALK_VOICES, VOICE_NAMES, type TalkVoice } from './talk-options.ts'
export { cadence } from './cron.ts'
export { MODELS, optionRows, type OptionRow } from './app-options.ts'
export type { TalkAct, TalkEvent, TalkStep }
export { readBrief, type AskBrief } from './ask-brief.ts'
export { validName } from './gate.ts'
export { MAIN_CHAT, isSlackThreadKey } from './conversations.ts'
export { cardRequest } from './phone-alerts.ts'
export { clip, emojify, KEPT } from './emoji.ts'
export { newTitle, ownWords, plain, plainSlack, titled, titleOf } from './titles.ts'
export { NOTE_KINDS, noteSays, noticePlan, phonePlan } from './notify-plan.ts'
export type { Note, NoteKind, NoticeButton, NoticeEvent, NoticePlan } from './notify-plan.ts'
export const APP_PORT = 8798
export const APP_STREAMED = ['threads', 'waiting', 'jobs', 'connectors'] as const
export const MAX_ATTACHMENTS = 20
const APP_QUESTIONS = ['board', 'health', 'spend', ...APP_STREAMED] as const
export type AppQuestion = (typeof APP_QUESTIONS)[number]
const APP_ACTIONS = ['tell', 'discuss', 'end', 'start', 'verdict', 'kagelet', 'job', 'thread', 'settings-save', 'profile', 'away', 'connect', 'disconnect', 'whatsapp-link', 'inbox', 'connector-key', 'option-set', 'permission-remove'] as const
const APP_RUNS = ['start', 'stop', 'restart', 'update', 'check', 'tunnel', 'pair-chrome', 'tailscale', 'claude-status', 'claude-sign-in', 'claude-sign-in-cancel'] as const
export type AppRun = (typeof APP_RUNS)[number]
export type AppFix = { run: AppRun } | { url: string; label: string }
export type AppProblem = { say: string; tone: 'bad' | 'todo'; fix?: AppFix; details?: string }
export type AppReport = { ok: boolean; summary: string; fine: string[]; problems: AppProblem[] }
export type AppAction = (typeof APP_ACTIONS)[number]
const PHONE_VERBS = ['on', 'off', 'open', 'close', 'allow', 'deny', 'rename', 'remove'] as const
export type PhoneVerb = (typeof PHONE_VERBS)[number]
type PhonePairingState = 'closed' | 'too-many-tries' | 'no-phone' | 'waiting' | 'several-waiting' | 'allowed' | 'expired' | 'refused'
type PhoneAllowed = { kind: 'allowed' | 'expired' | 'too-many-tries' | 'window-closed' | 'not-a-number' } | { kind: 'wrong'; left: number }
export type TailscaleWait = 'off' | 'signed-out' | 'needs-approval' | 'unknown'
export type PhoneView = {
  on: boolean; wanted: boolean; address?: string; problem?: string; link?: string
  reason?: 'route-held' | 'no-tailscale-app' | 'moved'
  heldPort?: number
  tailscale?: TailscaleWait
  pairing: { state: PhonePairingState; coming: boolean; triesLeft: number; waiting: { id: string; name: string; login: string; expiresAt: number }[] }
  phones: { id: string; name: string; addedAt: number; seenAt: number; host?: string }[]
  answer?: PhoneAllowed
}
export const APP_COOKIE = 'kage_app'
export const APP_BRIDGE_MARK = 'kage-app-bridge'
export const RESTART_WAIT_MS = 20_000
export const OPEN_TOKEN_MS = 60_000
export const APP_SESSION_MS = 30 * 24 * 3_600_000

export type SavedFile = { name: string; type: string; ref?: string }
export type FileFacts = { size: number; width?: number; height?: number }
export const UPLOAD_MOST_BYTES = 25 * 1024 * 1024
export type ThreadLine = { who: string; text: string }

export type MessageHit = { id?: string; key: string; session: string; at: number; from: 'you' | 'kage'; who?: string; text: string }
export type MessageFound = { hits: MessageHit[]; more: boolean; partial?: true }
export const SEARCH_LEAST = 2
const SEARCH_MOST = 200

export type Permission = { id: string; what: string; tool?: string; who?: string; source: string; at?: number; config?: true }

export type ChatWhere = { channel?: string; thread?: string; place: string; link?: string }

export type ChatEntry =
  | { kind: 'asked'; at: number; text: string; who?: string; files?: SavedFile[]; before?: ThreadLine[]; where?: ChatWhere }
  | { kind: 'sent'; at: number; id: string; name: string; ref?: string }
  | { kind: 'note' | 'wake'; at: number; text: string }
  | { kind: 'reply'; at: number; id?: string; text: string }
  | { kind: 'step'; at: number; id: string; tool: string; title: string; detail: string }
  | { kind: 'result'; at: number; of: string; text: string; failed: boolean; images: number; shots?: string[] }

export type AppCard = { id: string; key: string; tool: string; preview: string; at: number; always: boolean; title: string; kind?: string; place?: string; held?: true }

export type AppRoute =
  | { kind: 'refuse'; status: 400 | 404 | 405 | 421; why: string }
  | { kind: 'ping' }
  | { kind: 'run'; run: AppRun } | { kind: 'mint' }
  | { kind: 'stop' }
  | { kind: 'open'; token: string }
  | { kind: 'ask'; question: AppQuestion }
  | { kind: 'events' }
  | { kind: 'act'; action: AppAction }
  | { kind: 'chat'; key: string; at?: ChatCursor }
  | { kind: 'cards' }
  | { kind: 'notes' }
  | { kind: 'search'; query: string }
  | { kind: 'permissions' }
  | { kind: 'kagelet'; name: string }
  | { kind: 'people' }
  | { kind: 'facts' }
  | { kind: 'settings' }
  | { kind: 'file'; path: string }
  | { kind: 'saved'; ref: string }
  | { kind: 'oauth'; reply: OAuthReply }
  | { kind: 'upload'; key: string }
  | { kind: 'talk'; step: TalkStep; params: URLSearchParams }
  | { kind: 'phone'; verb: PhoneVerb | 'look' }
  | { kind: 'alerts'; joins: boolean }

const refuse = (status: 400 | 404 | 405 | 421, why: string): AppRoute => ({ kind: 'refuse', status, why })
const wrongMethod = refuse(405, 'that method is not allowed here')

const loopbackHost = (host: string | undefined, port: number) => host === `127.0.0.1:${port}` || host === `localhost:${port}`
const isQuestion = (name: string): name is AppQuestion => (APP_QUESTIONS as readonly string[]).includes(name)
const isAction = (name: string): name is AppAction => (APP_ACTIONS as readonly string[]).includes(name)

const SEND_ID = /^[\w-]{1,64}$/

export function actionFields(action: AppAction, body: unknown): Record<string, string | number | boolean> | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const { key, text, cut, id, behavior, always, name, title, connector, action: verb, thread, when } = body as Record<string, unknown>
  switch (action) {
    case 'settings-save': { const patch = parseSettingsPatch(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'ownerKey'))); return typeof patch === 'string' ? undefined : patch }
    case 'profile': { const edit = parseProfileEdit(body); return typeof edit === 'string' ? undefined : edit }
    case 'away': {
      const { on, minutes, until, note: said } = body as Record<string, unknown>
      if (on === false) return { back: true }
      if (on !== true || (minutes !== undefined && typeof minutes !== 'number') || (until !== undefined && typeof until !== 'string') || (said !== undefined && typeof said !== 'string')) return undefined
      return { ...minutes !== undefined && { minutes }, ...until !== undefined && { until }, ...said !== undefined && { note: said } }
    }
    case 'kagelet': return typeof name === 'string' && (verb === 'run' || verb === 'pause' || verb === 'resume' || verb === 'archive' || verb === 'restore') ? { name, action: verb } : undefined
    case 'thread': return typeof key === 'string' && isThreadVerb(verb) && (title === undefined || typeof title === 'string') ? { key, action: verb, ...title !== undefined && { title } } : undefined
    case 'connect': {
      const { token } = body as { token?: unknown }
      if (typeof connector !== 'string' || !/^[a-z]{2,12}$/.test(connector)) return undefined
      return token === undefined ? { connector } : typeof token === 'string' && token.length >= 1 && token.length <= 4096 ? { connector, token } : undefined
    }
    case 'disconnect': return typeof connector === 'string' && /^[a-z]{2,12}$/.test(connector) ? { connector } : undefined
    case 'connector-key': {
      const { value } = body as { value?: unknown }
      return typeof connector === 'string' && /^[a-z]{2,12}$/.test(connector) && typeof key === 'string' && /^[\w.]{1,60}$/.test(key) && typeof value === 'string' && value.length >= 1 && value.length <= 4096 ? { connector, key, value } : undefined
    }
    case 'option-set': {
      const { value } = body as { value?: unknown }
      const plain = typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value.length <= 4096)
      return typeof key === 'string' && /^[\w.]{1,60}$/.test(key) && plain ? { key, value } : undefined
    }
    case 'permission-remove': return typeof id === 'string' && id.length > 0 && id.length <= 600 ? { id } : undefined
    case 'whatsapp-link': return (body as { opening?: unknown }).opening === true ? { opening: true } : {}
    case 'job': return typeof id === 'string' && (verb === 'pause' || verb === 'resume' || verb === 'run') ? { id, action: verb } : undefined
    case 'start': return typeof text === 'string' ? { text } : undefined
    case 'verdict': return typeof id === 'string' && (behavior === 'allow' || behavior === 'deny') && (always === undefined || typeof always === 'boolean') ? { id, behavior, always: always === true } : undefined
    case 'inbox': {
      const { what } = body as { what?: unknown }
      if (verb === 'answer') return typeof thread === 'string' && typeof when === 'string' && typeof text === 'string' && (what === undefined || typeof what === 'string') ? { thread, when, ...what !== undefined && { what }, action: verb, text } : undefined
      if (verb === 'reopen') return typeof thread === 'string' && typeof when === 'string' && typeof what === 'string' ? { thread, when, what, action: verb } : undefined
      return typeof thread === 'string' && typeof when === 'string' && (verb === 'send' || verb === 'skip') ? { thread, when, action: verb } : undefined
    }
    case 'discuss':
    case 'tell': {
      if (typeof key !== 'string' || typeof text !== 'string') return undefined
      const { refs, sendId } = body as { refs?: unknown; sendId?: unknown }
      if (sendId !== undefined && !(typeof sendId === 'string' && SEND_ID.test(sendId))) return undefined
      const said = { key, text, ...(sendId !== undefined && { sendId }) }
      if (refs === undefined) return said
      if (!Array.isArray(refs) || refs.length > MAX_ATTACHMENTS || refs.some(r => typeof r !== 'string' || !SAVED_REF.test(r))) return undefined
      return { ...said, ...(refs.length && { files: (refs as string[]).join(',') }) }
    }
    case 'end': return typeof key === 'string' && (cut === undefined || typeof cut === 'boolean') ? { key, cut: cut === true } : undefined
  }
}

export type ComputerFacts = { freeBytes?: number; totalBytes?: number; upDays?: number }
export type OAuthReply = { state?: string; code?: string; error?: string }
export type ChatCursor = { after: number } | { before: number; session?: string } | { tail: string }
export function chatCursor({ after, before, tail, session }: { after?: unknown; before?: unknown; tail?: unknown; session?: unknown }): ChatCursor | undefined {
  if (typeof after === 'number') return { after }
  if (typeof before === 'number') return { before, ...typeof session === 'string' && { session } }
  return typeof tail === 'string' ? { tail } : undefined
}

const SESSION_ID = /^[\w-]{1,80}$/

function chatRoute(params: URLSearchParams): AppRoute {
  const key = params.get('key'), after = params.get('after'), before = params.get('before'), session = params.get('session')
  if (!key) return refuse(400, 'say which chat to read')
  if (session !== null && !SESSION_ID.test(session)) return refuse(400, 'that session name is not one the hub hands out')
  if (after === null && before === null && session === null) return { kind: 'chat', key }
  if (session !== null && before === null && after === null) return { kind: 'chat', key, at: { tail: session } }
  const count = after ?? before ?? ''
  if (after !== null && before !== null || after !== null && session !== null || !/^\d{1,15}$/.test(count)) return refuse(400, 'give one byte count, after or before')
  return { kind: 'chat', key, at: after !== null ? { after: Number(count) } : { before: Number(count), ...(session && { session }) } }
}

const OAUTH_FIELD_MOST = 2048
const OAUTH_FIELDS = ['state', 'code', 'error'] as const

function oauthRoute(params: URLSearchParams): AppRoute {
  const reply: OAuthReply = {}
  for (const field of OAUTH_FIELDS) {
    const value = params.get(field)
    if (value === null) continue
    if (value.length > OAUTH_FIELD_MOST) return refuse(400, 'that sign-in reply is too long')
    reply[field] = value
  }
  return { kind: 'oauth', reply }
}

function phoneRoute(method: string, pathname: string): AppRoute {
  if (pathname === '/api/phone') return method === 'GET' ? { kind: 'phone', verb: 'look' } : wrongMethod
  const verb = PHONE_VERBS.find(v => pathname === `/api/phone/${v}`)
  if (method !== 'POST') return wrongMethod
  return verb ? { kind: 'phone', verb } : refuse(404, 'the app may not do that')
}

const SAVED_REF = /^[\w-][\w.-]*\/[\w-][\w. -]*$/
const savedRoute = (ref: string | null): AppRoute => ref && SAVED_REF.test(ref) ? { kind: 'saved', ref } : refuse(400, 'name one saved file as its thread folder and file name')

const TALK_ID = /^[\w-]{8,64}$/
const TALK_CUT = /^(early|\d{1,3})?$/
const VOICE_STEPS: Record<VoiceStep, (params: URLSearchParams) => string | undefined> = {
  voices: () => undefined,
  whose: () => undefined,
  teach: p => p.has('name') && !OTHER_NAME.test(p.get('name')!) ? 'give a name of 1 to 40 characters' : undefined,
  forget: p => p.has('name') && !OTHER_NAME.test(p.get('name')!) ? 'say whose voice to forget' : undefined,
  'only-me': p => /^[01]$/.test(p.get('on') ?? '') ? undefined : 'say on or off',
}
export const isVoiceStep = (step: string): step is VoiceStep => Object.hasOwn(VOICE_STEPS, step)

function talkRoute(step: string, params: URLSearchParams): AppRoute {
  if (isVoiceStep(step)) { const why = VOICE_STEPS[step](params); return why ? refuse(400, why) : { kind: 'talk', step, params } }
  if (step !== 'start' && step !== 'turn' && step !== 'news' && step !== 'end' && step !== 'check' && step !== 'sample' && step !== 'mark') return refuse(404, 'the app may not do that')
  if (step === 'check') return TALK_HOST.test(params.get('host') ?? '') ? { kind: 'talk', step, params } : refuse(400, 'say which computer to check')
  if (step === 'sample') return TALK_VOICES.some(v => v === params.get('voice')) ? { kind: 'talk', step, params } : refuse(400, 'say which voice to hear')
  if (step === 'start' && !params.get('key')) return refuse(400, 'say which chat to talk in')
  if (!TALK_ID.test(params.get('talk') ?? '')) return refuse(400, 'say which talk this is')
  if (step === 'mark' && !(/^(played|silent|no-answer|mic-lost)$/.test(params.get('what') ?? '') && /^\d{1,6}$/.test(params.get('ms') ?? ''))) return refuse(400, 'say what happened on the page, and after how long')
  if (!TALK_CUT.test(params.get('cut') ?? '')) return refuse(400, 'cut is early or a sentence number')
  return { kind: 'talk', step, params }
}

function staticPath(pathname: string): AppRoute {
  let decoded: string
  try { decoded = decodeURIComponent(pathname) } catch { return refuse(400, 'that path is not valid') }
  const parts = decoded.split('/').filter(Boolean)
  if (parts.some(p => p.startsWith('.') || /[\\\0]/.test(p))) return refuse(404, 'no such file')
  const last = parts.at(-1)
  return { kind: 'file', path: !last || !last.includes('.') ? 'index.html' : parts.join('/') }
}

function searchRoute(params: URLSearchParams): AppRoute {
  const query = (params.get('q') ?? '').trim()
  return query.length >= SEARCH_LEAST && query.length <= SEARCH_MOST ? { kind: 'search', query } : refuse(400, `search for ${SEARCH_LEAST} to ${SEARCH_MOST} characters`)
}

export function appRoute(method: string, url: string, host: string | undefined, port: number): AppRoute {
  if (!loopbackHost(host, port)) return refuse(421, 'only this computer may open the app')
  const parsed = URL.parse(url, 'http://app.invalid')
  if (!parsed) return refuse(400, 'that path is not valid')
  const { pathname, searchParams } = parsed
  const post = method === 'POST', get = method === 'GET'
  if (pathname === '/mint') return post ? { kind: 'mint' } : wrongMethod
  if (pathname === '/stop') return post ? { kind: 'stop' } : wrongMethod
  if (pathname === '/open') return get ? { kind: 'open', token: searchParams.get('t') ?? '' } : wrongMethod
  if (pathname === '/oauth/callback') return get ? oauthRoute(searchParams) : wrongMethod
  if (pathname === '/api/ping') return get ? { kind: 'ping' } : wrongMethod
  if (pathname === '/api/events') return get ? { kind: 'events' } : wrongMethod
  if (pathname === '/api/chat') return get ? chatRoute(searchParams) : wrongMethod
  if (pathname === '/api/search') return get ? searchRoute(searchParams) : wrongMethod
  if (pathname === '/api/permissions') return get ? { kind: 'permissions' } : wrongMethod
  if (pathname === '/api/cards') return get ? { kind: 'cards' } : wrongMethod
  if (pathname === '/api/notes') return get ? { kind: 'notes' } : wrongMethod
  if (pathname === '/api/settings') return get ? { kind: 'settings' } : post ? { kind: 'act', action: 'settings-save' } : wrongMethod
  if (pathname === '/api/people') return get ? { kind: 'people' } : wrongMethod
  if (pathname === '/api/facts') return get ? { kind: 'facts' } : wrongMethod
  if (pathname === '/api/file') return get ? savedRoute(searchParams.get('ref')) : wrongMethod
  if (pathname === '/api/upload') return !post ? wrongMethod : searchParams.get('key') ? { kind: 'upload', key: searchParams.get('key')! } : refuse(400, 'say which chat the file is for')
  if (pathname === '/api/kagelet') return !get ? wrongMethod : searchParams.get('name') ? { kind: 'kagelet', name: searchParams.get('name')! } : refuse(400, 'say which kagelet')
  if (pathname === '/api/phone' || pathname.startsWith('/api/phone/')) return phoneRoute(method, pathname)
  if (pathname === '/api/alerts') return get || post ? { kind: 'alerts', joins: post } : wrongMethod
  if (pathname.startsWith('/api/talk/')) return post ? talkRoute(pathname.slice('/api/talk/'.length), searchParams) : wrongMethod
  if (pathname.startsWith('/api/run/')) {
    const run = APP_RUNS.find(r => r === pathname.slice('/api/run/'.length))
    return !post ? wrongMethod : run ? { kind: 'run', run } : refuse(404, 'the app may not run that')
  }
  if (pathname.startsWith('/api/act/')) {
    const name = pathname.slice('/api/act/'.length)
    if (!post) return wrongMethod
    return isAction(name) ? { kind: 'act', action: name } : refuse(404, 'the app may not do that')
  }
  if (pathname.startsWith('/api/')) {
    const name = pathname.slice('/api/'.length)
    if (!get) return wrongMethod
    return isQuestion(name) ? { kind: 'ask', question: name } : refuse(404, 'the app may not ask that')
  }
  return get || method === 'HEAD' ? staticPath(pathname) : wrongMethod
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2', wasm: 'application/wasm',
}
export const contentType = (path: string) => TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream'

export const cookieValue = (header: string | undefined, name: string) =>
  header?.split(';').map(c => c.trim()).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1)
