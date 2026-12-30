import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, sep } from 'node:path'
import { whyNotSaved } from '../core/app-settings.ts'
import { APP_BRIDGE_MARK, UPLOAD_MOST_BYTES, contentType, type AppAction, type AppQuestion, type AppRoute, type OAuthReply } from '../core/app-contract.ts'
import { filesFolderName } from '../core/conversations.ts'
import { readBody } from '../connectors/webhook.ts'
import { ACTION_BYTES, SAFE_HEADERS, parsedJson, type Clock, type Json, type Limits } from './app-reply.ts'
import type { appEvents } from './app-events.ts'
import { HUB_GONE, throughRestart } from './hub-client.ts'
import type { appTalk } from './talk/index.ts'

const PAGE_POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'"
const NO_FILE = new Set(['ENOENT', 'EISDIR', 'ENOTDIR'])
const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const SPEAKS = new Set<AppAction>(['tell', 'discuss', 'start', 'verdict', 'inbox'])
const SAVED_MOST = UPLOAD_MOST_BYTES

const askHub = throughRestart()
export const SIGN_IN_MS = 30_000

async function ask(json: Json, res: ServerResponse, sock: string, question: { type: AppQuestion | AppAction | 'chat' | 'search' | 'permissions' | 'cards' | 'notes' | 'kageletInfo' | 'people' | 'settings' | 'oauth'; via?: 'app'; key?: string; query?: string; after?: number; before?: number; name?: string; redirect?: string } & OAuthReply & ({ readToken: string } | { ownerKey: string }), gone?: AbortSignal, acts = false) {
  try {
    const answer = await askHub<{ refused?: string }>(sock, question, gone, question.type === 'connect' ? SIGN_IN_MS : undefined)
    json(res, answer.refused ? 403 : 200, answer)
  } catch (e) {
    if (gone?.aborted) return json(res, 200, { hits: [], more: false, partial: true })
    if (!HUB_GONE.has((e as Error).message)) throw e
    if (acts && (e as Error).message === 'silent') return json(res, 504, { code: 'no-answer', error: 'Kage took too long to answer' })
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

type Front = {
  onComputer?: true
  signedIn: (req: IncomingMessage) => boolean
  ownOrigin: (req: IncomingMessage) => boolean
  fields: (route: Extract<AppRoute, { kind: 'act' }>, body: unknown) => Record<string, string | number | boolean> | undefined
  deny: (req: IncomingMessage, res: ServerResponse, status: number, why: string) => void
}

export type Answering = {
  json: Json; sock: string; ownerKey: string; readToken: string; dist: string; files: string; code: string; limits: Limits
  redirect: () => string
  events: ReturnType<typeof appEvents>
  talk?: ReturnType<typeof appTalk>
}

type Shared = Exclude<AppRoute, { kind: 'refuse' | 'mint' | 'stop' | 'open' | 'run' | 'oauth' | 'phone' | 'facts' | 'alerts' }>

export const isShared = (route: AppRoute): route is Shared => !['refuse', 'mint', 'stop', 'open', 'run', 'oauth', 'phone', 'facts', 'alerts'].includes(route.kind)

function asOwner({ json, sock, ownerKey, redirect, files, limits }: Answering, front: Front) {
  const signedOut = (req: IncomingMessage, res: ServerResponse) => front.deny(req, res, 401, 'open Kage again to sign in')
  function refusal(req: IncomingMessage, res: ServerResponse) {
    if (!front.signedIn(req)) return signedOut(req, res), true
    const site = req.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin') return front.deny(req, res, 403, 'only the app itself may read this'), true
    return false
  }
  const searches = new Map<string, AbortController>()
  async function search(req: IncomingMessage, res: ServerResponse, query: string) {
    const app = req.headers.cookie ?? '', mine = new AbortController()
    searches.get(app)?.abort()
    searches.set(app, mine)
    res.on('close', () => mine.abort())
    try { await ask(json, res, sock, { type: 'search', query, ownerKey }, mine.signal) } finally { if (searches.get(app) === mine) searches.delete(app) }
  }
  function read(req: IncomingMessage, res: ServerResponse, route: Extract<AppRoute, { kind: 'chat' | 'search' | 'permissions' | 'cards' | 'notes' | 'kagelet' | 'people' | 'settings' }>) {
    if (refusal(req, res)) return
    if (route.kind === 'kagelet') return ask(json, res, sock, { type: 'kageletInfo', name: route.name, ownerKey })
    if (route.kind === 'permissions') return ask(json, res, sock, { type: 'permissions', ownerKey })
    if (route.kind === 'search') return search(req, res, route.query)
    if (route.kind !== 'chat') return ask(json, res, sock, { type: route.kind, ownerKey })
    return ask(json, res, sock, { type: 'chat', key: route.key, ...route.at, ownerKey })
  }
  async function act(req: IncomingMessage, res: ServerResponse, route: Extract<AppRoute, { kind: 'act' }>) {
    if (!front.signedIn(req)) return signedOut(req, res)
    if (!front.ownOrigin(req)) return front.deny(req, res, 403, 'only the app itself may act')
    const body = await readBody(req, ACTION_BYTES)
    if (!body) return json(res, 413, { error: 'that request is too large' })
    if (!front.signedIn(req)) return signedOut(req, res)
    const { action } = route, given = parsedJson(body.toString('utf8')), fields = front.fields(route, given), refused = fields ? undefined : whyNotSaved(action, given)
    if (refused) return json(res, 400, { refused })
    if (!fields) return front.deny(req, res, 400, `that is not a valid ${action}`)
    return ask(json, res, sock, { type: action, ...fields, ...action === 'connect' && { redirect: redirect() }, ...front.onComputer && SPEAKS.has(action) && { onComputer: true }, via: 'app', ownerKey }, undefined, true)
  }
  async function upload(req: IncomingMessage, res: ServerResponse, clock: Clock, key: string) {
    if (!front.signedIn(req)) return signedOut(req, res)
    if (!front.ownOrigin(req)) return front.deny(req, res, 403, 'only the app itself may upload')
    clock.within(limits.uploadMs)
    clock.dropWhenStalled(limits.stallMs)
    const body = await readBody(req, SAVED_MOST)
    if (res.writableEnded) return
    if (!body) return json(res, 413, { error: 'that file is over the 25 MB limit' })
    if (!body.length) return json(res, 400, { error: 'that file is empty' })
    if (!front.signedIn(req)) return signedOut(req, res)
    const type = uploadType(req.headers['content-type']), folder = filesFolderName(key, ''), dir = join(files, folder)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const nameHeader = req.headers['x-file-name'], saved = uniqueName(dir, uploadName(Array.isArray(nameHeader) ? nameHeader[0] : nameHeader))
    writeFileSync(join(dir, saved), body, { mode: 0o600 })
    return json(res, 200, { ref: `${folder}/${saved}`, name: saved, type, size: body.length })
  }
  return { act, read, refusal, upload }
}

export function appAnswers(o: Answering, front: Front) {
  const { json, sock } = o
  const { act, read, refusal, upload } = asOwner(o, front)
  const signedOut = (req: IncomingMessage, res: ServerResponse) => front.deny(req, res, 401, 'open Kage again to sign in')

  return async function answer(req: IncomingMessage, res: ServerResponse, clock: Clock, route: Shared) {
    switch (route.kind) {
      case 'ping': return json(res, 200, { app: APP_BRIDGE_MARK, code: o.code })
      case 'ask': return front.signedIn(req) ? ask(json, res, sock, { type: route.question, readToken: o.readToken }) : signedOut(req, res)
      case 'act': return act(req, res, route)
      case 'chat': case 'search': case 'permissions': case 'cards': case 'notes': case 'kagelet': case 'people': case 'settings': return read(req, res, route)
      case 'events':
        if (!front.signedIn(req)) return signedOut(req, res)
        res.writeHead(200, { ...SAFE_HEADERS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        return o.events.open(res)
      case 'file': return serveFile(json, req, res, join(o.dist, route.path))
      case 'saved': return refusal(req, res) ? undefined : serveSaved(json, res, o.files, route.ref)
      case 'upload': return upload(req, res, clock, route.key)
      case 'talk':
        if (!front.signedIn(req)) return signedOut(req, res)
        if (!front.ownOrigin(req)) return front.deny(req, res, 403, 'only the app itself may talk')
        clock.within(o.limits.uploadMs)
        clock.dropWhenStalled(o.limits.stallMs)
        return o.talk ? o.talk.handle(req, res, route.step, route.params, front.onComputer) : json(res, 404, { error: 'voice is not set up here' })
    }
  }
}
