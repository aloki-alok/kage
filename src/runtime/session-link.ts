import { agentAsks, type AgentHands } from '../core/coding-agents.ts'
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import type { connectorRows } from '../core/connect.ts'
import type { AppOrder } from '../core/app-orders.ts'
import { MAX_ATTACHMENTS, chatCursor, type AppCard, type ChatCursor } from '../core/app-contract.ts'
import type { ChatPage } from './chat-page.ts'
import type { OwnerNote } from './owner-notes.ts'
import type { KageletInfo } from './app-details.ts'
import type { ProbeArg } from './probe-jobs.ts'
import { dirname, join } from 'node:path'
import type { handledRows } from '../core/handled.ts'
import type { waitingRows } from '../core/ledgers.ts'
import type { LimitCounts, scheduleRows, threadRows } from '../core/board.ts'
import type { ThreadAnswer } from './thread-meta.ts'
import { OWNER_KAGELET_ACTIONS, type PanelAction } from '../core/kagelets/view.ts'
import type { KageletRow } from '../core/kagelets/kagelet.ts'
import type { Dispatcher } from '../core/sessions.ts'
import type { Task } from '../core/task.ts'
import type { Reloaded } from '../core/settings.ts'
import { isJobLane } from '../core/conversations.ts'
import { log } from './log.ts'
import { linkToken, readToken, sameSecret } from './owner-key.ts'
import { inboxActOf, type InboxAct } from '../core/inbox.ts'
import type { ChannelReply, FromSession, ToSession } from './protocol.ts'
import type { Updated } from './self-update.ts'
import { awayCommand, type AfkCommand } from '../core/afk.ts'
import type { scheduler } from './scheduler.ts'
import type { permissionHub } from './permissions.ts'

const REPLY_PREFIX: Record<ChannelReply['type'], string> = { mail: 'mail:', wa: 'wa:', voice: 'voice:', sms: 'sms:', gh: 'gh:', ghtag: '' }
type Reply = (key: string, text: string, read?: Task[]) => void
type Replies = Record<Exclude<ChannelReply['type'], 'ghtag'>, Reply> & { ghtag?: Reply }
const isReplyType = (t: unknown): t is ChannelReply['type'] => typeof t === 'string' && Object.hasOwn(REPLY_PREFIX, t)

export function routeReply(key: string, m: ChannelReply, o: Replies, read?: Task[]) {
  if (key.startsWith(REPLY_PREFIX[m.type])) o[m.type]?.(key, m.text, read)
}

const holdFile = (dir: string, key: string) => join(dir, 'held', encodeURIComponent(key))
const holderOf = (dir: string, key: string) => { try { return Number(readFileSync(holdFile(dir, key), 'utf8')) } catch { return 0 } }
const alive = (pid: number) => {
  if (!(pid > 0)) return false
  try { process.kill(pid, 0); return true } catch (e) { return (e as { code?: string }).code === 'EPERM' }
}
const heldKeys = (dir: string) => { try { return readdirSync(join(dir, 'held')).map(decodeURIComponent) } catch { return [] } }

export function restoreHolds(dir: string, d: Dispatcher<ToSession>) {
  for (const key of heldKeys(dir)) {
    if (alive(holderOf(dir, key)) && 'id' in d.hold(key)) continue
    rmSync(holdFile(dir, key), { force: true })
  }
}

type Options = Replies & {
  ownerKey: string
  watched?: () => void
  note?: (text: string) => void
  failed: (m: ToSession) => void
  schedules: Pick<ReturnType<typeof scheduler>, 'add' | 'remove'>
  callCode?: () => string
  tell?: (key: string, text: string, where: 'app' | 'terminal', files?: string[], more?: { onComputer?: true }) => { ok: true; key?: string; held?: true } | { refused: string }
  start?: (text: string, quote?: string, onComputer?: true, where?: 'terminal') => { ok: true; key: string } | { refused: string }
  agents?: AgentHands
  say?: (text: string, at?: { channel: string; thread_ts: string }) => Promise<{ ok: true; channel: string; ts: string } | { refused: string }>
  relay?: (action: string, key?: string) => { ok: true; keys: string[] } | { refused: string }
  trust?: (action: string, id: string) => { ok: true; text: string } | { refused: string }
  reload?: () => Reloaded
  paused?: () => { until: number; held: number } | undefined
  limitCounts?: () => LimitCounts
  quiesce?: () => { key: string; why: string }[]
  health?: () => string[]
  healthRows?: () => object[]
  runner?: () => object
  threads?: () => ReturnType<typeof threadRows>
  orders?: () => AppOrder[]
  waiting?: () => ReturnType<typeof waitingRows>
  handled?: () => ReturnType<typeof handledRows>
  jobRows?: () => { jobs: ReturnType<typeof scheduleRows>; kagelets: KageletRow[]; archivedKagelets?: KageletRow[] }
  connectors?: () => (Omit<ReturnType<typeof connectorRows>[number], 'name'> & { name: string })[]
  chat?: (key: string, at?: ChatCursor) => ({ session: string } & ChatPage) | { refused: string }
  cards?: () => AppCard[]; unfinished?: () => string[]
  notes?: () => OwnerNote[]
  kageletInfo?: (name: string) => KageletInfo | { refused: string }
  spend?: () => { today: number; turns: number; average?: number }
  people?: () => Record<string, string>
  verdict?: (id: string, behavior: 'allow' | 'deny', always?: true, onComputer?: true) => boolean
  search?: (query: string, gone: AbortSignal) => Promise<object>
  permissions?: Pick<ReturnType<typeof permissionHub>, 'list' | 'remove'>
  inboxAct?: (c: InboxAct, quote?: string, onComputer?: true) => Promise<{ text: string } | { refused: string }>
  end?: (key: string, cut: boolean) => string
  kagelet?: (action: PanelAction, name: string) => Promise<string | { text: string } | { refused: string }>
  away?: (c: AfkCommand) => Promise<string>
  update?: (stable: boolean) => Promise<Updated>
  jobs?: (m: unknown) => { text: string } | { refused: string }
  thread?: (m: Msg) => ThreadAnswer
  settings?: { read: () => object; save: (body: unknown) => object; profile: (body: unknown) => object }
  connect?: ConnectHandlers
  optionSet?: (key: string, value: unknown) => Promise<object>
  connectorKey?: (connector: string, key: string, value: string) => Promise<{ ok: true; text: string } | { refused: string }>
  whatsappLink?: (opening: boolean) => Promise<object>
}
type ConnectHandlers = {
  start: (connector: unknown, redirect: unknown, token?: unknown) => ({ url: string } | { unsupported: string } | { refused: string }) | Promise<{ url: string } | { unsupported: string } | { refused: string }>
  finish: (reply: { state?: string; code?: string; error?: string }) => Promise<object>
  off: (connector: string) => { text: string } | { refused: string }
}
type Link = { d: Dispatcher<ToSession>; o: Options; dir: string; owned: Set<string>; sends: Map<string, object> }
type Conn = { sock: Socket; key: string; held: string; send: (m: ToSession) => void }
type Msg = Partial<FromSession> & { behavior?: unknown; always?: unknown; key?: unknown; after?: unknown; before?: unknown; tail?: unknown; session?: unknown; id?: unknown; text?: unknown; pid?: unknown; name?: unknown; title?: unknown; action?: unknown; ownerKey?: unknown; readToken?: unknown; watching?: unknown; linkToken?: unknown; connector?: unknown; opening?: unknown; query?: unknown; redirect?: unknown; state?: unknown; code?: unknown; error?: unknown; thread?: unknown; when?: unknown }

export function listenForSessions(path: string, d: Dispatcher<ToSession>, o: Options) {
  try { unlinkSync(path) } catch {}
  const l: Link = { d, o, dir: dirname(path), owned: new Set(), sends: new Map() }
  setInterval(() => {
    for (const key of heldKeys(l.dir)) if (!l.owned.has(key) && !alive(holderOf(l.dir, key))) free(l, key)
  }, 5000).unref()
  const server = createServer(sock => {
    const c: Conn = { sock, key: '', held: '', send: m => sock.write(JSON.stringify(m) + '\n') }
    let buf = ''
    sock.on('data', chunk => {
      buf += chunk
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let m: Msg
        try { m = JSON.parse(line) } catch { continue }
        if (!m || typeof m !== 'object') continue
        if (!c.key && !c.held && Object.hasOwn(COMMANDS, String(m.type))) command(l, c, m)
        else if (c.key) fromSession(l, c, m)
      }
    })
    sock.on('close', () => {
      if (c.key) d.disconnect(c.key, c.send)
      if (c.held) { l.owned.delete(c.held); free(l, c.held) }
    })
    sock.on('error', () => {})
  })
  server.listen(path, () => chmodSync(path, 0o600))
  return server
}

function free({ d, o, dir }: Link, key: string) {
  rmSync(holdFile(dir, key), { force: true })
  d.release(key, Date.now()).forEach(o.failed)
}

const ENVELOPE = ['type', 'via', 'ownerKey', 'readToken', 'watching', 'linkToken']
const fieldsOf = (m: Msg) => Object.fromEntries(Object.entries(m).filter(([k]) => !ENVELOPE.includes(k)))
const answer = (c: Conn, type: string, r: object) => c.sock.write(JSON.stringify({ type, ...r }) + '\n')

type Command = { from: 'owner' | 'read' | 'update' | 'session'; run: (l: Link, c: Conn, m: Msg) => void }
const owner = (run: Command['run']): Command => ({ from: 'owner', run })
const read = (run: Command['run']): Command => ({ from: 'read', run })
const update = (run: Command['run']): Command => ({ from: 'update', run })
const session = (run: Command['run']): Command => ({ from: 'session', run })
const OWNER_ONLY = "this needs the owner key, which only the kage command in the owner's own terminal sends"
const OWNER_THREADS = "kage status works in the owner's threads and terminal"
const UPDATE_THREADS = "kage update works in the owner's threads and terminal"
const GATES: Record<Command['from'], { admits: (l: Link, m: Msg) => boolean; refuse: (c: Conn, type: string) => void }> = {
  owner: { admits: ({ o }, m) => sameSecret(m.ownerKey, o.ownerKey), refuse: (c, type) => answer(c, type, { refused: OWNER_ONLY }) },
  read: { admits: ({ o }, m) => sameSecret(m.ownerKey, o.ownerKey) || sameSecret(m.readToken, readToken(o.ownerKey)), refuse: (c, type) => answer(c, type, { refused: OWNER_THREADS }) },
  update: { admits: ({ o }, m) => sameSecret(m.ownerKey, o.ownerKey) || sameSecret(m.readToken, readToken(o.ownerKey)), refuse: (c, type) => answer(c, type, { refused: UPDATE_THREADS }) },
  session: { admits: ({ o }, m) => typeof m.key === 'string' && sameSecret(m.linkToken, linkToken(o.ownerKey, m.key)), refuse: c => c.sock.destroy() },
}

function command(l: Link, c: Conn, m: Msg) {
  const type = String(m.type), { from, run } = COMMANDS[type]!
  if (GATES[from].admits(l, m)) {
    if (m.watching === true) l.o.watched?.()
    return run(l, c, m)
  }
  if (type !== 'board' || m.ownerKey || m.readToken) log('socket refused', from, type)
  GATES[from].refuse(c, type)
}

const SENDS_KEPT = 200
const typedHere = (m: Msg): true | undefined => (m as { onComputer?: unknown }).onComputer === true || undefined

const tell = owner(({ o, sends }, c, m) => {
  if (typeof m.key !== 'string' || typeof m.text !== 'string') return
  const action = m.type === 'discuss' ? 'discuss' : 'tell'
  const { files: rawFiles, via, sendId } = m as { files?: unknown; via?: unknown; sendId?: unknown }
  const before = typeof sendId === 'string' ? sends.get(sendId) : undefined
  if (before) return answer(c, action, before)
  const files = typeof rawFiles === 'string' ? rawFiles.split(',').filter(f => /^[\w-][\w.-]*\/[\w-][\w. -]*$/.test(f)).slice(0, MAX_ATTACHMENTS) : undefined
  if (!m.text.trim() && !files?.length) return answer(c, action, { refused: 'empty message' })
  const where = action === 'discuss' || via === 'app' ? 'app' : 'terminal'
  const said = o.tell?.(m.key, m.text.trim(), where, files, { ...typedHere(m) && { onComputer: true } }) ?? { refused: 'this hub cannot take messages' }
  if (typeof sendId === 'string' && 'ok' in said) {
    sends.set(sendId, said)
    if (sends.size > SENDS_KEPT) sends.delete(sends.keys().next().value!)
  }
  answer(c, action, said)
})

const COMMANDS: Record<string, Command> = {
  hold: owner((l, c, m) => { if (typeof m.key === 'string') hold(l, c, m.key, typeof m.pid === 'number' ? m.pid : 0) }),
  board: read(({ d, o }, c) => {
    const paused = o.paused?.()
    const limitCounts = o.limitCounts?.()
    answer(c, 'board', { ...d.status(Date.now()), ...(paused && { paused }), ...(limitCounts && { limitCounts }) })
  }),
  health: read(({ o }, c) => answer(c, 'health', { lines: o.health?.() ?? [], rows: o.healthRows?.() ?? [], ...o.runner && { runner: o.runner() }, ...o.paused?.() && { paused: o.paused() } })),
  threads: read(({ o }, c) => answer(c, 'threads', { rows: o.threads?.() ?? [], ...o.orders && { orders: o.orders() } })),
  waiting: read(({ o }, c) => answer(c, 'waiting', { rows: o.waiting?.() ?? [], handled: o.handled?.() ?? [] })),
  jobs: read(({ o }, c) => answer(c, 'jobs', o.jobRows?.() ?? { jobs: [], kagelets: [] })),
  connectors: read(({ o }, c) => answer(c, 'connectors', { rows: o.connectors?.() ?? [] })),
  chat: owner(({ o }, c, m) => answer(c, 'chat', typeof m.key !== 'string' ? { refused: 'say which chat to read' }
    : o.chat?.(m.key, chatCursor(m)) ?? { refused: 'this hub cannot show chats' })),
  search: owner(({ o }, c, m) => {
    const gone = new AbortController()
    c.sock.once('close', () => gone.abort())
    void (o.search && typeof m.query === 'string' ? o.search(m.query, gone.signal) : Promise.resolve({ refused: 'this hub cannot search' })).then(r => answer(c, 'search', r), () => answer(c, 'search', { refused: 'Kage could not search your chats.' }))
  }),
  permissions: owner(({ o }, c) => answer(c, 'permissions', o.permissions ? { rows: o.permissions.list() } : { refused: 'this hub cannot list permissions' })),
  'permission-remove': owner(({ o }, c, m) => void (o.permissions && typeof m.id === 'string' ? o.permissions.remove(m.id) : Promise.resolve({ ok: false as const, why: 'say which permission to remove' })).then(r => answer(c, 'permission-remove', r.ok ? { text: 'removed' } : { refused: r.why }), () => answer(c, 'permission-remove', { refused: 'Kage could not remove it.' }))),
  cards: owner(({ o }, c) => answer(c, 'cards', { rows: o.cards?.() ?? [], ...o.unfinished && { unfinished: o.unfinished() } })),
  notes: owner(({ o }, c) => answer(c, 'notes', { rows: o.notes?.() ?? [] })),
  kageletInfo: owner(({ o }, c, m) => answer(c, 'kageletInfo', typeof m.name !== 'string' ? { refused: 'say which kagelet' } : o.kageletInfo?.(m.name) ?? { refused: 'this hub cannot show kagelets' })),
  spend: read(({ o }, c) => answer(c, 'spend', o.spend?.() ?? { today: 0, turns: 0 })),
  people: owner(({ o }, c) => answer(c, 'people', { names: o.people?.() ?? {} })),
  verdict: owner(({ o }, c, m) => answer(c, 'verdict', typeof m.id !== 'string' || !['allow', 'deny'].includes(m.behavior as string) ? { refused: 'answer allow or deny' }
    : !o.verdict ? { refused: 'this hub cannot answer cards' } : o.verdict(m.id, m.behavior as 'allow' | 'deny', m.always === true || undefined, typedHere(m)) ? { ok: true } : { refused: 'that card is already answered or gone' })),
  inbox: owner(async ({ o }, c, m) => {
    const act = inboxActOf({ ...m })
    answer(c, 'inbox', !act ? { refused: 'say which item, and send or skip' } : await o.inboxAct?.(act, undefined, typedHere(m)) ?? { refused: 'this hub cannot work the inbox' })
  }),
  update: update(({ o }, c, m) => {
    if (!o.update) return answer(c, 'update', { refused: 'this hub cannot update itself' })
    void o.update((m as { stable?: unknown }).stable === true).then(r => answer(c, 'update', r), (e: Error) => answer(c, 'update', { refused: e.message }))
  }),
  end: owner(({ o }, c, m) => { if (o.end && typeof m.key === 'string') answer(c, 'end', { text: o.end(m.key, (m as { cut?: unknown }).cut === true) }) }),
  quiesce: owner(({ o }, c) => { if (o.quiesce) answer(c, 'quiesce', { waiting: o.quiesce() }) }),
  reload: owner(({ o }, c) => answer(c, 'reload', o.reload?.() ?? { refused: 'this hub cannot reload' })),
  callcode: owner(({ o }, c) => {
    const code = o.callCode?.()
    answer(c, 'callcode', code ? { code } : { refused: 'voice is off' })
  }),
  tell,
  discuss: tell,
  start: owner(({ o }, c, m) => {
    if (typeof m.text !== 'string') return
    answer(c, 'start', !m.text.trim() ? { refused: 'empty message' } : o.start?.(m.text, undefined, typedHere(m), (m as { via?: unknown }).via === 'terminal' ? 'terminal' : undefined) ?? { refused: 'this hub cannot start chats' })
  }),
  agent: owner(({ o }, c, m) => answer(c, 'agent', agentAsks(o.agents, m))),
  thread: owner(({ o }, c, m) => answer(c, 'thread', o.thread ? o.thread(m) : { refused: 'this hub cannot change threads' })),
  settings: owner(({ o }, c) => answer(c, 'settings', o.settings ? o.settings.read() : { refused: 'this hub cannot show settings' })),
  'settings-save': owner(({ o }, c, m) => answer(c, 'settings-save', o.settings ? o.settings.save(fieldsOf(m)) : { refused: 'this hub cannot change settings' })),
  profile: owner(({ o }, c, m) => answer(c, 'profile', o.settings ? o.settings.profile(fieldsOf(m)) : { refused: 'this hub cannot change the owner profile' })),
  connect: owner(async ({ o }, c, m) => answer(c, 'connect', o.connect ? await o.connect.start(m.connector, m.redirect, (m as { token?: unknown }).token) : { refused: 'this hub cannot connect accounts' })),
  disconnect: owner(({ o }, c, m) => answer(c, 'disconnect', o.connect && typeof m.connector === 'string' ? o.connect.off(m.connector) : { refused: 'this hub cannot disconnect accounts' })),
  'connector-key': owner(async ({ o }, c, m) => {
    const value = (m as { value?: unknown }).value
    answer(c, 'connector-key', typeof m.connector === 'string' && typeof m.key === 'string' && typeof value === 'string' ? await o.connectorKey?.(m.connector, m.key, value) ?? { refused: 'this hub cannot take keys' } : { refused: 'say which connector, field and key to save' })
  }),
  'option-set': owner(async ({ o }, c, m) => answer(c, 'option-set', typeof m.key === 'string' ? await o.optionSet?.(m.key, (m as { value?: unknown }).value) ?? { refused: 'this hub cannot change that setting' } : { refused: 'say which setting to change' })),
  'whatsapp-link': owner(({ o }, c, m) => void (o.whatsappLink ? o.whatsappLink(m.opening === true) : Promise.resolve({ refused: 'WhatsApp is not set up on this hub.' })).then(r => answer(c, 'whatsapp-link', r), () => answer(c, 'whatsapp-link', { refused: 'Kage could not reach the WhatsApp bridge.' }))),
  oauth: owner(({ o }, c, m) => void (o.connect ? o.connect.finish({ ...typeof m.state === 'string' && { state: m.state }, ...typeof m.code === 'string' && { code: m.code }, ...typeof m.error === 'string' && { error: m.error } }) : Promise.resolve({ refused: 'this hub cannot connect accounts' })).then(r => answer(c, 'oauth', r), () => answer(c, 'oauth', { refused: 'Kage could not finish this sign-in.' }))),
  job: owner(({ o }, c, m) => answer(c, 'job', o.jobs ? o.jobs(m) : { refused: 'this hub cannot change jobs from the terminal' })),
  away: owner((l, c, m) => away(l, c, m as { back?: unknown; until?: unknown; minutes?: unknown; note?: unknown })),
  say: owner((l, c, m) => { if (typeof m.text === 'string') say(l, c, m.text, m as { channel?: unknown; thread_ts?: unknown }) }),
  relay: owner(({ o }, c, m) => answer(c, 'relay', typeof m.action === 'string' && ['allow', 'deny', 'list'].includes(m.action) ? o.relay?.(m.action, typeof m.key === 'string' ? m.key : undefined) ?? { refused: 'this hub has no relay' } : { refused: 'use allow, deny or list' })),
  trust: owner(({ o }, c, m) => answer(c, 'trust', typeof m.action === 'string' && typeof m.id === 'string' ? o.trust?.(m.action, m.id) ?? { refused: 'this hub has no trust record' } : { refused: 'use add or revoke with an id' })),
  kagelet: owner((l, c, m) => { if (typeof m.name === 'string') kagelet(l, c, m.name, m.action as PanelAction) }),
  stop: owner(({ d }, c, m) => { if (typeof m.key === 'string') answer(c, 'stop', d.stop(m.key, Date.now())) }),
  hello: session(({ d }, c, m) => {
    if (typeof m.key !== 'string') return
    if (d.connect(m.key, c.send)) c.key = m.key
    else c.sock.destroy()
  }),
}

function hold({ d, dir, owned }: Link, c: Conn, key: string, pid: number) {
  let r = d.hold(key)
  if ('refused' in r && r.refused === 'held' && !owned.has(key) && alive(pid) && holderOf(dir, key) === pid) r = { id: d.saved()[key]! }
  if ('id' in r) {
    c.held = key
    owned.add(key)
    mkdirSync(join(dir, 'held'), { recursive: true, mode: 0o700 })
    writeFileSync(holdFile(dir, key), String(pid), { mode: 0o600 })
  }
  answer(c, 'hold', r)
}

function say({ o }: Link, c: Conn, said: string, at: { channel?: unknown; thread_ts?: unknown }) {
  const reply = (r: object) => answer(c, 'say', r)
  const text = said.trim()
  if (!text) reply({ refused: 'empty message' })
  else if (typeof at.channel === 'string' !== (typeof at.thread_ts === 'string')) reply({ refused: 'a reply needs both channel and thread_ts' })
  else if (!o.say) reply({ refused: 'this hub cannot post' })
  else void o.say(text, typeof at.channel === 'string' ? { channel: at.channel, thread_ts: at.thread_ts as string } : undefined).then(reply)
}

function away({ o }: Link, c: Conn, m: { back?: unknown; until?: unknown; minutes?: unknown; note?: unknown }) {
  const reply = (r: { text: string } | { refused: string }) => answer(c, 'away', r)
  if (!o.away) return reply({ refused: 'AFK mode is off here (afk.on is false)' })
  if (m.back !== undefined && m.back !== true) return reply({ refused: 'back is true or left out' })
  const command = m.back === true ? { kind: 'back' as const } : awayCommand({
    ...typeof m.until === 'string' && { until: m.until }, ...typeof m.minutes === 'number' && { minutes: m.minutes }, ...typeof m.note === 'string' && { note: m.note },
  })
  if (typeof command === 'string') return reply({ refused: command })
  void o.away(command).then(text => reply({ text }), (e: Error) => reply({ refused: e.message }))
}

function kagelet({ o }: Link, c: Conn, name: string, action: PanelAction) {
  const reply = (r: { text: string } | { refused: string }) => answer(c, 'kagelet', r)
  if (!OWNER_KAGELET_ACTIONS.includes(action)) reply({ refused: `kage top runs, pauses, resumes, archives, restores or removes a kagelet, revokes the standing approval, or lifts deny holds, not ${String(action)}` })
  else if (!o.kagelet) reply({ refused: 'this hub cannot act on kagelets' })
  else void o.kagelet(action, name).then(r => reply(typeof r === 'string' ? { text: r } : r), (e: Error) => reply({ refused: e.message }))
}

function fromSession({ d, o }: Link, { key }: Conn, m: Msg) {
  if (m.type === 'permission' && typeof m.id === 'string') {
    d.permission(key, m.id)
  } else if (m.type === 'note' && typeof m.text === 'string') {
    o.note?.(m.text)
  } else if (isReplyType(m.type) && typeof m.text === 'string') {
    routeReply(key, { type: m.type, text: m.text }, o)
  } else if (m.type === 'schedule') {
    const j = m as Partial<{ id: string; cron: string; prompt: string; recurring: boolean; lane: boolean; model: string; probe: ProbeArg; shadow: { of: string; live: string } }>
    if (typeof j.id === 'string' && typeof j.cron === 'string' && typeof j.prompt === 'string') {
      const no = o.schedules.add(key, { id: j.id, cron: j.cron, prompt: j.prompt, recurring: j.recurring !== false, ...(typeof j.lane === 'boolean' && { lane: j.lane }), ...(typeof j.model === 'string' && { model: j.model }), ...(j.probe && { probe: j.probe }), ...(typeof j.shadow?.of === 'string' && typeof j.shadow.live === 'string' && { shadow: { of: j.shadow.of, live: j.shadow.live } }) }, Date.now())
      if (no) log('schedule refused', key, no)
    }
  } else if (m.type === 'unschedule' && typeof m.id === 'string') {
    if (isJobLane(key)) log('unschedule refused in a job lane', key); else o.schedules.remove(key, m.id)
  }
}
