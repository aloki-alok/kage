import { spawn } from 'node:child_process'
import { asData, fakeSlack, install, preloadOf } from './owner-channel-hub.ts'
import { until } from './local-hub.ts'
import { sessionKey, type Conversation, type Lane } from '../src/core/conversations.ts'
import type { Task } from '../src/core/task.ts'
import { openLedgers } from '../src/runtime/ledger.ts'
import { openStore } from '../src/runtime/store.ts'

const at = (path: string) => new URL(path, import.meta.url).href
const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname
const [CLOCKS, CONNECT, SESSIONS] = [at('../src/hub/clocks.ts'), at('../src/connectors/slack/connect.ts'), at('../src/runtime/sdk-sessions.ts')]

const PRELOAD = preloadOf({
  [CLOCKS]: asData(`
    import { hubClocks as real } from '${CLOCKS}'
    const ops = p => ({
      deliver: a => globalThis.spied.hooks.deliver(a.c, a.task, a.place, a.lane, a.by),
      stop: a => globalThis.spied.hooks.stop(a.c, a.cut, a.by),
      failed: a => p.failed(a.task),
      drain: () => p.limits.drain(Date.now()),
      take: a => p.store.take(a.source, 'slack', '{}', Date.now()),
      retry: () => p.retries.tick(Date.now()),
      breakStart: a => { globalThis.spied.broken = a.on },
    })
    export function hubClocks(parts) {
      process.on('message', async ({ id, op, args }) => {
        try { process.send({ id, value: await ops(parts)[op](args) }) } catch (e) { process.send({ id, failed: op + ': ' + e.message }) }
      })
      return real(parts)
    }`),
  [CONNECT]: asData(`
    import { connectSlack as real } from '${CONNECT}'
    export * from '${CONNECT}'
    export async function connectSlack(o) { (globalThis.spied ??= {}).hooks = o.hub; return real(o) }`),
  [SESSIONS]: asData(`
    import { sdkSessions as real } from '${SESSIONS}'
    export * from '${SESSIONS}'
    export function sdkSessions(o) {
      const made = real(o), start = made.runner.start
      made.runner.start = (...a) => { if (globalThis.spied.broken) throw new Error('claude would not start'); return start(...a) }
      return made
    }`),
})

export const OWNER = 'U0TESTBOT1'
export const MATE = 'U0MATE00001'
export const OTHER = 'U0OTHER0001'
export const CHAT = 'C0TEST1'

export const thread = (ts: string): Conversation => ({ connector: 'slack', chat: CHAT, kind: 'channel', thread: ts })
export const keyOf = (ts: string, lane: Lane = 'main') => sessionKey(thread(ts), { lane })

let messages = 0
export function task(ts: string, by: string, words: string, more: Partial<Task> = {}): Task {
  const fromOwner = by === OWNER
  return {
    type: 'task', content: `${fromOwner ? 'Task from Sam' : 'Teammate task (Ana, not the owner)'}: ${words}`, fromOwner, from: by,
    meta: { channel: CHAT, thread_ts: ts, place: '#test', permalink: '' }, origin: { channel: CHAT, ts: `${ts}${++messages}`, thread: ts }, ...more,
  }
}

type Reply = { id: number; value?: unknown; failed?: string }
type Stored = ReturnType<typeof openStore>

export async function threadHub(seed: (store: Stored, dir: string) => void = () => {}) {
  const slack = await fakeSlack(), home = install()
  home.write('config.json', { version: 1, autoUpdate: false, report: { enabled: false }, harness: { maxSessions: 30 } })
  home.write('secrets.json', { slack: { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app', signing: '0123456789abcdef0123456789abcdef' } })
  const db = `${home.dir}/kage.db`
  seed(openStore(db), home.dir)
  let out = '', asked = 0
  const waiting = new Map<number, (m: Reply) => void>()
  const hub = spawn(process.execPath, ['--import', PRELOAD, ROUTER], { cwd: home.home, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...home.env, ...process.env.TZ && { TZ: process.env.TZ }, KAGE_CLAUDE: '/bin/false', KAGE_SLACK_API: `${slack.url}/api` } })
  const exited = new Promise(ok => hub.on('exit', ok))
  for (const stream of [hub.stdout, hub.stderr]) stream?.on('data', b => { out += b })
  hub.on('message', (m: Reply) => waiting.get(m.id)?.(m))
  const stopHub = async () => { try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if (!(e instanceof Error && 'code' in e && e.code === 'ESRCH')) throw e } await exited }
  const close = async () => { await stopHub(); slack.close(); home.remove() }
  const log = () => out
  try { await until('listening hub', 45_000, async () => out.includes('[kage] listening as '), log) } catch (e) { await close(); throw e }
  const ask = (op: string, args: object = {}) => new Promise<unknown>((ok, fail) => { waiting.set(++asked, m => m.failed ? fail(new Error(m.failed)) : ok(m.value)); hub.send({ id: asked, op, args }) })
  const posts = () => slack.calls.filter(c => c.method === 'chat.postMessage').map(c => ({ channel: c.form.get('channel'), thread: c.form.get('thread_ts'), text: c.form.get('text') ?? '' }))
  const inThread = (ts: string) => posts().filter(p => p.thread === ts).map(p => p.text)
  const reactions = (ts: string) => slack.calls.filter(c => c.method === 'reactions.add' && c.form.get('timestamp') === ts).map(c => c.form.get('name'))
  const ledger = <T>(read: (l: ReturnType<typeof openLedgers>) => T) => { const l = openLedgers(home.dir); try { return read(l) } finally { l.close() } }
  return {
    close, log, posts, inThread, reactions, ledger,
    dir: home.dir,
    store: () => openStore(db),
    deliver: (ts: string, t: Task, by?: string, lane: Lane = 'main') => ask('deliver', { c: thread(ts), task: t, place: '#test', lane, by }),
    stop: async (ts: string, by: string, cut = true) => String(await ask('stop', { c: thread(ts), cut, by })),
    failed: (t: Task) => ask('failed', { task: t }),
    drain: () => ask('drain'),
    take: (source: string) => ask('take', { source }),
    retry: () => ask('retry'),
    breakStart: (on: boolean) => ask('breakStart', { on }),
    said: (ts: string, text: string) => until(`"${text}" in ${ts}`, 30_000, async () => inThread(ts).some(p => p.includes(text)), log),
    posted: (text: string) => until(`post "${text}"`, 30_000, async () => posts().find(p => p.text.includes(text)), () => `${JSON.stringify(posts())}\n${log()}`),
    until: (what: string, look: () => boolean) => until(what, 30_000, async () => look(), log),
  }
}
