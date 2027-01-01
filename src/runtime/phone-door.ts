import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { appRoute, cookieValue } from '../core/app-contract.ts'
import { phoneMay } from '../core/phone-actions.ts'
import { knock, PHONE_HTTPS_PORT, PHONE_TOLD } from '../core/phone-knock.ts'
import { readBody } from '../connectors/webhook.ts'
import { appAnswers, isShared, type Answering } from './app-answers.ts'
import { SAFE_HEADERS, listenOn, parsedJson, timedServer, type Clock } from './app-reply.ts'
import type { PhoneBook } from './phone-book.ts'
import type { phonePush } from './phone-push.ts'
import type { computerWatch } from './phone-world.ts'

const PHONE_COOKIE = '__Host-kage_phone'
const COOKIE_SECONDS = 60 * 24 * 3600
const PAIR_BYTES = 1024
const ALERT_BYTES = 4096

type Phones = { gate(): 'phones-off' | 'phones-stuck' | undefined; settled(): Promise<unknown> }
type Door = { book: PhoneBook; alerts: ReturnType<typeof phonePush>; answering: Answering; computer: ReturnType<typeof computerWatch>; phones: Phones }

const cookie = (token: string) => `${PHONE_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_SECONDS}`
const pathOf = (req: IncomingMessage) => URL.parse(req.url ?? '/', 'http://phone.invalid')?.pathname ?? ''

function refuse(req: IncomingMessage, res: ServerResponse, reason: string) {
  console.error('kage phone door: refused', reason, req.method, JSON.stringify(pathOf(req).slice(0, 120)))
  if (res.headersSent || res.destroyed) return res.destroy()
  res.writeHead(403, { ...SAFE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end('{"error":"not allowed"}')
}

function tell(req: IncomingMessage, res: ServerResponse, code: keyof typeof PHONE_TOLD) {
  console.error('kage phone door: told', code, req.method, JSON.stringify(pathOf(req).slice(0, 120)))
  const { status, error } = PHONE_TOLD[code]
  res.writeHead(status, { ...SAFE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ code, error }))
}

function turnAway(req: IncomingMessage, res: ServerResponse, reason: string, owner: string | undefined) {
  const login = req.headers['tailscale-user-login']
  if (reason === 'other-login') return tell(req, res, 'other-account')
  if (reason !== 'no-tailscale' || owner === undefined || typeof login !== 'string') return refuse(req, res, reason)
  return tell(req, res, login === owner ? 'tailscale-not-ready' : 'other-account')
}

function secretIn(body: Buffer | undefined): string | undefined {
  const sent = parsedJson(body?.toString('utf8') ?? '')
  return typeof sent === 'object' && sent !== null && 'secret' in sent && typeof sent.secret === 'string' ? sent.secret : undefined
}

async function pair(o: Door, req: IncomingMessage, res: ServerResponse, login: string) {
  const path = pathOf(req)
  if (req.method !== 'POST' || (path !== '/api/pair/ask' && path !== '/api/pair/claim')) return refuse(req, res, 'not-paired')
  const body = await readBody(req, PAIR_BYTES)
  const { json } = o.answering
  if (path === '/api/pair/ask') {
    const reply = o.book.ask(login, req.headers['user-agent'])
    return json(res, 200, reply.kind === 'asked' ? { state: reply.kind, secret: reply.secret, number: reply.number, expiresAt: reply.expiresAt } : { state: reply.kind })
  }
  const secret = secretIn(body), reply = secret === undefined ? undefined : o.book.claim(secret, String(req.headers.host).slice(0, -`:${PHONE_HTTPS_PORT}`.length))
  if (!reply) return refuse(req, res, 'bad-claim')
  if (reply.kind !== 'paired') return json(res, 200, reply.kind === 'waiting' ? { state: reply.kind, others: reply.others, expiresAt: reply.expiresAt } : { state: reply.kind })
  res.setHeader('set-cookie', cookie(reply.token))
  return json(res, 200, { state: reply.kind })
}

async function alertsFor(o: Door, req: IncomingMessage, res: ServerResponse, phone: string, joins: boolean) {
  const { json } = o.answering
  if (!joins) return json(res, 200, { key: o.alerts.key() })
  const body = await readBody(req, ALERT_BYTES)
  if (!o.book.still(phone)) return refuse(req, res, 'not-paired')
  return o.alerts.join(phone, parsedJson(body?.toString('utf8') ?? '')) ? json(res, 200, { joined: true }) : json(res, 400, { error: 'Kage cannot send alerts to that address' })
}

function doorAnswers(o: Door) {
  const who = new WeakMap<IncomingMessage, string>()
  const answer = appAnswers(o.answering, {
    signedIn: req => { const id = who.get(req); return id !== undefined && o.book.still(id) },
    ownOrigin: req => req.headers.origin === `https://${req.headers.host}`,
    fields: (route, body) => { const may = phoneMay(route, body); return may.ok ? may.fields : undefined },
    deny: (req, res, status) => refuse(req, res, `answer-${status}`),
  })

  return async function admit(req: IncomingMessage, res: ServerResponse, clock: Clock, loopback: number) {
    const computer = await o.computer.current()
    await o.phones.settled()
    if (res.destroyed || req.socket.destroyed) return
    const came = knock({ method: req.method, headers: req.headers }, computer)
    if (!came.ok) return turnAway(req, res, came.reason, o.computer.login())
    const shut = o.phones.gate()
    if (shut) return tell(req, res, shut)
    const token = cookieValue(req.headers.cookie, PHONE_COOKIE)
    const device = o.book.device(token)
    const route = appRoute(req.method ?? 'GET', req.url ?? '/', `127.0.0.1:${loopback}`, loopback)
    if (o.book.damaged() && !(req.method === 'GET' && route.kind === 'file')) return tell(req, res, 'list-damaged')
    if (!device || token === undefined) {
      return req.method === 'GET' && route.kind === 'file' ? answer(req, res, clock, route) : pair(o, req, res, came.login)
    }
    if (route.kind === 'alerts') return alertsFor(o, req, res, device.id, route.joins)
    if (!isShared(route) || (route.kind !== 'act' && !phoneMay(route).ok)) return refuse(req, res, 'computer-only')
    who.set(req, device.id)
    o.book.hold(device.id, res)
    if (route.kind === 'talk' && route.step === 'start') o.book.talking(device.id, route.params.get('talk') ?? '')
    if (route.kind !== 'file') res.setHeader('set-cookie', cookie(token))
    return answer(req, res, clock, route)
  }
}

export function phoneDoor(o: Door) {
  const admit = doorAnswers(o)
  let server: Server | undefined, open: Promise<number> | undefined, bound: number | undefined

  function listen(wanted: number): Promise<number> {
    if (open) return open
    const made = timedServer(o.answering.limits, o.answering.json, (req, res, clock) => admit(req, res, clock, bound!))
    server = made
    open = listenOn(made, wanted).then(port => {
      if (server !== made) {
        made.close()
        throw new Error('the door was closed while it opened')
      }
      return bound = port
    }, (e: unknown) => { open = undefined; throw e })
    return open
  }

  function drop() {
    o.book.dropAll()
    o.book.forgetPairing()
    server?.closeAllConnections()
  }

  function close() {
    drop()
    server?.close()
    server = open = bound = undefined
  }

  return { listen, close, drop, held: () => bound !== undefined, port: () => bound }
}
