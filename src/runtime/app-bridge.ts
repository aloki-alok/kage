import { computerFacts } from './computer-facts.ts'
import { createHmac, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import { APP_COOKIE, APP_SESSION_MS, OPEN_TOKEN_MS, actionFields, appRoute, cookieValue, type AppRoute, type OAuthReply } from '../core/app-contract.ts'
import { REDIRECT_PATH } from '../core/oauth.ts'
import { appAnswers, isShared, SIGN_IN_MS, type Answering } from './app-answers.ts'
import { builtStamp } from './app-build.ts'
import { appEvents } from './app-events.ts'
import { LIMITS, SAFE_HEADERS, jsonHiding, listenOn, timedServer, type Clock, type Limits } from './app-reply.ts'
import { askSocket, HUB_GONE } from './hub-client.ts'
import { appToken, readToken, sameSecret } from './owner-key.ts'
import { appPhone } from './phone.ts'
import type { PushPost } from './phone-push.ts'
import type { Bin } from './phone-world.ts'
import { findTailscale } from './tailscale.ts'
import type { AppRunner } from './app-run.ts'
import { appTalk } from './talk/index.ts'

export type { Limits }

type Phone = { port?: number; first?: number; bin: Bin; retryMs?: number; watchMs?: number; onMs?: number; alertMs?: number; post?: PushPost }
type Bridge = { port: number; sock: string; ownerKey: string; dist: string; files: string; code: string; now?: () => number; onStop?: () => void; eventsEveryMs?: number; beatEveryMs?: number; run?: AppRunner; talk?: Pick<Parameters<typeof appTalk>[0], 'room' | 'settings' | 'open'>; limits?: Limits; phone?: Phone }

const SESSION_SHAPE = /^(\d+)\.([0-9a-f]{32})\.([0-9a-f]{64})$/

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
    const answer = await askSocket<{ refused?: string; connector?: string; state?: string }>(o.sock, { type: 'oauth', ...reply, ownerKey: o.ownerKey }, SIGN_IN_MS)
    if (answer.refused) return callbackPage(res, 400, 'Kage did not connect this account', answer.refused)
    if (answer.state === 'unset') return callbackPage(res, 200, 'One key is still missing', 'Go back to Kage and press Back. Then open More ways to connect and fill in the key that is still empty.')
    return callbackPage(res, 200, `${PROVIDER_NAMES[answer.connector ?? ''] ?? 'The account'} is connected`, 'You can close this tab and go back to Kage.')
  } catch (e) {
    if (!HUB_GONE.has((e as Error).message)) throw e
    return callbackPage(res, 503, 'Kage is not running', 'Start Kage, then try the sign-in again.')
  }
}

function outsider(req: IncomingMessage, signedIn: (req: IncomingMessage) => boolean, what: string): { status: number; why: string } | undefined {
  if (!signedIn(req)) return { status: 401, why: 'open Kage again to sign in' }
  if (req.headers.origin !== `http://${req.headers.host}`) return { status: 403, why: `only the app itself may ${what}` }
}

function readingOutsider(req: IncomingMessage, signedIn: (req: IncomingMessage) => boolean): { status: number; why: string } | undefined {
  if (!signedIn(req)) return { status: 401, why: 'open Kage again to sign in' }
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') return { status: 403, why: 'only the app itself may read this' }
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
  const answering: Answering = { json, sock: o.sock, ownerKey: o.ownerKey, readToken: read, dist: o.dist, files: o.files, code: o.code, limits, events, talk, redirect: () => `http://127.0.0.1:${port}${REDIRECT_PATH}` }
  const local = appAnswers(answering, {
    onComputer: true,
    signedIn,
    ownOrigin: req => req.headers.origin === `http://${req.headers.host}`,
    fields: (route, body) => actionFields(route.action, body),
    deny: (_, res, status, why) => json(res, status, { error: why }),
  })
  const phone = appPhone({ retryMs: 3000, watchMs: 60_000, onMs: 10_000, alertMs: 10_000, ...o.phone ?? { bin: findTailscale }, dir: dirname(o.files), now, answering, stopTalk: id => talk?.stop(id) })

  async function answer(req: IncomingMessage, res: ServerResponse, clock: Clock, route: AppRoute) {
    if (isShared(route)) return local(req, res, clock, route)
    switch (route.kind) {
      case 'refuse': return json(res, route.status, { error: route.why })
      case 'mint': return fromOwner(req) ? json(res, 200, { url: `http://127.0.0.1:${port}/open?t=${links.make()}` }) : json(res, 401, { error: 'run kage app to open the app' })
      case 'stop':
        if (!fromOwner(req)) return json(res, 401, { error: 'run kage app stop to stop the app' })
        res.once('finish', () => o.onStop?.())
        return json(res, 200, { stopped: true })
      case 'open':
        if (!links.use(route.token)) return json(res, 401, { error: 'this link was used or is too old. Open Kage again' })
        res.writeHead(303, { ...SAFE_HEADERS, location: '/', 'set-cookie': `${APP_COOKIE}=${sessions.make()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${APP_SESSION_MS / 1000}` })
        return res.end()
      case 'run': {
        const no = outsider(req, signedIn, 'do that')
        if (no) return json(res, no.status, { error: no.why })
        return o.run ? json(res, 200, await o.run(route.run)) : json(res, 404, { error: 'this app cannot run that' })
      }
      case 'facts': {
        const no = readingOutsider(req, signedIn)
        return no ? json(res, no.status, { error: no.why }) : json(res, 200, await computerFacts())
      }
      case 'phone': {
        const no = route.verb === 'look' ? readingOutsider(req, signedIn) : outsider(req, signedIn, 'do that')
        if (no) return json(res, no.status, { error: no.why })
        return phone.handle(req, res, route.verb)
      }
      case 'alerts': return json(res, 404, { error: 'only a paired phone asks for alerts here' })
      case 'oauth': return oauthCallback(o, res, route.reply)
    }
  }
  const server = timedServer(limits, json, (req, res, clock) => answer(req, res, clock, appRoute(req.method ?? 'GET', req.url ?? '/', req.headers.host, port)))
  const listening = listenOn(server, o.port).then(open => port = open)
  return { listening, phone: phone.ready, talking: () => !!talk?.talking(), close: () => { phone.close(); talk?.close(); events.close(); server.closeAllConnections(); server.close() } }
}
