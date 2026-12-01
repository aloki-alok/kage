import { createHash, timingSafeEqual } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { signedSha256 } from '../src/core/signature.ts'
import { loadConfig, loadSecrets, readJobAndPack } from './config.ts'
import { threadKey } from './decide.ts'
import { graphPost } from './graph.ts'
import { metaEvents, type MetaEvent } from './meta.ts'
import { chat } from './model.ts'
import { answerWaiting, handle, holdLate, waitingChats } from './reply.ts'
import { openStore } from './store.ts'

const MAX_BODY = 1_000_000

function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  return new Promise(done => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_BODY) chunks.push(c) })
    req.on('end', () => done(size <= MAX_BODY ? Buffer.concat(chunks) : undefined))
    req.on('error', () => done(undefined))
  })
}

type Bridge = { token: string; waiting: () => { system: string; chats: unknown[] }; answer: (thread: string, answer: unknown) => Promise<string> }
const digest = (s: string) => createHash('sha256').update(s).digest()
const json = (res: Parameters<RequestListener>[1], body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))

async function bridgeRoute(b: Bridge | undefined, path: string, req: IncomingMessage, res: Parameters<RequestListener>[1]) {
  if (!b?.token) { res.writeHead(404).end(); return }
  if (!timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${b.token}`))) { res.writeHead(401).end(); return }
  if (path === '/bridge/wake' && req.method === 'GET') { const n = b.waiting().chats.length; json(res, { wake: n > 0, context: { waiting: n } }); return }
  if (path === '/bridge/waiting' && req.method === 'GET') { json(res, b.waiting()); return }
  if (path !== '/bridge/answer' || req.method !== 'POST') { res.writeHead(404).end(); return }
  const body = await readBody(req)
  let v: { thread?: unknown; answer?: unknown } = {}
  try { v = JSON.parse(body?.toString('utf8') ?? '') as typeof v } catch { v = {} }
  if (typeof v.thread !== 'string') { res.writeHead(400).end(); return }
  json(res, { outcome: await b.answer(v.thread, v.answer) })
}

export function webhook(o: { verifyToken: string; appSecret: string; onEvents: (evs: MetaEvent[]) => void; bridge?: Bridge }): RequestListener {
  return async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname === '/health') { res.writeHead(200).end('ok'); return }
    if (url.pathname.startsWith('/bridge/')) { await bridgeRoute(o.bridge, url.pathname, req, res); return }
    if (url.pathname !== '/webhook') { res.writeHead(404).end(); return }
    if (req.method === 'GET') {
      const ok = o.verifyToken && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === o.verifyToken
      res.writeHead(ok ? 200 : 403).end(ok ? url.searchParams.get('hub.challenge') ?? '' : '')
      return
    }
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    const body = await readBody(req)
    if (!body) { res.writeHead(413).end(); req.destroy(); return }
    if (!signedSha256(o.appSecret, body, req.headers['x-hub-signature-256'] as string | undefined)) { res.writeHead(401).end(); return }
    res.writeHead(200).end('ok')
    let parsed: unknown
    try { parsed = JSON.parse(body.toString('utf8')) } catch { return }
    o.onEvents(metaEvents(parsed))
  }
}

export function pruneMissed(file: string, before: number) {
  if (!existsSync(file)) return
  const fresh = (l: string) => { try { return Date.parse(JSON.parse(l).at) >= before } catch { return false } }
  const kept = readFileSync(file, 'utf8').split('\n').filter(l => l && fresh(l))
  writeFileSync(`${file}.tmp`, kept.map(l => `${l}\n`).join(''), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

type QueueDeps = {
  settleMs: number; now: () => number; log: (line: string) => void
  wait: (ms: number) => Promise<unknown>
  run: (ev: MetaEvent, newerWaiting: boolean) => Promise<string>
}

export function threadQueue(q: QueueDeps): (evs: MetaEvent[]) => void {
  const chains = new Map<string, Promise<unknown>>(), newest = new Map<string, string>()
  return evs => {
    for (const ev of evs) {
      const logged = (outcome: Promise<string>) => outcome.then(o => q.log(`${ev.channel} ${ev.kind} ${o}`), e => q.log(`${ev.channel} ${ev.kind} error ${e instanceof Error ? e.message : e}`))
      if (ev.kind === 'echo') { void logged(q.run(ev, false)); continue }
      const key = threadKey(ev), arrived = q.now()
      newest.set(key, ev.id)
      const next = (chains.get(key) ?? Promise.resolve())
        .then(() => q.wait(Math.max(0, arrived + q.settleMs - q.now())))
        .then(() => logged(q.run(ev, newest.get(key) !== ev.id)))
        .finally(() => { if (chains.get(key) === next) { chains.delete(key); newest.delete(key) } })
      chains.set(key, next)
    }
  }
}

export function serve(dir = process.env.METABOT_DIR || join(homedir(), '.config', 'kage', 'metabot')) {
  const cfg = loadConfig(dir), sec = loadSecrets(dir)
  const store = openStore(join(dir, 'metabot.db'))
  const log = (line: string) => process.stderr.write(`${new Date().toISOString()} [metabot] ${line}\n`)
  const deps = {
    store, now: Date.now, settings: cfg.settings,
    read: () => readJobAndPack(dir, cfg.packDir),
    model: (m: Parameters<typeof chat>[2], json: boolean) => chat(cfg.model, sec.modelKey, m, json),
    send: (r: Parameters<typeof graphPost>[1]) => graphPost(sec.pageToken, r),
    ...(cfg.sinkUrl ? { sink: async (l: unknown) => {
      const r = await fetch(cfg.sinkUrl, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sec.sinkToken}` }, body: JSON.stringify(l), signal: AbortSignal.timeout(15_000) })
      if (!r.ok) throw new Error(`sink answered ${r.status}`)
    } } : {}),
    missed: (q: string) => appendFileSync(join(dir, 'missed.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), question: q })}\n`, { mode: 0o600 }),
  }
  const onEvents = threadQueue({
    settleMs: cfg.settleSeconds * 1000, now: Date.now, log,
    wait: ms => new Promise(r => setTimeout(r, ms)),
    run: (ev, newerWaiting) => handle(ev, deps, newerWaiting),
  })
  const prune = () => {
    const before = Date.now() - cfg.linesKeptDays * 86_400_000
    store.prune(before)
    pruneMissed(join(dir, 'missed.jsonl'), before)
  }
  setInterval(prune, 6 * 3_600_000).unref()
  if (cfg.settings.writer === 'kage') setInterval(() => void holdLate(deps).catch(e => log(`hold error ${e instanceof Error ? e.message : e}`)), 30_000).unref()
  const bridge = { token: sec.bridgeToken, waiting: () => waitingChats(deps), answer: (thread: string, answer: unknown) => answerWaiting(deps, thread, answer) }
  const server = createServer(webhook({ verifyToken: sec.verifyToken, appSecret: sec.appSecret, onEvents, bridge }))
  server.listen(cfg.port, '127.0.0.1', () => log(`listening on 127.0.0.1:${cfg.port}, mode ${cfg.settings.mode}`))
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) serve()
