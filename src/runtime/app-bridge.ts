import { computerFacts } from './computer-facts.ts'
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, sep } from 'node:path'
import { APP_BRIDGE_MARK, APP_COOKIE, APP_SESSION_MS, OPEN_TOKEN_MS, UPLOAD_MOST_BYTES, actionFields, appRoute, contentType, cookieValue, type AppAction, type AppQuestion, type AppRoute, type OAuthReply } from '../core/app-contract.ts'
import { REDIRECT_PATH } from '../core/oauth.ts'
import { filesFolderName } from '../core/conversations.ts'
import { readBody } from '../connectors/webhook.ts'
import { builtStamp } from './app-build.ts'
import { appEvents } from './app-events.ts'
import { askSocket, HUB_GONE, throughRestart } from './hub-client.ts'
import { appToken, readToken, sameSecret } from './owner-key.ts'
import type { AppRunner } from './app-run.ts'
import { appTalk, type TalkSettings } from './talk/index.ts'

type Bridge = { port: number; sock: string; ownerKey: string; dist: string; files: string; code: string; now?: () => number; onStop?: () => void; eventsEveryMs?: number; beatEveryMs?: number; run?: AppRunner; talk?: { room: string; settings: () => TalkSettings }; limits?: Limits }
export type Limits = { requestMs: number; uploadMs: number; stallMs: number }

const LIMITS: Limits = { requestMs: 10_000, uploadMs: 10 * 60_000, stallMs: 30_000 }

const SAFE_HEADERS = { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }
const PAGE_POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'"
const SESSION_SHAPE = /^(\d+)\.([0-9a-f]{32})\.([0-9a-f]{64})$/
const NO_FILE = new Set(['ENOENT', 'EISDIR', 'ENOTDIR'])
const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const SAVED_MOST = UPLOAD_MOST_BYTES

function signedSessions(ownerKey: string, now: () => number) {
  const sign = (body: string) => createHmac('sha256', ownerKey).update(`\0app-session ${body}`).digest('hex')
  return {
    make() { const body = `${now()}.${randomBytes(16).toString('hex')}`; return `${body}.${sign(body)}` },
    valid(cookie: string | undefined) {
      const m = SESSION_SHAPE.exec(cookie ?? '')
      const age = m ? now() - Number(m[1]) : NaN
      return !!m && age >= 0 && age < APP_SESSION_MS && sameSecret(m[3], sign(`${m[1]}.${m[2]}`))
    },
  }
}

function oneTimeTokens(now: () => number) {
  const until = new Map<string, number>()
  const dropExpired = () => { for (const [token, end] of until) if (end <= now()) until.delete(token) }
  return {
    make() { dropExpired(); const token = randomBytes(24).toString('hex'); until.set(token, now() + OPEN_TOKEN_MS); return token },
    use(token: string) { dropExpired(); return until.delete(token) },
  }
}

type Json = (res: ServerResponse, status: number, value: object) => void

const jsonHiding = (reveals: (body: string) => boolean): Json => function json(res, status, value) {
  const body = JSON.stringify(value)
  if (reveals(body)) return json(res, 502, { error: 'the hub answered with something the page may not see' })
  res.writeHead(status, { ...SAFE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(body)
}

const ACTION_BYTES = 64 * 1024

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return undefined
  }
}

const askHub = throughRestart()

async function ask(json: Json, res: ServerResponse, sock: string, question: { type: AppQuestion | AppAction | 'chat' | 'cards' | 'notes' | 'kageletInfo' | 'people' | 'settings' | 'oauth'; via?: 'app'; key?: string; after?: number; before?: number; name?: string; redirect?: string } & OAuthReply & ({ readToken: string } | { ownerKey: string })) {
  try {
    const answer = await askHub<{ refused?: string }>(sock, question)
    json(res, answer.refused ? 403 : 200, answer)
  } catch (e) {
    if (!HUB_GONE.has((e as Error).message)) throw e
    json(res, 503, { error: 'Kage is not running' })
  }
}

async function serveFile(json: Json, req: IncomingMessage, res: ServerResponse, path: string) {
  try {
    const body = await readFile(path)
    const cache = path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    res.writeHead(200, { ...SAFE_HEADERS, 'content-type': contentType(path), 'content-security-policy': PAGE_POLICY, 'cache-control': cache })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch (e) {
    if (!NO_FILE.has((e as NodeJS.ErrnoException).code ?? '')) throw e
    json(res, 404, { error: 'no such file' })
  }
}

async function inside(root: string, path: string): Promise<string | undefined> {
  try {
    const [top, real] = await Promise.all([realpath(root), realpath(path)])
    return real.startsWith(top + sep) && (await stat(real)).isFile() ? real : undefined
  } catch (e) {
    if (!NO_FILE.has((e as NodeJS.ErrnoException).code ?? '')) throw e
  }
}

const HTML_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data:; sandbox"

async function serveSaved(json: Json, res: ServerResponse, files: string, ref: string) {
  const real = await inside(files, join(files, ref))
  if (!real) return json(res, 404, { error: 'no such file' })
  if ((await stat(real)).size > SAVED_MOST) return json(res, 413, { error: 'that file is too large to show here' })
  const name = ref.split('/').pop()!, ext = name.split('.').pop()!.toLowerCase(), picture = PICTURES[ext]
  const html = ext === 'html' || ext === 'htm', pdf = ext === 'pdf'
  const type = picture ?? (html ? 'text/html; charset=utf-8' : pdf ? 'application/pdf' : ext === 'md' || ext === 'markdown' ? 'text/plain; charset=utf-8' : 'application/octet-stream')
  res.writeHead(200, {
    ...SAFE_HEADERS, ...(html && { 'x-frame-options': 'SAMEORIGIN' }),
    'content-security-policy': html ? HTML_POLICY : pdf ? "default-src 'none'" : "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600',
    'content-type': type, ...!picture && !html && !pdf && { 'content-disposition': `attachment; filename="${name}"` },
  })
  res.end(await readFile(real))
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (text: string) => text.replace(/[&<>"']/g, c => ENTITIES[c]!)
const PROVIDER_NAMES: Record<string, string> = { slack: 'Slack', github: 'GitHub', google: 'Google' }
const CALLBACK_POLICY = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"

function callbackPage(res: ServerResponse, status: number, headline: string, detail: string) {
  res.writeHead(status, { ...SAFE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CALLBACK_POLICY, 'cache-control': 'no-store' })
  res.end(`<!doctype html><meta charset="utf-8"><title>Kage</title><body style="font:15px -apple-system,system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem"><h1 style="font-size:1.25rem">${esc(headline)}</h1><p>${esc(detail)}</p>`)
}

async function oauthCallback(o: { sock: string; ownerKey: string }, res: ServerResponse, reply: OAuthReply) {
  try {
    const answer = await askSocket<{ refused?: string; connector?: string }>(o.sock, { type: 'oauth', ...reply, ownerKey: o.ownerKey })
    if (answer.refused) return callbackPage(res, 400, 'Kage did not connect this account', answer.refused)
    return callbackPage(res, 200, `${PROVIDER_NAMES[answer.connector ?? ''] ?? 'The account'} is connected`, 'You can close this tab and go back to Kage.')
  } catch (e) {
    if (!HUB_GONE.has((e as Error).message)) throw e
    return callbackPage(res, 503, 'Kage is not running', 'Start Kage, then try the sign-in again.')
  }
}

function bodyClock(req: IncomingMessage, res: ServerResponse) {
  let total: NodeJS.Timeout | undefined, stalled: NodeJS.Timeout | undefined
  const stop = () => { clearTimeout(total); clearTimeout(stalled) }
  function cut() {
    if (req.complete) return stop()
    const drop = () => req.socket.destroy()
    if (res.headersSent) return drop()
    res.writeHead(408, { ...SAFE_HEADERS, 'content-type': 'application/json', connection: 'close' })
    res.end(JSON.stringify({ error: 'that took too long to arrive' }), drop)
  }
  req.once('close', stop)
  return {
    within(ms: number) { clearTimeout(total); total = setTimeout(cut, ms) },
    dropWhenStalled(ms: number) { stalled = setTimeout(cut, ms); req.on('data', () => stalled?.refresh()) },
  }
}

type Clock = ReturnType<typeof bodyClock>
type Answer = (req: IncomingMessage, res: ServerResponse, clock: Clock) => Promise<unknown>

function timedServer({ requestMs, uploadMs }: Limits, json: Json, answer: Answer) {
  const timeouts = { headersTimeout: requestMs, requestTimeout: uploadMs + requestMs, connectionsCheckingInterval: Math.min(1_000, requestMs / 4) }
  return createServer(timeouts, (req, res) => {
    const clock = bodyClock(req, res)
    clock.within(requestMs)
    answer(req, res, clock).catch((e: Error) => {
      console.error('kage app bridge:', e.name, e.message)
      if (!res.headersSent) json(res, 500, { error: 'the app bridge failed on this request' })
    })
  })
}

type Owner = { json: Json; sock: string; ownerKey: string; signedIn: (req: IncomingMessage) => boolean; redirect: () => string; files: string; limits: Limits }

function uploadName(header: string | undefined): string {
  let raw = header ?? ''
  try { raw = decodeURIComponent(raw) } catch { raw = header ?? '' }
  const base = raw.split(/[\\/]/).at(-1) ?? ''
  const clean = base.replace(/[^\w.-]/g, '_').replace(/^\.+/, '_').slice(0, 120)
  return clean && clean !== '_' ? clean : 'file'
}

function uploadType(header: string | undefined): string {
  const type = (header ?? '').split(';')[0]!.trim().slice(0, 100)
  return /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : 'application/octet-stream'
}

function uniqueName(dir: string, name: string): string {
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
  let candidate = name
  for (let n = 2; existsSync(join(dir, candidate)); n++) candidate = `${stem}-${n}${ext}`
  return candidate
}

function asOwner({ json, sock, ownerKey, signedIn, redirect, files, limits }: Owner) {
  function refusal(req: IncomingMessage, res: ServerResponse) {
    if (!signedIn(req)) return json(res, 401, { error: 'open Kage again to sign in' }), true
    const site = req.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin') return json(res, 403, { error: 'only the app itself may read this' }), true
    return false
  }
  function read(req: IncomingMessage, res: ServerResponse, route: Extract<AppRoute, { kind: 'chat' | 'cards' | 'notes' | 'kagelet' | 'people' | 'settings' }>) {
    if (refusal(req, res)) return
    if (route.kind === 'kagelet') return ask(json, res, sock, { type: 'kageletInfo', name: route.name, ownerKey })
    if (route.kind !== 'chat') return ask(json, res, sock, { type: route.kind, ownerKey })
    return ask(json, res, sock, { type: 'chat', key: route.key, ...route.at, ownerKey })
  }
  async function act(req: IncomingMessage, res: ServerResponse, action: AppAction) {
    if (!signedIn(req)) return json(res, 401, { error: 'open Kage again to sign in' })
    if (req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'only the app itself may act' })
    const body = await readBody(req, ACTION_BYTES)
    if (!body) return json(res, 413, { error: 'that request is too large' })
    const fields = actionFields(action, parsedJson(body.toString('utf8')))
    if (!fields) return json(res, 400, { error: `that is not a valid ${action}` })
    return ask(json, res, sock, { type: action, ...fields, ...action === 'connect' && { redirect: redirect() }, via: 'app', ownerKey })
  }
  async function upload(req: IncomingMessage, res: ServerResponse, clock: Clock, key: string) {
    if (!signedIn(req)) return json(res, 401, { error: 'open Kage again to sign in' })
    if (req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'only the app itself may upload' })
    clock.within(limits.uploadMs)
    clock.dropWhenStalled(limits.stallMs)
    const body = await readBody(req, SAVED_MOST)
    if (res.writableEnded) return
    if (!body) return json(res, 413, { error: 'that file is over the 25 MB limit' })
    if (!body.length) return json(res, 400, { error: 'that file is empty' })
    const type = uploadType(req.headers['content-type']), folder = filesFolderName(key, ''), dir = join(files, folder)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const nameHeader = req.headers['x-file-name'], saved = uniqueName(dir, uploadName(Array.isArray(nameHeader) ? nameHeader[0] : nameHeader))
    writeFileSync(join(dir, saved), body, { mode: 0o600 })
    return json(res, 200, { ref: `${folder}/${saved}`, name: saved, type, size: body.length })
  }
  return { act, read, refusal, upload }
}

const listenOn = (server: Server, port: number) => new Promise<number>((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
})

function outsider(req: IncomingMessage, signedIn: (req: IncomingMessage) => boolean, what: string): { status: number; why: string } | undefined {
  if (!signedIn(req)) return { status: 401, why: 'open Kage again to sign in' }
  if (req.headers.origin !== `http://${req.headers.host}`) return { status: 403, why: `only the app itself may ${what}` }
}

export function appBridge(o: Bridge) {
  const now = o.now ?? Date.now
  const read = readToken(o.ownerKey), opener = appToken(o.ownerKey)
  const reveals = (body: string) => [o.ownerKey, read, opener].some(secret => body.includes(secret))
  const sessions = signedSessions(o.ownerKey, now), links = oneTimeTokens(now)
  const events = appEvents({ sock: o.sock, readToken: read, reveals, everyMs: o.eventsEveryMs ?? 1_000, beatMs: o.beatEveryMs ?? 10_000, build: () => builtStamp(o.dist) })
  const talk = o.talk && appTalk({ ...o.talk, ask: question => askSocket(o.sock, { ...question, readToken: read, ownerKey: o.ownerKey }) })
  let port = o.port
  const fromOwner = (req: IncomingMessage) => sameSecret(req.headers.authorization, `Bearer ${opener}`)
  const signedIn = (req: IncomingMessage) => sessions.valid(cookieValue(req.headers.cookie, APP_COOKIE))
  const json = jsonHiding(reveals), limits = o.limits ?? LIMITS
  const { act, read: readAsOwner, refusal, upload } = asOwner({ json, sock: o.sock, ownerKey: o.ownerKey, signedIn, redirect: () => `http://127.0.0.1:${port}${REDIRECT_PATH}`, files: o.files, limits })

  async function answer(req: IncomingMessage, res: ServerResponse, clock: Clock, route: AppRoute) {
    switch (route.kind) {
      case 'refuse': return json(res, route.status, { error: route.why })
      case 'ping': return json(res, 200, { app: APP_BRIDGE_MARK, code: o.code })
      case 'mint': return fromOwner(req) ? json(res, 200, { url: `http://127.0.0.1:${port}/open?t=${links.make()}` }) : json(res, 401, { error: 'run kage app to open the app' })
      case 'stop':
        if (!fromOwner(req)) return json(res, 401, { error: 'run kage app stop to stop the app' })
        res.once('finish', () => o.onStop?.())
        return json(res, 200, { stopped: true })
      case 'open':
        if (!links.use(route.token)) return json(res, 401, { error: 'this link was used or is too old. Open Kage again' })
        res.writeHead(303, { ...SAFE_HEADERS, location: '/', 'set-cookie': `${APP_COOKIE}=${sessions.make()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${APP_SESSION_MS / 1000}` })
        return res.end()
      case 'ask': return signedIn(req) ? ask(json, res, o.sock, { type: route.question, readToken: read }) : json(res, 401, { error: 'open Kage again to sign in' })
      case 'act': return act(req, res, route.action)
      case 'run': {
        const no = outsider(req, signedIn, 'do that')
        if (no) return json(res, no.status, { error: no.why })
        return o.run ? json(res, 200, await o.run(route.run)) : json(res, 404, { error: 'this app cannot run that' })
      }
      case 'chat': case 'cards': case 'notes': case 'kagelet': case 'people': case 'settings': return readAsOwner(req, res, route)
      case 'events':
        if (!signedIn(req)) return json(res, 401, { error: 'open Kage again to sign in' })
        res.writeHead(200, { ...SAFE_HEADERS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        return events.open(res)
      case 'oauth': return oauthCallback(o, res, route.reply)
      case 'file': return serveFile(json, req, res, join(o.dist, route.path))
      case 'saved': return refusal(req, res) ? undefined : serveSaved(json, res, o.files, route.ref)
      case 'facts': return refusal(req, res) ? undefined : json(res, 200, await computerFacts())
      case 'upload': return upload(req, res, clock, route.key)
      case 'talk': {
        const no = outsider(req, signedIn, 'talk')
        if (no) return json(res, no.status, { error: no.why })
        return talk ? talk.handle(req, res, route.step, route.params) : json(res, 404, { error: 'voice is not set up here' })
      }
    }
  }
  const server = timedServer(limits, json, (req, res, clock) => answer(req, res, clock, appRoute(req.method ?? 'GET', req.url ?? '/', req.headers.host, port)))
  const listening = listenOn(server, o.port).then(open => port = open)
  return { listening, close: () => { talk?.close(); events.close(); server.closeAllConnections(); server.close() } }
}
