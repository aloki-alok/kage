import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { join } from 'node:path'
import { emptyInstall, until } from './local-hub.ts'

const at = (path: string) => new URL(path, import.meta.url).href
const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname
const [CLOCKS, PRESENCE, CONNECT, MESSAGES] = [at('../src/hub/clocks.ts'), at('../src/runtime/app-presence.ts'), at('../src/connectors/slack/connect.ts'), at('../src/core/messages.ts')]

export const asData = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const SPIES = {
  [CLOCKS]: asData(`
    import { hubClocks as real } from '${CLOCKS}'
    import { ownerNotice } from '${MESSAGES}'
    const day = () => new Date().toISOString().slice(0, 10)
    const ops = p => ({
      say: ({ text, notice, force, noted }) => p.owner.say(notice ? ownerNotice(notice, text) : text, force, noted),
      channel: ({ channel }) => { p.config.owner = { ...p.config.owner, channel } },
      notices: ({ notices }) => { p.config.owner = { ...p.config.owner, notices } },
      window: () => globalThis.spied.presence.seen(),
      away: () => { globalThis.spied.slack.afk.away = () => true },
      sweep: () => p.appKeep.sweep(),
      breakNotes: () => { const save = p.store.save.bind(p.store); p.store.save = (name, value) => { if (name === 'owner-notes') throw new Error('disk full'); save(name, value) } },
      state: () => ({
        notes: p.notes.list(Date.now()).map(n => n.text),
        kept: (p.store.load('app-kept-notes') ?? []).map(n => n.text),
        unsent: (p.store.load('owner-unsent') ?? []).map(n => n.text),
        held: p.store.load('owner-held') ?? [],
        phone: p.store.load('owner-profile')?.facts?.phone?.value,
        posted: p.ledgers.text('posted'),
        events: p.ledgers.events(day()).map(e => [e.kind, e.who, e.detail].join(' ')),
      }),
    })
    export function hubClocks(parts) {
      process.on('message', async ({ id, op, args }) => {
        try { process.send({ id, value: await ops(parts)[op](args) }) } catch (e) { process.send({ id, failed: op + ': ' + e.message }) }
      })
      return real(parts)
    }`),
  [PRESENCE]: asData(`
    import { appPresence as real } from '${PRESENCE}'
    export function appPresence(now) { return (globalThis.spied ??= {}).presence = real(now) }`),
  [CONNECT]: asData(`
    import { connectSlack as real } from '${CONNECT}'
    export * from '${CONNECT}'
    export async function connectSlack(o) { return (globalThis.spied ??= {}).slack = await real(o) }`),
}
export const preloadOf = (spies: Record<string, string>) => asData(`
  import { registerHooks } from 'node:module'
  const spies = ${JSON.stringify(spies)}
  registerHooks({ resolve(specifier, context, next) {
    const found = next(specifier, context)
    return spies[found.url] && !context.parentURL.startsWith('data:') ? { url: spies[found.url], shortCircuit: true } : found
  } })`)
const PRELOAD = preloadOf(SPIES)

type Answer = (path: string, body: string, res: ServerResponse) => void

async function serve(answer: Answer, upgrade?: (req: IncomingMessage, socket: Duplex) => void) {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', b => { body += b }).on('end', () => { res.setHeader('content-type', 'application/json'); answer(req.url ?? '', body, res) })
  })
  if (upgrade) server.on('upgrade', upgrade)
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { url: `http://127.0.0.1:${address.port}`, close: () => { server.closeAllConnections(); server.close() } }
}

function sayHello(req: IncomingMessage, socket: Duplex) {
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  const hello = Buffer.from(JSON.stringify({ type: 'hello', num_connections: 1 }))
  socket.on('error', () => socket.destroy())
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  socket.write(Buffer.concat([Buffer.from([0x81, hello.length]), hello]))
}

export async function fakeSlack() {
  const posts: string[] = [], calls: { method: string; form: URLSearchParams }[] = [], refusal: { error?: string } = {}
  const server = await serve((path, body, res) => {
    if (path.endsWith('/apps.connections.open')) return void res.end(JSON.stringify({ ok: true, url: `${server.url.replace('http', 'ws')}/socket` }))
    const post = path.endsWith('/chat.postMessage')
    calls.push({ method: path.split('/').at(-1) ?? '', form: new URLSearchParams(body) })
    if (post) posts.push(new URLSearchParams(body).get('text') ?? '')
    if (post && refusal.error) return void res.end(JSON.stringify({ ok: false, error: refusal.error }))
    res.end(JSON.stringify({ ok: true, user_id: 'U0TESTBOT1', user: 'kage', team_id: 'T0TEST1', channel: { id: 'D0TESTDM1' }, ts: '1700000000.000001', members: [], messages: [], channels: [] }))
  }, sayHello)
  return { ...server, posts, calls, refusal }
}

export async function fakeWaha() {
  const sends: string[] = [], fault: { send?: 'refuse' | 'drop' } = {}
  const server = await serve((path, body, res) => {
    if (path.startsWith('/api/sessions/default/me')) return void res.end(JSON.stringify({ id: '10000000000@c.us' }))
    if (path !== '/api/sendText') return void res.end('[]')
    sends.push((JSON.parse(body) as { text: string }).text)
    if (fault.send === 'drop') return void res.socket?.destroy()
    res.statusCode = fault.send === 'refuse' ? 500 : 200
    res.end('{}')
  })
  return { ...server, sends, fault }
}

export function install() {
  const made = emptyInstall()
  const write = (file: string, value: object) => { writeFileSync(join(made.dir, file), JSON.stringify(value)); chmodSync(join(made.dir, file), 0o600) }
  return { ...made, write, remove: () => rmSync(made.home, { recursive: true, force: true }) }
}

type State = { notes: string[]; kept: string[]; unsent: string[]; held: string[]; phone?: string; posted: string; events: string[] }
type Reply = { id: number; value?: unknown; failed?: string }
type Said = { text: string; notice?: string; force?: boolean; noted?: boolean }

export async function boot(home: ReturnType<typeof install>, env: Record<string, string> = {}) {
  let out = '', asked = 0
  const waiting = new Map<number, (m: Reply) => void>()
  const hub = spawn(process.execPath, ['--import', PRELOAD, ROUTER], { cwd: home.home, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...home.env, ...process.env.TZ && { TZ: process.env.TZ }, KAGE_CLAUDE: '/bin/false', ...env } })
  const exited = new Promise(ok => hub.on('exit', ok))
  for (const stream of [hub.stdout, hub.stderr]) stream?.on('data', b => { out += b })
  hub.on('message', (m: Reply) => waiting.get(m.id)?.(m))
  const stop = async () => { try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if (!(e instanceof Error && 'code' in e && e.code === 'ESRCH')) throw e } await exited }
  try { await until('listening hub', 45_000, async () => out.includes('[kage] listening as '), () => out) } catch (e) { await stop(); throw e }
  const ask = (op: string, args: object = {}) => new Promise<unknown>((ok, fail) => { waiting.set(++asked, m => m.failed ? fail(new Error(m.failed)) : ok(m.value)); hub.send({ id: asked, op, args }) })
  return {
    stop,
    say: (said: Said) => ask('say', said),
    channel: (channel: string | undefined) => ask('channel', { channel }),
    notices: (notices: 'all' | undefined) => ask('notices', { notices }),
    window: () => ask('window'),
    away: () => ask('away'),
    sweep: () => ask('sweep'),
    breakNotes: () => ask('breakNotes'),
    state: async () => await ask('state') as State,
  }
}
